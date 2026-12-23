"""
api/app/services/chat_service.py

Chat orchestration service for NyxAI (Memory-Aware).

This service sits between the API router and the LLM/Agent layer.
It is responsible for:
  - Managing PERSISTENT conversation history via MemoryService 
  - Routing requests to the correct handler based on mode:
      * mode="companion" → direct LLM call
      * mode="agent"     → NyxAgent tool-calling loop
  - Injecting long-term memories + semantic context into the system prompt
  - Auto-recording tool executions as episodic events
  - Building the message list (system prompt + memory context + history + new message)


  - Replaced in-memory defaultdict with ShortTermMemory (SQLite-backed)
  - Added MemoryService injection for long-term + episodic + semantic memory
  - Memory context is appended to the system prompt on each request
  - Tool executions are recorded as episodic events automatically
"""

from __future__ import annotations

import uuid
from typing import TYPE_CHECKING, Any

from core.agent.agent import _trim_history
from core.agent.schemas import AgentMode
from core.brain.llm import LLMProvider, Message, MessageRole
from core.brain.prompts import current_time_context, get_system_prompt
from core.logging import get_logger
from core.memory import MemoryService
from core.memory.commands import handle_memory_command

if TYPE_CHECKING:
    from core.agent.agent import NyxAgent
    from core.agent.supervisor import NyxSupervisor

logger = get_logger(__name__)


