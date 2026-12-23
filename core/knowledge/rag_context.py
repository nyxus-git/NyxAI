"""
core/knowledge/rag_context.py

Dual-mode persona router + Hybrid pgvector RAG + headless Quick Search context builder
for ChatGPT-grade Deep Expert / Document Q&A / Interview Prep AND snappy Companion responses.
"""

from __future__ import annotations

import re
from typing import Any

from core.logging import get_logger

logger = get_logger(__name__)

_DOC_CUE_RE = re.compile(
    r"\b("
    r"pdf|document|doc|docs|uploaded|upload|attachment|file|resume|cv|image|screenshot|"
    r"aadhar|aadhaar|pan card|passport|license|licence|marksheet|certificate|"
    r"extracted|ocr"
    r")\b"
    r"|(?:read|check|extract|summarize|scan)\s+(?:my|the|this)\s+(?:pdf|doc|document|file|image|card|resume)",
    re.IGNORECASE,
)

_EXPERT_CUE_RE = re.compile(
    r"\b("
    r"pdf|document|doc|uploaded|attachment|resume|cv|screenshot|diagram|"
    r"aadhar|aadhaar|pan card|passport|marksheet|certificate|"
    r"interview|prepare|prep|quiz me|mock interview|explain|how does|why does|"
    r"difference between|compare|architecture|system design|summarize|summary|"
    r"roadmap|algorithm|hybrid search|pgvector|vector|embedding|rag|rrf|llm|"
    r"fastapi|python|docker|kubernetes|postgres|postgresql|sql|react|typescript"
    r")\b",
    re.IGNORECASE,
)

_INTERVIEW_CUE_RE = re.compile(
    r"\b(interview|mock interview|quiz me|prepare me|follow-up question)\b",
    re.IGNORECASE,
)

_WEB_SEARCH_CUE_RE = re.compile(
    r"\b(search online|web search|quick search|look up online|search the web|search for(?!.*(?:\bfiles?\b|\bfolder\b|\.\w{1,4}\b))|latest news|latest version)\b",
    re.IGNORECASE,
)


def is_web_search_query(message: str) -> bool:
    """True when the user asks for information from the web."""
    return bool(_WEB_SEARCH_CUE_RE.search(message or ""))


def detect_expert_mode(
    message: str,
    assistant_mode: str = "auto",
    document_ids: list[str] | None = None,
    use_web_search: bool = False,
) -> bool:
    """Decide whether this turn should use ChatGPT-style Deep Expert/RAG mode or snappy Companion mode."""
    if assistant_mode == "companion" and not document_ids and not use_web_search:
        return False
    if assistant_mode == "expert" or document_ids or use_web_search:
        return True
    return bool(_EXPERT_CUE_RE.search(message or ""))


async def gather_rag_and_search_context(
    *,
    query: str,
    knowledge_store: Any,
    assistant_mode: str = "auto",
    document_ids: list[str] | None = None,
    use_web_search: bool = False,
) -> tuple[bool, str, list[dict[str, Any]]]:
    """
    Build grounded <evidence> (from pgvector) and <web_search> context blocks plus structured sources.

    Returns:
        (is_expert, context_text, sources)
    """
    is_expert = detect_expert_mode(
        query,
        assistant_mode=assistant_mode,
        document_ids=document_ids,
        use_web_search=use_web_search,
    )

    sections: list[str] = []
    sources: list[dict[str, Any]] = []

    # 1. PostgreSQL + pgvector Hybrid Search across uploaded docs/images
    # Only query uploaded docs when document_ids are explicitly attached OR the query
    # explicitly mentions an uploaded document/card (never on generic "explain ...").
    has_doc_cue = bool(_DOC_CUE_RE.search(query or ""))
    if knowledge_store is not None and (document_ids or has_doc_cue):
        try:
            docs = await knowledge_store.list_documents()
            if docs:
                hits = await knowledge_store.hybrid_search(
                    query=query,
                    document_ids=document_ids or None,
                    top_k=5,
                )
                # Always include hits if user scoped document_ids OR matched relevant similarity/keyword score
                filtered = [
                    h for h in hits if (document_ids or h.score >= 0.01)
                ]
                # Fallback ONLY when document_ids was explicitly scoped so OCR typos in an attached
                # file still get page evidence, without ever dumping unrelated PDFs on general chat.
                if not filtered and hits and document_ids:
                    filtered = hits[:3]
                if filtered:
                    is_expert = True
                    ev_lines = ["<evidence>"]
                    for h in filtered:
                        ev_lines.append(
                            f"[{h.filename} • Page {h.page_number} | Section: {h.section_title}]\n{h.content}"
                        )
                        sources.append(
                            {
                                "kind": "document",
                                "document_id": h.document_id,
                                "title": h.filename,
                                "file_type": h.file_type,
                                "page": h.page_number,
                                "section": h.section_title,
                                "snippet": h.content[:220],
                                "score": h.score,
                            }
                        )
                    ev_lines.append("</evidence>")
                    sections.append("\n\n".join(ev_lines))
        except Exception as exc:
            logger.warning("rag_context_search_failed", error=str(exc))

    # 2. Headless Quick Web Search when toggled or explicitly asked
    if use_web_search or _WEB_SEARCH_CUE_RE.search(query or ""):
        is_expert = True
        try:
            from tools.browser.browser_tools import deep_search

            web_res = await deep_search(query)
            if web_res.success and web_res.display_text:
                sections.append(f"<web_search>\n{web_res.display_text}\n</web_search>")
                for item in (web_res.data or {}).get("results", [])[:4]:
                    sources.append(
                        {
                            "kind": "web",
                            "title": item.get("title", "Web Result"),
                            "snippet": item.get("snippet", ""),
                            "url": item.get("url", ""),
                        }
                    )
        except Exception as exc:
            logger.warning("quick_web_search_context_failed", error=str(exc))

    # Only request interview coaching sections when user explicitly asks for interview prep
    if is_expert and _INTERVIEW_CUE_RE.search(query or ""):
        sections.append(
            "## Interview Prep Instruction\n"
            "Because the user asked for interview preparation, include:\n"
            "1. A concise 2-3 sentence spoken-style explanation.\n"
            "2. Key technical bullets.\n"
            "3. 2 likely follow-up interview questions."
        )

    return is_expert, "\n\n".join(sections), sources
