"""
tests/test_rag_filtering.py

Regression tests ensuring:
1. Unrelated queries (e.g. "explain antinatlisam philosophy") never pull uploaded
   PDFs/documents (like Aadhar card_2.pdf) into context.
2. Explicit document cues or scoped document_ids still retrieve uploaded documents.
3. PgVectorStore SQLite fallback filters unscoped low-similarity unrelated chunks.
4. NyxAgent retries empty tool arguments and preserves confirmation arguments.
5. ChatService routes AgentMode.AGENT requests to NyxAgent unless <evidence> is present.
"""

from pathlib import Path
from unittest.mock import AsyncMock, MagicMock

import pytest

from api.app.services.chat_service import ChatService
from core.agent.agent import NyxAgent
from core.agent.schemas import (
    AgentMode,
    AgentResponse,
    ToolCall,
    ToolDefinition,
    ToolParameter,
    ToolResult,
)
from core.agent.tool_registry import ToolRegistry
from core.brain.llm import LLMProvider, LLMResponse, LLMResponseWithTools
from core.knowledge.ingestion import ExtractedChunk, ExtractedDocument
from core.knowledge.pgvector_store import PgVectorStore, SearchHit
from core.knowledge.rag_context import gather_rag_and_search_context


def _aadhar_hit(score: float = 0.0164) -> SearchHit:
    return SearchHit(
        document_id="doc-aadhar-1",
        filename="Aadhar card_2.pdf",
        file_type="pdf",
        chunk_index=0,
        page_number=1,
        section_title="Page 1",
        content="Rohan Satish Mane\nGovernment of India\nDOB 01/01/2000",
        score=score,
    )


@pytest.mark.asyncio
async def test_unrelated_philosophy_question_does_not_query_uploaded_pdfs() -> None:
    store = MagicMock()
    store.list_documents = AsyncMock(
        return_value=[{"id": "doc-aadhar-1", "filename": "Aadhar card_2.pdf"}]
    )
    store.hybrid_search = AsyncMock(return_value=[_aadhar_hit(0.0164)])

    is_expert, context_text, sources = await gather_rag_and_search_context(
        query="explain antinatlisam philosophy",
        knowledge_store=store,
        assistant_mode="auto",
        document_ids=None,
        use_web_search=False,
    )

    store.hybrid_search.assert_not_called()
    assert context_text == ""
    assert sources == []
    # General conceptual cue may set is_expert=True without injecting PDF evidence
    assert is_expert is True


@pytest.mark.asyncio
async def test_explicit_aadhar_question_queries_and_returns_evidence() -> None:
    store = MagicMock()
    store.list_documents = AsyncMock(
        return_value=[{"id": "doc-aadhar-1", "filename": "Aadhar card_2.pdf"}]
    )
    store.hybrid_search = AsyncMock(return_value=[_aadhar_hit(0.0164)])

    is_expert, context_text, sources = await gather_rag_and_search_context(
        query="what is on my aadhar card",
        knowledge_store=store,
        assistant_mode="auto",
        document_ids=None,
        use_web_search=False,
    )

    store.hybrid_search.assert_awaited_once()
    assert is_expert is True
    assert "<evidence>" in context_text
    assert "Aadhar card_2.pdf" in context_text
    assert "Rohan Satish Mane" in context_text
    assert len(sources) == 1
    assert sources[0]["title"] == "Aadhar card_2.pdf"


@pytest.mark.asyncio
async def test_scoped_document_ids_keeps_low_score_fallback() -> None:
    store = MagicMock()
    store.list_documents = AsyncMock(
        return_value=[{"id": "doc-aadhar-1", "filename": "Aadhar card_2.pdf"}]
    )
    # Score < 0.01 would normally be filtered out unless document_ids is scoped
    store.hybrid_search = AsyncMock(return_value=[_aadhar_hit(0.002)])

    is_expert, context_text, sources = await gather_rag_and_search_context(
        query="summarize details",
        knowledge_store=store,
        assistant_mode="auto",
        document_ids=["doc-aadhar-1"],
        use_web_search=False,
    )

    assert is_expert is True
    assert "<evidence>" in context_text
    assert len(sources) == 1


