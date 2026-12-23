"""
core/knowledge/pgvector_store.py

Local PostgreSQL + pgvector Knowledge Base store for NyxAI.
Supports:
  - 768-dim local Ollama embeddings (`nomic-embed-text`)
  - Hybrid Search: Semantic Vector Cosine Similarity (`<=>`) + PostgreSQL Full-Text Search (`ts_rank_cd`)
  - Reciprocal Rank Fusion (RRF) re-ranking across dense + sparse retrieval
  - Graceful automatic SQLite fallback if PostgreSQL is offline during standalone tests
"""

from __future__ import annotations

import json
import math
import uuid
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import aiosqlite
import httpx

from core.knowledge.ingestion import ExtractedDocument
from core.logging import get_logger

logger = get_logger(__name__)

EMBEDDING_DIM = 768
_RRF_K = 60


@dataclass
class SearchHit:
    document_id: str
    filename: str
    file_type: str
    chunk_index: int
    page_number: int
    section_title: str
    content: str
    score: float


def _vector_literal(vec: list[float]) -> str:
    return "[" + ",".join(f"{v:.6f}" for v in vec) + "]"


def _cosine(a: list[float], b: list[float]) -> float:
    if not a or not b or len(a) != len(b):
        return 0.0
    dot = sum(x * y for x, y in zip(a, b))
    na = math.sqrt(sum(x * x for x in a))
    nb = math.sqrt(sum(y * y for y in b))
    if na == 0.0 or nb == 0.0:
        return 0.0
    return dot / (na * nb)


