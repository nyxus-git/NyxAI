"""Regression tests: instant answers, memory commands and routing false positives."""

from unittest.mock import AsyncMock, MagicMock

import pytest

from core.agent.agent import NyxAgent
from core.agent.router import DomainClassifier
from core.agent.supervisor import NyxSupervisor
from core.agent.tool_registry import build_default_registry
from core.brain.llm import LLMProvider, LLMResponseWithTools
from core.brain.prompts import get_system_prompt
from core.knowledge.rag_context import detect_expert_mode, is_web_search_query
from core.memory import MemoryDatabase, MemoryService
from core.memory.commands import handle_memory_command


@pytest.fixture
def supervisor() -> NyxSupervisor:
    llm = MagicMock(spec=LLMProvider)
    llm.get_model_name.return_value = "qwen2.5:3b"
    return NyxSupervisor(llm, build_default_registry(), base_agent=MagicMock(run=AsyncMock()))


@pytest.mark.asyncio
async def test_time_is_answered_without_llm(supervisor: NyxSupervisor) -> None:
    res = await supervisor.try_instant("What time is it?", read_only=True)
    assert res is not None and res.tool_used == "get_current_time"


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "message",
    [
        "explain the difference between cpu and ram",
        "brief me on quantum computing",
        "what time should I wake up",
        "play lofi on youtube",
        "activate all tasks",
    ],
)
async def test_read_only_instant_leaves_these_to_the_model(supervisor: NyxSupervisor, message: str) -> None:
    assert await supervisor.try_instant(message, read_only=True) is None


@pytest.mark.asyncio
async def test_remember_recall_forget(tmp_path) -> None:
    db = MemoryDatabase(db_path=str(tmp_path / "m.db"))
    await db.initialize()
    memory = MemoryService(db=db)

    assert "I like green tea" in await handle_memory_command("remember that I like green tea", memory)
    assert "I like green tea" in await handle_memory_command("what do you know about me?", memory)
    assert await handle_memory_command("do you remember my birthday?", memory) is None
    assert await handle_memory_command("forget about it", memory) is None
    assert "Forgotten" in await handle_memory_command("forget that I like green tea", memory)
    assert await memory.long_term.get_all() == []


def test_personal_questions_are_not_document_mode() -> None:
    assert detect_expert_mode("what is your name") is False
    assert detect_expert_mode("what is on my aadhar card") is True


def test_local_file_search_is_not_sent_to_the_web() -> None:
    assert is_web_search_query("search for notes.txt") is False
    assert is_web_search_query("search for arch linux news") is True


def test_slash_in_prose_is_not_a_file_path() -> None:
    assert "files" not in DomainClassifier().classify("tea and/or coffee")
    assert "files" in DomainClassifier().classify("summarize /home/me/notes")


def test_prompts_contain_no_invented_name_or_contradiction() -> None:
    assert "Rohan" not in get_system_prompt(compact=True)
    assert "NO desktop tools" not in get_system_prompt(tools=True)


@pytest.mark.asyncio
async def test_agent_never_passes_off_an_invented_system_reading() -> None:
    llm = MagicMock(spec=LLMProvider)
    llm.get_model_name.return_value = "qwen2.5:3b"
    llm.chat_with_tools = AsyncMock(
        return_value=LLMResponseWithTools(content="RAM is 25% of 8GB.", model="qwen2.5:3b", tool_calls=[])
    )

    res = await NyxAgent(llm, build_default_registry()).run("show my ram and cpu processes")

    assert llm.chat_with_tools.await_count == 2
    assert "25%" not in res.content
