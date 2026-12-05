"""
core/knowledge/__init__.py

Document & Image Knowledge Base package backed by PostgreSQL + pgvector
with Hybrid Search (Semantic Cosine + Full-Text Search merged via RRF).
"""

from core.knowledge.ingestion import ExtractedChunk, ExtractedDocument, ingest_bytes_to_chunks
from core.knowledge.pgvector_store import PgVectorStore, SearchHit

__all__ = [
    "ExtractedChunk",
    "ExtractedDocument",
    "PgVectorStore",
    "SearchHit",
    "ingest_bytes_to_chunks",
]

