"""
api/app/routers/knowledge.py

Document & Image RAG endpoints backed by PostgreSQL + pgvector:
  POST   /knowledge/upload               -> Ingest PDF/Image/Doc, chunk & embed in pgvector
  GET    /knowledge/documents            -> List indexed documents
  POST   /knowledge/search               -> Hybrid Search (Semantic + FTS RRF)
  DELETE /knowledge/documents/{doc_id}   -> Remove document & chunks
"""

from __future__ import annotations

import uuid
from pathlib import Path
from typing import Any

from fastapi import APIRouter, File, HTTPException, Request, UploadFile, status
from pydantic import BaseModel, Field

from core.knowledge.ingestion import ingest_bytes_to_chunks
from core.logging import get_logger

logger = get_logger(__name__)

router = APIRouter(prefix="/knowledge", tags=["Knowledge"])

_UPLOADS_DIR = Path("./data/uploads")
_MAX_UPLOAD_BYTES = 25 * 1024 * 1024  # 25 MB


class KnowledgeSearchRequest(BaseModel):
    query: str = Field(min_length=1, max_length=2000)
    document_ids: list[str] | None = None
    top_k: int = Field(default=5, ge=1, le=15)


@router.post("/upload")
async def upload_knowledge_file(
    request: Request,
    file: UploadFile = File(...),
) -> dict[str, Any]:
    """Ingest a PDF, Image, or Text/Code document into local PostgreSQL + pgvector."""
    store = getattr(request.app.state, "knowledge_store", None)
    if store is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Knowledge store is not initialized.",
        )

    filename = Path(file.filename or "upload.bin").name
    raw_bytes = await file.read()
    if not raw_bytes:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Uploaded file is empty.",
        )
    if len(raw_bytes) > _MAX_UPLOAD_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="File exceeds 25 MB limit.",
        )

    _UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
    safe_name = f"{uuid.uuid4().hex[:10]}_{filename}"
    saved_path = _UPLOADS_DIR / safe_name
    saved_path.write_bytes(raw_bytes)

    asset_url = f"/knowledge/uploads/{safe_name}"

    extracted = await ingest_bytes_to_chunks(
        filename=filename,
        raw_bytes=raw_bytes,
        content_type=file.content_type,
        saved_path=saved_path,
    )
    doc_record = await store.store_document(extracted, asset_url=asset_url)

    return {
        "status": "indexed",
        "backend": store.backend_name,
        "document": doc_record,
    }


@router.get("/documents")
async def list_knowledge_documents(request: Request) -> dict[str, Any]:
    """Return all uploaded documents stored in PostgreSQL + pgvector."""
    store = getattr(request.app.state, "knowledge_store", None)
    if store is None:
        return {"backend": "unavailable", "documents": []}

    docs = await store.list_documents()
    return {"backend": store.backend_name, "documents": docs}


@router.post("/search")
async def search_knowledge(
    request: Request,
    body: KnowledgeSearchRequest,
) -> dict[str, Any]:
    """Run Hybrid Search (pgvector cosine + PostgreSQL FTS RRF) over uploaded documents."""
    store = getattr(request.app.state, "knowledge_store", None)
    if store is None:
        return {"backend": "unavailable", "hits": []}

    hits = await store.hybrid_search(
        query=body.query,
        document_ids=body.document_ids,
        top_k=body.top_k,
    )
    return {
        "backend": store.backend_name,
        "hits": [
            {
                "document_id": h.document_id,
                "filename": h.filename,
                "file_type": h.file_type,
                "chunk_index": h.chunk_index,
                "page_number": h.page_number,
                "section_title": h.section_title,
                "content": h.content,
                "score": h.score,
            }
            for h in hits
        ],
    }


@router.delete("/documents/{doc_id}")
async def delete_knowledge_document(request: Request, doc_id: str) -> dict[str, Any]:
    """Delete an indexed document and its vector chunks."""
    store = getattr(request.app.state, "knowledge_store", None)
    if store is None:
        raise HTTPException(status_code=503, detail="Knowledge store is not initialized.")

    deleted = await store.delete_document(doc_id)
    if not deleted:
        raise HTTPException(status_code=404, detail=f"Document '{doc_id}' not found.")
    return {"status": "deleted", "document_id": doc_id}