class PgVectorStore:
    """Async PostgreSQL + pgvector store with transparent SQLite fallback."""

    def __init__(
        self,
        postgres_dsn: str,
        ollama_base_url: str = "http://localhost:11434",
        embedding_model: str = "nomic-embed-text",
        fallback_sqlite_path: str = "./data/nyx_knowledge_fallback.db",
    ) -> None:
        self._dsn = postgres_dsn
        self._ollama_url = ollama_base_url.rstrip("/")
        self._embedding_model = embedding_model
        self._fallback_path = fallback_sqlite_path
        self._use_postgres = False
        self._initialized = False

    @property
    def backend_name(self) -> str:
        return "postgresql+pgvector" if self._use_postgres else "sqlite-fallback"

    async def initialize(self) -> None:
        """Connect to PostgreSQL, ensure pgvector extension + schema, or enable SQLite fallback."""
        if self._initialized:
            return

        try:
            import psycopg
            from psycopg import sql

            async with await psycopg.AsyncConnection.connect(self._dsn, autocommit=True) as conn:
                await conn.execute("CREATE EXTENSION IF NOT EXISTS vector;")
                await conn.execute(
                    """
                    CREATE TABLE IF NOT EXISTS knowledge_documents (
                        id UUID PRIMARY KEY,
                        filename TEXT NOT NULL,
                        file_type TEXT NOT NULL,
                        content_type TEXT NOT NULL,
                        file_size INTEGER NOT NULL,
                        page_count INTEGER NOT NULL,
                        chunk_count INTEGER NOT NULL,
                        summary TEXT NOT NULL,
                        preview TEXT NOT NULL,
                        asset_url TEXT,
                        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                    );
                    """
                )
                await conn.execute(
                    sql.SQL(
                        """
                        CREATE TABLE IF NOT EXISTS knowledge_chunks (
                            id BIGSERIAL PRIMARY KEY,
                            document_id UUID NOT NULL REFERENCES knowledge_documents(id) ON DELETE CASCADE,
                            chunk_index INTEGER NOT NULL,
                            page_number INTEGER NOT NULL DEFAULT 1,
                            section_title TEXT NOT NULL DEFAULT 'Overview',
                            content TEXT NOT NULL,
                            search_tsv tsvector GENERATED ALWAYS AS (to_tsvector('english', content)) STORED,
                            embedding vector({}) NOT NULL
                        );
                        """
                    ).format(sql.Literal(EMBEDDING_DIM))
                )
                await conn.execute(
                    "CREATE INDEX IF NOT EXISTS idx_knowledge_chunks_doc ON knowledge_chunks(document_id);"
                )
                await conn.execute(
                    "CREATE INDEX IF NOT EXISTS idx_knowledge_chunks_tsv ON knowledge_chunks USING GIN(search_tsv);"
                )
                await conn.execute(
                    "CREATE INDEX IF NOT EXISTS idx_knowledge_chunks_vec ON knowledge_chunks USING hnsw (embedding vector_cosine_ops);"
                )
            self._use_postgres = True
            self._initialized = True
            logger.info("knowledge_pgvector_initialized", dsn=self._dsn.split("@")[-1])
            return
        except Exception as exc:
            logger.warning(
                "knowledge_postgres_unavailable_using_fallback",
                error=str(exc),
                fallback=self._fallback_path,
            )

        # Fallback SQLite schema (for tests / offline Postgres-free environments)
        Path(self._fallback_path).parent.mkdir(parents=True, exist_ok=True)
        async with aiosqlite.connect(self._fallback_path) as db:
            await db.execute("PRAGMA foreign_keys = ON;")
            await db.execute(
                """
                CREATE TABLE IF NOT EXISTS knowledge_documents (
                    id TEXT PRIMARY KEY,
                    filename TEXT NOT NULL,
                    file_type TEXT NOT NULL,
                    content_type TEXT NOT NULL,
                    file_size INTEGER NOT NULL,
                    page_count INTEGER NOT NULL,
                    chunk_count INTEGER NOT NULL,
                    summary TEXT NOT NULL,
                    preview TEXT NOT NULL,
                    asset_url TEXT,
                    created_at TEXT NOT NULL
                );
                """
            )
            await db.execute(
                """
                CREATE TABLE IF NOT EXISTS knowledge_chunks (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    document_id TEXT NOT NULL REFERENCES knowledge_documents(id) ON DELETE CASCADE,
                    chunk_index INTEGER NOT NULL,
                    page_number INTEGER NOT NULL DEFAULT 1,
                    section_title TEXT NOT NULL DEFAULT 'Overview',
                    content TEXT NOT NULL,
                    embedding_json TEXT NOT NULL
                );
                """
            )
            await db.commit()
        self._use_postgres = False
        self._initialized = True

    async def embed_text(self, text: str) -> list[float]:
        """Generate a 768-dim embedding via local Ollama `nomic-embed-text`."""
        try:
            async with httpx.AsyncClient(timeout=20.0) as client:
                resp = await client.post(
                    f"{self._ollama_url}/api/embeddings",
                    json={"model": self._embedding_model, "prompt": text[:4000]},
                )
                if resp.status_code == 200:
                    vec = resp.json().get("embedding", [])
                    if isinstance(vec, list) and len(vec) == EMBEDDING_DIM:
                        return [float(x) for x in vec]
        except Exception as exc:
            logger.warning("knowledge_embedding_failed", error=str(exc))
        # Deterministic zero-padded fallback if embedding model unavailable
        return [0.0] * EMBEDDING_DIM

    async def store_document(
        self,
        extracted: ExtractedDocument,
        asset_url: str | None = None,
    ) -> dict[str, Any]:
        """Embed all extracted chunks and store document + vectors in pgvector."""
        await self.initialize()
        doc_id = str(uuid.uuid4())
        embeddings: list[list[float]] = []
        for chunk in extracted.chunks:
            vec = await self.embed_text(chunk.content)
            embeddings.append(vec)

        created_at = datetime.now(timezone.utc).isoformat()

        if self._use_postgres:
            import psycopg

            async with await psycopg.AsyncConnection.connect(self._dsn) as conn:
                async with conn.transaction():
                    await conn.execute(
                        """
                        INSERT INTO knowledge_documents
                          (id, filename, file_type, content_type, file_size, page_count, chunk_count, summary, preview, asset_url)
                        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                        """,
                        (
                            doc_id,
                            extracted.filename,
                            extracted.file_type,
                            extracted.content_type,
                            extracted.file_size,
                            extracted.page_count,
                            len(extracted.chunks),
                            extracted.summary,
                            extracted.preview,
                            asset_url,
                        ),
                    )
                    for chunk, vec in zip(extracted.chunks, embeddings):
                        await conn.execute(
                            """
                            INSERT INTO knowledge_chunks
                              (document_id, chunk_index, page_number, section_title, content, embedding)
                            VALUES (%s, %s, %s, %s, %s, %s::vector)
                            """,
                            (
                                doc_id,
                                chunk.chunk_index,
                                chunk.page_number,
                                chunk.section_title,
                                chunk.content,
                                _vector_literal(vec),
                            ),
                        )
        else:
            async with aiosqlite.connect(self._fallback_path) as db:
                await db.execute(
                    """
                    INSERT INTO knowledge_documents
                      (id, filename, file_type, content_type, file_size, page_count, chunk_count, summary, preview, asset_url, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        doc_id,
                        extracted.filename,
                        extracted.file_type,
                        extracted.content_type,
                        extracted.file_size,
                        extracted.page_count,
                        len(extracted.chunks),
                        extracted.summary,
                        extracted.preview,
                        asset_url,
                        created_at,
                    ),
                )
                for chunk, vec in zip(extracted.chunks, embeddings):
                    await db.execute(
                        """
                        INSERT INTO knowledge_chunks
                          (document_id, chunk_index, page_number, section_title, content, embedding_json)
                        VALUES (?, ?, ?, ?, ?, ?)
                        """,
                        (
                            doc_id,
                            chunk.chunk_index,
                            chunk.page_number,
                            chunk.section_title,
                            chunk.content,
                            json.dumps(vec),
                        ),
                    )
                await db.commit()

        logger.info(
            "knowledge_document_stored",
            backend=self.backend_name,
            doc_id=doc_id,
            filename=extracted.filename,
            chunks=len(extracted.chunks),
        )
        return {
            "id": doc_id,
            "filename": extracted.filename,
            "file_type": extracted.file_type,
            "content_type": extracted.content_type,
            "file_size": extracted.file_size,
            "page_count": extracted.page_count,
            "chunk_count": len(extracted.chunks),
            "summary": extracted.summary,
            "preview": extracted.preview,
            "asset_url": asset_url,
            "backend": self.backend_name,
            "created_at": created_at,
        }

    async def list_documents(self) -> list[dict[str, Any]]:
        """List all indexed documents ordered newest first."""
        await self.initialize()
        if self._use_postgres:
            import psycopg
            from psycopg.rows import dict_row

            async with (
                await psycopg.AsyncConnection.connect(self._dsn) as conn,
                conn.cursor(row_factory=dict_row) as cur,
            ):
                await cur.execute(
                    """
                    SELECT id::text AS id, filename, file_type, content_type, file_size,
                           page_count, chunk_count, summary, preview, asset_url,
                           created_at::text AS created_at
                    FROM knowledge_documents
                    ORDER BY created_at DESC
                    """
                )
                rows = await cur.fetchall()
                return [dict(r) for r in rows]

        async with aiosqlite.connect(self._fallback_path) as db:
            db.row_factory = aiosqlite.Row
            cur = await db.execute(
                """
                SELECT id, filename, file_type, content_type, file_size,
                       page_count, chunk_count, summary, preview, asset_url, created_at
                FROM knowledge_documents
                ORDER BY created_at DESC
                """
            )
            rows = await cur.fetchall()
            return [dict(r) for r in rows]

    async def delete_document(self, doc_id: str) -> bool:
        """Delete a document and all its vector chunks."""
        await self.initialize()
        if self._use_postgres:
            import psycopg

            async with await psycopg.AsyncConnection.connect(self._dsn, autocommit=True) as conn:
                cur = await conn.execute(
                    "DELETE FROM knowledge_documents WHERE id = %s::uuid",
                    (doc_id,),
                )
                return cur.rowcount > 0

        async with aiosqlite.connect(self._fallback_path) as db:
            await db.execute("PRAGMA foreign_keys = ON;")
            cur = await db.execute("DELETE FROM knowledge_documents WHERE id = ?", (doc_id,))
            await db.commit()
            return cur.rowcount > 0

    async def hybrid_search(
        self,
        query: str,
        document_ids: list[str] | None = None,
        top_k: int = 5,
    ) -> list[SearchHit]:
        """
        Hybrid Search combining pgvector Semantic Similarity + Lexical FTS via RRF.
        """
        await self.initialize()
        clean_q = query.strip()
        if not clean_q:
            return []

        query_vec = await self.embed_text(clean_q)
        candidate_k = max(top_k * 3, 12)

        if self._use_postgres:
            import psycopg
            from psycopg.rows import dict_row

            vec_lit = _vector_literal(query_vec)
            async with (
                await psycopg.AsyncConnection.connect(self._dsn) as conn,
                conn.cursor(row_factory=dict_row) as cur,
            ):
                if document_ids:
                    await cur.execute(
                        """
                        SELECT c.id, c.document_id::text AS document_id, d.filename, d.file_type,
                               c.chunk_index, c.page_number, c.section_title, c.content,
                               1 - (c.embedding <=> %s::vector) AS vec_sim
                        FROM knowledge_chunks c
                        JOIN knowledge_documents d ON d.id = c.document_id
                        WHERE c.document_id = ANY(%s::uuid[])
                        ORDER BY c.embedding <=> %s::vector
                        LIMIT %s
                        """,
                        (vec_lit, document_ids, vec_lit, candidate_k),
                    )
                    vec_rows = await cur.fetchall()
                    await cur.execute(
                        """
                        SELECT c.id, c.document_id::text AS document_id, d.filename, d.file_type,
                               c.chunk_index, c.page_number, c.section_title, c.content,
                               ts_rank_cd(c.search_tsv, plainto_tsquery('english', %s)) AS fts_rank
                        FROM knowledge_chunks c
                        JOIN knowledge_documents d ON d.id = c.document_id
                        WHERE c.document_id = ANY(%s::uuid[])
                          AND c.search_tsv @@ plainto_tsquery('english', %s)
                        ORDER BY fts_rank DESC
                        LIMIT %s
                        """,
                        (clean_q, document_ids, clean_q, candidate_k),
                    )
                    fts_rows = await cur.fetchall()
                else:
                    await cur.execute(
                        """
                        SELECT c.id, c.document_id::text AS document_id, d.filename, d.file_type,
                               c.chunk_index, c.page_number, c.section_title, c.content,
                               1 - (c.embedding <=> %s::vector) AS vec_sim
                        FROM knowledge_chunks c
                        JOIN knowledge_documents d ON d.id = c.document_id
                        ORDER BY c.embedding <=> %s::vector
                        LIMIT %s
                        """,
                        (vec_lit, vec_lit, candidate_k),
                    )
                    vec_rows = await cur.fetchall()
                    await cur.execute(
                        """
                        SELECT c.id, c.document_id::text AS document_id, d.filename, d.file_type,
                               c.chunk_index, c.page_number, c.section_title, c.content,
                               ts_rank_cd(c.search_tsv, plainto_tsquery('english', %s)) AS fts_rank
                        FROM knowledge_chunks c
                        JOIN knowledge_documents d ON d.id = c.document_id
                        WHERE c.search_tsv @@ plainto_tsquery('english', %s)
                        ORDER BY fts_rank DESC
                        LIMIT %s
                        """,
                        (clean_q, clean_q, candidate_k),
                    )
                    fts_rows = await cur.fetchall()

            # A zero vector means embedding failed; its similarity is NaN, so rely on text search
            if not any(query_vec):
                vec_rows = []

            fused: dict[int, dict[str, Any]] = {}
            for rank, row in enumerate(vec_rows, start=1):
                vec_sim = float(row.get("vec_sim") or 0.0)
                # Guard unscoped vector retrieval: dense cosine baseline for unrelated topics
                # hovers around ~0.32-0.41; require >= 0.42 unless scoped to document_ids.
                if not document_ids and not vec_sim >= 0.42:
                    continue
                cid = row["id"]
                entry = fused.setdefault(cid, {"row": row, "rrf": 0.0, "vec_sim": vec_sim})
                entry["rrf"] += 1.0 / (_RRF_K + rank)

            for rank, row in enumerate(fts_rows, start=1):
                cid = row["id"]
                entry = fused.setdefault(cid, {"row": row, "rrf": 0.0, "vec_sim": 0.0})
                entry["rrf"] += 1.0 / (_RRF_K + rank)

            ranked = sorted(fused.values(), key=lambda x: x["rrf"], reverse=True)[:top_k]
            return [
                SearchHit(
                    document_id=item["row"]["document_id"],
                    filename=item["row"]["filename"],
                    file_type=item["row"]["file_type"],
                    chunk_index=item["row"]["chunk_index"],
                    page_number=item["row"]["page_number"],
                    section_title=item["row"]["section_title"],
                    content=item["row"]["content"],
                    score=round(float(item["rrf"]), 4),
                )
                for item in ranked
            ]

        # SQLite fallback Hybrid Search
        async with aiosqlite.connect(self._fallback_path) as db:
            db.row_factory = aiosqlite.Row
            if document_ids:
                placeholders = ",".join("?" for _ in document_ids)
                cur = await db.execute(
                    f"""
                    SELECT c.id, c.document_id, d.filename, d.file_type,
                           c.chunk_index, c.page_number, c.section_title, c.content, c.embedding_json
                    FROM knowledge_chunks c
                    JOIN knowledge_documents d ON d.id = c.document_id
                    WHERE c.document_id IN ({placeholders})
                    """,
                    document_ids,
                )
            else:
                cur = await db.execute(
                    """
                    SELECT c.id, c.document_id, d.filename, d.file_type,
                           c.chunk_index, c.page_number, c.section_title, c.content, c.embedding_json
                    FROM knowledge_chunks c
                    JOIN knowledge_documents d ON d.id = c.document_id
                    """
                )
            rows = await cur.fetchall()

        terms = {w.lower() for w in clean_q.split() if len(w) > 2}
        scored: list[SearchHit] = []
        for row in rows:
            vec = json.loads(row["embedding_json"])
            sim = max(0.0, _cosine(query_vec, vec))
            text_lower = row["content"].lower()
            lex = sum(1 for t in terms if t in text_lower) / max(len(terms), 1)
            combined = 0.65 * sim + 0.35 * lex
            if not document_ids and lex == 0.0 and sim < 0.42:
                continue
            scored.append(
                SearchHit(
                    document_id=row["document_id"],
                    filename=row["filename"],
                    file_type=row["file_type"],
                    chunk_index=row["chunk_index"],
                    page_number=row["page_number"],
                    section_title=row["section_title"],
                    content=row["content"],
                    score=round(combined, 4),
                )
            )
        scored.sort(key=lambda h: h.score, reverse=True)
        return scored[:top_k]