class ChatService:
    """
    Manages conversational interactions with the LLM (companion mode)
    and the NyxAgent (agent mode).

    Conversation history is persisted to SQLite via MemoryService.
    Long-term memories and episodic context are injected into each request.

    Args:
        llm_provider: Any LLMProvider implementation. Injected at startup.
        memory_service: MemoryService for persistent history + memory injection.
        agent: Optional NyxAgent or NyxSupervisor for tool-calling mode. If None, agent mode
               falls back to companion mode with a warning.
    """

    def __init__(
        self,
        llm_provider: LLMProvider,
        memory_service: MemoryService,
        agent: "NyxAgent | NyxSupervisor | None" = None,
    ) -> None:
        self._llm = llm_provider
        self._memory = memory_service
        self._agent = agent

        logger.info(
            "chat_service_initialized",
            provider=type(llm_provider).__name__,
            model=llm_provider.get_model_name(),
            agent_enabled=agent is not None,
            memory_enabled=True,
        )

    async def chat(
        self,
        message: str,
        conversation_id: uuid.UUID | None = None,
        mode: AgentMode = AgentMode.COMPANION,
        auto_approve: bool = False,
        voice_mode: bool = False,
        expert_context: str = "",
        is_expert: bool = False,
    ) -> tuple[str, uuid.UUID, str | None, dict | None]:
        """
        Process a user message and return NyxAI's response.

        Routes to the appropriate handler based on mode:
          - COMPANION → direct LLM conversation
          - AGENT     → NyxAgent tool-calling loop

        Args:
            message: The user's input text.
            conversation_id: Optional UUID to continue an existing conversation.
                             If None, a new conversation is started.
            mode: Operating mode — COMPANION or AGENT.

        Returns:
            A tuple of (response_text, conversation_id, tool_used, tool_result).
        """
        # Generate a new ID if this is a fresh conversation
        if conversation_id is None:
            conversation_id = uuid.uuid4()
            logger.info(
                "chat_new_conversation",
                conversation_id=str(conversation_id),
                mode=mode.value,
            )
        else:
            logger.info(
                "chat_continue_conversation",
                conversation_id=str(conversation_id),
                mode=mode.value,
            )

        conv_key = str(conversation_id)

        # Ensure conversation row exists in SQLite
        await self._memory.short_term.ensure_conversation(
            conversation_id=conv_key,
            mode=mode.value,
        )

        # ── Instant paths: no LLM call, answers come straight from stored/live data
        instant = await self._handle_instant(message, mode)
        if instant is not None:
            response_text, tool_used, tool_result = instant
            await self._memory.short_term.save_message(conv_key, MessageRole.USER, message)
            await self._memory.short_term.save_message(conv_key, MessageRole.ASSISTANT, response_text)
            return response_text, conversation_id, tool_used, tool_result

        # ── Route to the correct handler
        has_doc_evidence = any(tag in (expert_context or "") for tag in ("<evidence>", "<web_search>"))
        if mode == AgentMode.AGENT and self._agent is not None and not has_doc_evidence:
            response_text, tool_used, tool_result = await self._handle_agent(
                message=message,
                conv_key=conv_key,
                auto_approve=auto_approve,
                voice_mode=voice_mode,
            )
        else:
            if mode == AgentMode.AGENT and self._agent is None:
                logger.warning(
                    "chat_agent_not_available",
                    message="Agent mode requested but NyxAgent not initialized. "
                            "Falling back to companion mode.",
                )
            response_text, tool_used, tool_result = await self._handle_companion(
                message=message,
                conv_key=conv_key,
                voice_mode=voice_mode,
                expert_context=expert_context,
                is_expert=is_expert,
            )

        return response_text, conversation_id, tool_used, tool_result

    async def _handle_instant(
        self, message: str, mode: AgentMode
    ) -> tuple[str, str | None, dict | None] | None:
        """Memory commands and live-data lookups that must not be left to the model."""
        from core.agent.supervisor import NyxSupervisor

        reply = await handle_memory_command(message, self._memory)
        if reply is not None:
            return reply, None, None

        # Agent mode reaches the supervisor anyway; companion mode only gets read-only answers
        if mode == AgentMode.COMPANION and isinstance(self._agent, NyxSupervisor):
            res = await self._agent.try_instant(message, read_only=True)
            if res is not None:
                return res.content, res.tool_used, res.tool_result
        return None

    async def _build_system_message(
        self,
        query: str,
        voice_mode: bool = False,
        is_expert: bool = False,
        extra_context: str = "",
    ) -> Message:
        """
        Build the system message with long-term memory and optional RAG/Web context injected.
        """
        base_prompt = get_system_prompt(compact=voice_mode and not is_expert, expert=is_expert)
        if voice_mode and not is_expert:
            base_prompt += "\nReply concisely in 1-2 short natural spoken sentences unless asked for detail."

        if not is_expert:
            base_prompt += (
                "\n\n## LANGUAGE RULE\n"
                "- Always reply ONLY in clear, natural conversational English."
            )

        memory_context = await self._memory.build_system_prompt_context(query=query)

        sections = [base_prompt]
        if isinstance(memory_context, str) and memory_context:
            sections.append(memory_context)
        if extra_context:
            sections.append(extra_context)
        # Last, so the unchanged part of the prompt stays cached between turns
        sections.append(current_time_context())

        return Message(role=MessageRole.SYSTEM, content="\n\n".join(sections))

    async def _handle_companion(
        self,
        message: str,
        conv_key: str,
        voice_mode: bool = False,
        expert_context: str = "",
        is_expert: bool = False,
    ) -> tuple[str, None, None]:
        """
        Handle a companion or ChatGPT Expert/RAG request — structured deep answers or casual chat.
        """
        # Retrieve persistent history from SQLite (keep recent 8 messages for fast, accurate context)
        history = _trim_history((await self._memory.short_term.get_history(conv_key))[-8:])

        # Build memory-aware + RAG-aware system message
        system_message = await self._build_system_message(
            query=message,
            voice_mode=voice_mode,
            is_expert=is_expert,
            extra_context=expert_context,
        )
        user_message = Message(role=MessageRole.USER, content=message)
        messages_to_send = [system_message] + history + [user_message]

        logger.debug(
            "companion_sending_to_llm",
            conversation_id=conv_key,
            total_messages=len(messages_to_send),
            history_length=len(history),
            is_expert=is_expert,
        )

        llm_response = await self._llm.chat(
            messages_to_send,
            temperature=0.35 if is_expert else 0.7,
            max_tokens=700 if is_expert else (120 if voice_mode else None),
        )

        from core.brain.language import detect_response_language, normalize_response_text
        detected_lang = detect_response_language(llm_response.content)
        reply_content = normalize_response_text(llm_response.content, detected_lang)

        # Persist both messages to SQLite
        await self._memory.short_term.save_message(
            conversation_id=conv_key,
            role=MessageRole.USER,
            content=message,
        )
        await self._memory.short_term.save_message(
            conversation_id=conv_key,
            role=MessageRole.ASSISTANT,
            content=reply_content,
        )

        logger.info(
            "companion_complete",
            conversation_id=conv_key,
            model=llm_response.model,
            prompt_tokens=llm_response.prompt_tokens,
            completion_tokens=llm_response.completion_tokens,
        )

        return reply_content, None, None

    async def _handle_agent(
        self,
        message: str,
        conv_key: str,
        auto_approve: bool = False,
        voice_mode: bool = False,
    ) -> tuple[str, str | None, dict | None]:
        """
        Handle an agent mode request — tool-calling agentic loop.

        Retrieves persistent history, delegates to NyxAgent, persists the
        result turn, and records tool executions as episodic events.

        Returns:
            (response_text, tool_used, tool_result)
        """
        # Retrieve persistent history from SQLite (keep recent 8 messages for fast, accurate context)
        history = (await self._memory.short_term.get_history(conv_key))[-8:]

        logger.debug(
            "agent_delegating",
            conversation_id=conv_key,
            history_length=len(history),
            auto_approve=auto_approve,
        )

        assert self._agent is not None, "_handle_agent called without an initialized NyxAgent"
        agent_response = await self._agent.run(
            message=message,
            history=history,
            conversation_id=conv_key,
            auto_approve=auto_approve,
            voice_mode=voice_mode,
            memory_context=await self._memory.build_system_prompt_context(query=message),
        )

        # Persist both messages
        await self._memory.short_term.save_message(
            conversation_id=conv_key,
            role=MessageRole.USER,
            content=message,
        )
        await self._memory.short_term.save_message(
            conversation_id=conv_key,
            role=MessageRole.ASSISTANT,
            content=agent_response.content,
        )

        # Record tool execution as episodic event if a tool was used
        if agent_response.tool_used and self._memory._episodic_enabled:
            await self._memory.episodic.record_tool_execution(
                tool_name=agent_response.tool_used,
                description=f"Executed tool: {agent_response.tool_used}",
                conversation_id=conv_key,
                tool_result=agent_response.tool_result,
            )

        logger.info(
            "agent_complete",
            conversation_id=conv_key,
            model=agent_response.model,
            tool_used=agent_response.tool_used,
            iterations=agent_response.iterations,
        )

        return agent_response.content, agent_response.tool_used, agent_response.tool_result

    def get_history(self, conversation_id: uuid.UUID) -> list[Message]:
        """
        Compatibility shim — returns empty list.

        Use memory_service.short_term.get_history() for async history access.
        Kept for backwards compatibility.

        Args:
            conversation_id: Ignored.

        Returns:
            Empty list.
        """
        logger.warning(
            "chat_service_get_history_deprecated",
            message="Use MemoryService.short_term.get_history() instead.",
        )
        return []

    async def clear_conversation(self, conversation_id: uuid.UUID) -> None:
        """
        Clear history for a conversation.

        Delegates to MemoryService for persistent deletion.

        Args:
            conversation_id: The conversation UUID to clear.
        """
        await self._memory.short_term.clear_conversation(str(conversation_id))