@pytest.mark.asyncio
async def test_pgvector_store_sqlite_fallback_rejects_unrelated_unscoped_query(
    tmp_path: Path,
) -> None:
    db_path = tmp_path / "knowledge_fallback.db"
    store = PgVectorStore(
        postgres_dsn="postgresql://invalid:invalid@127.0.0.1:1/nonexistent",
        fallback_sqlite_path=str(db_path),
    )

    async def fake_embed(text: str) -> list[float]:
        lowered = text.lower()
        if "philosophy" in lowered or "antinatlisam" in lowered:
            return [0.0, 1.0, 0.0, 0.0]
        return [1.0, 0.0, 0.0, 0.0]

    store.embed_text = fake_embed  # type: ignore[method-assign]
    await store.initialize()

    stored = await store.store_document(
        ExtractedDocument(
            filename="Aadhar card_2.pdf",
            file_type="pdf",
            content_type="application/pdf",
            file_size=256,
            page_count=1,
            summary="Identity document",
            preview="Rohan Satish Mane",
            chunks=[
                ExtractedChunk(
                    chunk_index=0,
                    page_number=1,
                    section_title="Page 1",
                    content="Rohan Satish Mane DOB 01/01/2000 Government of India",
                )
            ],
        )
    )
    doc_id = stored["id"]

    unrelated_hits = await store.hybrid_search(
        query="explain antinatlisam philosophy",
        document_ids=None,
        top_k=5,
    )
    assert unrelated_hits == []

    matched_hits = await store.hybrid_search(
        query="rohan satish mane",
        document_ids=None,
        top_k=5,
    )
    assert len(matched_hits) == 1
    assert matched_hits[0].filename == "Aadhar card_2.pdf"

    scoped_hits = await store.hybrid_search(
        query="explain antinatlisam philosophy",
        document_ids=[doc_id],
        top_k=5,
    )
    assert len(scoped_hits) == 1


@pytest.mark.asyncio
async def test_agent_retries_empty_confirmation_args_and_preserves_valid_args() -> None:
    registry = ToolRegistry()

    def dummy_exec(command: str) -> ToolResult:
        return ToolResult(
            tool_name="execute_terminal_command",
            success=True,
            data={"command": command, "returncode": 0, "stdout": "file.txt", "stderr": ""},
        )

    registry.register(
        definition=ToolDefinition(
            name="execute_terminal_command",
            description="Run terminal command.",
            parameters={
                "command": ToolParameter(
                    type="string", description="Command to run", required=True
                )
            },
        ),
        handler=dummy_exec,
    )

    mock_llm = MagicMock(spec=LLMProvider)
    mock_llm.get_model_name.return_value = "test-model"
    mock_llm.chat_with_tools = AsyncMock(
        side_effect=[
            # First call omits `command` completely — should retry instead of prompting empty ()
            LLMResponseWithTools(
                content="",
                model="test-model",
                tool_calls=[ToolCall(name="execute_terminal_command", arguments={})],
            ),
            # Second call includes actual command
            LLMResponseWithTools(
                content="",
                model="test-model",
                tool_calls=[
                    ToolCall(
                        name="execute_terminal_command",
                        arguments={"command": "ls -la"},
                    )
                ],
            ),
        ]
    )

    agent = NyxAgent(llm_provider=mock_llm, tool_registry=registry, max_iterations=4)
    response = await agent.run("list files with ls")

    assert response.iterations == 2
    assert response.tool_used == "execute_terminal_command"
    assert response.tool_result == {
        "status": "pending_confirmation",
        "tool_name": "execute_terminal_command",
        "arguments": {"command": "ls -la"},
    }
    assert "command=ls -la" in response.content


@pytest.mark.asyncio
async def test_chat_service_agent_mode_runs_agent_without_doc_evidence() -> None:
    mock_llm = MagicMock(spec=LLMProvider)
    mock_llm.chat = AsyncMock(
        return_value=LLMResponse(content="RAG companion answer", model="test-model")
    )

    mock_memory = MagicMock()
    mock_memory._episodic_enabled = False
    mock_memory.build_system_prompt_context = AsyncMock(return_value="")
    mock_memory.short_term = MagicMock()
    mock_memory.short_term.ensure_conversation = AsyncMock()
    mock_memory.short_term.get_history = AsyncMock(return_value=[])
    mock_memory.short_term.save_message = AsyncMock()

    mock_agent = MagicMock()
    mock_agent.run = AsyncMock(
        return_value=AgentResponse(
            content="Ran web search",
            model="test-model",
            tool_used="web_search",
            tool_result={"query": "python jobs", "search_url": "https://duckduckgo.com/?q=python+jobs"},
            iterations=2,
        )
    )

    svc = ChatService(llm_provider=mock_llm, memory_service=mock_memory, agent=mock_agent)

    # Even if is_expert=True (e.g. query contains "search" or "python"), no <evidence> means Agent still runs!
    resp_text, _, tool_used, tool_result = await svc.chat(
        message="search web for python jobs",
        mode=AgentMode.AGENT,
        is_expert=True,
        expert_context="",
    )
    mock_agent.run.assert_awaited_once()
    assert resp_text == "Ran web search"
    assert tool_used == "web_search"
    assert tool_result is not None

    # When <evidence> from an uploaded PDF IS present, ChatService uses RAG companion mode.
    mock_agent.run.reset_mock()
    rag_text, _, rag_tool, _ = await svc.chat(
        message="what is on my aadhar card",
        mode=AgentMode.AGENT,
        is_expert=True,
        expert_context="<evidence>\n[Source: Aadhar card_2.pdf]\nRohan Satish Mane\n</evidence>",
    )
    mock_agent.run.assert_not_called()
    assert rag_text == "RAG companion answer"
    assert rag_tool is None

