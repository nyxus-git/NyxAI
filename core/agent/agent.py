"""
core/agent/agent.py

NyxAI Agent — the agentic reasoning loop.

This module implements the core agent that can use tools to complete tasks.
It sits above the LLM provider and uses the ToolRegistry to dispatch tool
calls when the LLM decides to use them.

How it works (single agent turn):
  1. Build message list: [system_prompt] + [history] + [user_message]
  2. Call llm.chat_with_tools() with all registered tools
  3. If LLM returns text → done, return the response
  4. If LLM returns a tool call:
      a. Check safety policy via ToolRegistry.dispatch()
      b. Execute the tool
      c. Append tool result as a "tool" message
      d. Call LLM again with the tool result → get final natural response
  5. Repeat up to MAX_ITERATIONS to handle multi-tool tasks
  6. Return AgentResponse with result + metadata

Design notes:
  - MAX_ITERATIONS caps the loop to prevent infinite tool calling
  - The agent uses a LOWER temperature (0.5) for tool selection vs. companion chat
  - Tool results are fed back as the 'tool' message role (Ollama multi-turn tool format)
  - If the LLM keeps calling tools beyond MAX_ITERATIONS, we return the last tool result
    as a fallback response instead of silently failing
"""

from __future__ import annotations

import json
import re
import uuid
import aiosqlite

from core.agent.router import DomainClassifier
from core.agent.schemas import AgentResponse, ToolCall, ToolResult
from core.agent.tool_registry import ToolNotFoundError, ToolPermissionError, ToolRegistry, ToolValidationError
from core.brain.llm import LLMProvider, Message, MessageRole
from core.brain.prompts import current_time_context, get_system_prompt
from core.logging import get_logger

logger = get_logger(__name__)

# Maximum number of tool call iterations per agent turn.
# Prevents infinite loops if the LLM keeps calling tools without converging.
MAX_ITERATIONS = 4

# Read-only / bookkeeping tools whose display_text is already the answer.
# Returning it directly skips a second LLM call (faster, and nothing gets reworded wrongly).
DIRECT_REPLY_TOOLS = frozenset({
    "get_battery_status", "get_cpu_usage", "get_ram_usage", "get_gpu_status",
    "get_current_time", "get_current_track", "list_tasks", "add_task",
    "complete_task", "set_reminder", "git_status", "git_diff", "git_log",
})

# Requests for the state of this machine or the user's data: only a tool can answer these
_LIVE_DATA_RE = re.compile(
    r"\b(my|this (?:pc|laptop|computer|system|machine)|right now|currently)\b.*"
    r"\b(ram|cpu|gpu|battery|disk|processes|tasks|reminders|files|folder|directory|screen|emails?)\b"
    r"|\b(ram|cpu|gpu|battery|disk)\b.*\b(my|right now|currently|temperature|usage)\b"
    r"|\b(list|show)\b.*\b(files|tasks|folder|directory)\b",
    re.IGNORECASE,
)

NO_TOOLS_NOTE = (
    "\n\nNo tool was run for this message, so you have not performed any action and have no live data. "
    "If the user wants an action, ask them to state it plainly."
)


def _extract_inline_tool_call(text: str) -> ToolCall | None:
    """Parse raw JSON tool call emitted in content (optionally fenced) by small/fine-tuned models."""
    stripped = (text or "").strip()
    if stripped.startswith("```"):
        stripped = re.sub(r"^```(?:json)?\s*|\s*```$", "", stripped, flags=re.IGNORECASE | re.DOTALL).strip()
    if not stripped.startswith("{"):
        return None
    try:
        parsed = json.loads(stripped)
        if isinstance(parsed, dict):
            tool_name = parsed.get("name") or parsed.get("tool")
            if isinstance(tool_name, str) and tool_name.strip():
                args = parsed.get("arguments") or {}
                if isinstance(args, dict):
                    return ToolCall(name=tool_name.strip(), arguments=args)
    except Exception:
        return None
    return None

# Agent mode system prompt extension — appended to the base system prompt
# when running in agent mode to prime the model for tool use.
AGENT_SYSTEM_PROMPT_SUFFIX = """

## Agent Mode — Tool Use
You now have access to tools that let you take real actions on this Linux computer, read files, search the web, and manage tasks.

When the user asks for something you can do with a tool:
  - Use the appropriate tool — do NOT make up information.
  - For complex requests, THINK step-by-step. You can use multiple tools sequentially to achieve a goal.
  - IMPORTANT: If a task requires more than one step, use `create_plan` first to write down what you will do. As you complete steps, use `update_plan` to track your progress.
  - Do NOT call multiple tools in one response unless the user explicitly asks for multiple things.
  - After a tool returns its result, evaluate if you need to use another tool to finish the job, or respond naturally in the user's language.

When the user asks something conversational that does NOT need a tool:
  - Respond directly — do not call a tool unnecessarily.
  - Only use tools when they add real value.

Tool use examples:
  - "What's my battery?" → use get_battery_status
  - "Open Firefox" / "Launch VS Code" → use open_application(application="firefox")
  - "Summarize my notes.txt" → use read_file on notes.txt
  - "Research quantum computing" → use web_search, then read_webpage on the best result.
  - "How are you?" → respond directly, no tool needed

CRITICAL HONESTY RULE:
  - Never claim you opened an application, ran a tool, or changed something unless the tool actually returned success=True in its ToolResult. If a tool failed or wasn't found, tell the user honestly.
"""


class NyxAgent:
    """
    The NyxAI agent that combines LLM reasoning with tool execution.

    Wraps an LLMProvider and a ToolRegistry to create an agent capable
    of using tools to help the user.

    Args:
        llm_provider: The LLM backend to use for reasoning.
        tool_registry: The registry of available tools.
        max_iterations: Maximum tool call iterations per turn. Default: 3.
    """

    def __init__(
        self,
        llm_provider: LLMProvider,
        tool_registry: ToolRegistry,
        max_iterations: int = MAX_ITERATIONS,
        router: DomainClassifier | None = None,
    ) -> None:
        self._llm = llm_provider
        self._registry = tool_registry
        self._max_iterations = max_iterations
        self._router = router or DomainClassifier()
        self._tools_for_ollama = tool_registry.get_tools_for_ollama()

        logger.info(
            "nyx_agent_initialized",
            model=llm_provider.get_model_name(),
            tool_count=len(self._tools_for_ollama),
            max_iterations=max_iterations,
        )

    async def run(
        self,
        message: str,
        history: list[Message] | None = None,
        conversation_id: str | None = None,
        auto_approve: bool = False,
        voice_mode: bool = False,
        memory_context: str = "",
    ) -> AgentResponse:
        """
        Process a user message with full tool-calling capability.

        This is the main entry point for agent mode. It manages the entire
        plan → tool → observe → respond loop.

        Args:
            message: The user's input text.
            history: Previous conversation messages (user + assistant turns).
                     System prompt is added automatically.

        Returns:
            AgentResponse with the final response content and tool metadata.
        """
        history = _trim_history(history or [])
        conv_id = str(uuid.uuid4())[:8]  # Short ID for log correlation

        logger.info(
            "agent_run_start",
            conversation_prefix=conv_id,
            message_preview=message[:60],
            history_length=len(history),
        )

        # Build initial message list (compact prompt in voice mode for lower latency)
        system_content = get_system_prompt(compact=voice_mode, tools=True)
        if voice_mode:
            system_content += "\n\n## Voice Mode Speed Rule\nReply concisely in 1-2 short, natural spoken sentences unless detailed explanation is requested."

        # Enforce clean English-only responses
        system_content += (
            "\n\n## LANGUAGE RULE\n"
            "- Always reply ONLY in clear, natural conversational English."
        )
        
        # Media safeguard
        system_content += "\n\n## Media & Browser Safeguard\nNEVER open YouTube, launch web browsers, or play songs unless the user explicitly requested it with words like 'YouTube' or 'play'."

        # Inject active plan if it exists
        if conversation_id:
            try:
                async with aiosqlite.connect("./data/nyx_memory.db") as conn:
                    cursor = await conn.execute(
                        "SELECT content FROM plans WHERE conversation_id = ? AND status = 'active'",
                        (conversation_id,)
                    )
                    row = await cursor.fetchone()
                    if row:
                        system_content += f"\n\n## ACTIVE PLAN\nYou have an active plan for this task:\n{row[0]}"
            except Exception as e:
                logger.error("agent_fetch_plan_failed", error=str(e))
                
        # Domain classification for dynamic prompt & tool pruning
        detected_domains = self._router.classify(message, history=history)
        if detected_domains:
            initial_tools = self._registry.get_tools_for_ollama(categories=detected_domains)
        else:
            # For pure chitchat / conversational queries:
            # If full registry has many tools (>4), prune tools to empty to eliminate tool hallucination!
            # If small registry (e.g. test fixtures with 1 tool), keep registered tools.
            initial_tools = [] if len(self._tools_for_ollama) > 4 else self._tools_for_ollama

        logger.debug(
            "agent_domain_classified",
            conversation_prefix=conv_id,
            detected_domains=detected_domains,
            pruned_tool_count=len(initial_tools),
            total_tool_count=len(self._tools_for_ollama),
        )

        system_content += AGENT_SYSTEM_PROMPT_SUFFIX if initial_tools else NO_TOOLS_NOTE
        if memory_context:
            system_content += f"\n\n{memory_context}"
        system_content += f"\n\n{current_time_context()}"

        system_message = Message(role=MessageRole.SYSTEM, content=system_content)
        user_message = Message(role=MessageRole.USER, content=message)

        # Working message list — grows with each tool call iteration
        messages: list[Message] = [system_message] + history + [user_message]

        tool_used: str | None = None
        tool_result_data: dict | None = None
        iterations = 0

        # ── Agentic loop
        while iterations < self._max_iterations:
            iterations += 1

            logger.debug(
                "agent_llm_call",
                conversation_prefix=conv_id,
                iteration=iterations,
                message_count=len(messages),
            )

            # Keep domain-pruned tools across iterations so all 41 tool schemas don't bloat context;
            # only widen to full registry if an earlier tool failed to be found.
            active_tools = initial_tools if initial_tools else []
            llm_response = await self._llm.chat_with_tools(
                messages=messages,
                tools=active_tools,
                temperature=0.1,  # Low temp for deterministic, accurate tool selection
            )

            # Case 1: LLM responded with text — no native tool_calls
            if not llm_response.has_tool_calls:
                inline_tc = _extract_inline_tool_call(llm_response.content)
                if inline_tc is not None:
                    if tool_used is None:
                        # Model emitted tool JSON as text; execute it cleanly as a real tool call
                        llm_response.tool_calls = [inline_tc]
                    else:
                        # A tool already ran and model echoed raw JSON instead of summarizing;
                        # synthesize a clean natural-language summary without tools.
                        summary_resp = await self._llm.chat(
                            messages=messages + [
                                Message(
                                    role=MessageRole.USER,
                                    content="Summarize the tool result above in 1-3 clear sentences for the user. Do not output JSON.",
                                )
                            ],
                            temperature=0.3,
                            max_tokens=200,
                        )
                        from core.brain.language import normalize_response_text
                        return AgentResponse(
                            content=normalize_response_text(summary_resp.content),
                            model=summary_resp.model,
                            tool_used=tool_used,
                            tool_result=tool_result_data,
                            iterations=iterations,
                        )

            if (
                not llm_response.has_tool_calls
                and tool_used is None
                and active_tools
                and _LIVE_DATA_RE.search(message)
                and not re.match(r"\s*(explain|how (?:do|does|can|to)|why)\b", message, re.IGNORECASE)
            ):
                if iterations == 1:
                    logger.warning("agent_skipped_tool_retrying", conversation_prefix=conv_id)
                    # Retry without history: earlier chat is what usually pulls the model off tool use
                    messages = [system_message, user_message, Message(
                        role=MessageRole.SYSTEM,
                        content="Call the matching tool now. Do not answer from memory.",
                    )]
                    continue
                return AgentResponse(
                    content="I couldn't get that from your system, and I won't guess. Try rephrasing it.",
                    model=llm_response.model,
                    iterations=iterations,
                )

            if not llm_response.has_tool_calls:
                # Guard against small-model refusal ONLY when user explicitly asked to launch an app
                if (
                    tool_used is None
                    and iterations == 1
                    and "applications" in detected_domains
                    and re.search(
                        r"\b(cannot open|can't open|don't have|text-based)\b",
                        llm_response.content,
                        re.IGNORECASE,
                    )
                ):
                    logger.warning(
                        "agent_hallucinated_launch_retrying",
                        conversation_prefix=conv_id,
                        content_preview=llm_response.content[:80],
                    )
                    messages.append(Message(role=MessageRole.ASSISTANT, content=llm_response.content))
                    messages.append(
                        Message(
                            role=MessageRole.USER,
                            content=(
                                "You ARE running in Desktop Agent mode on Linux with the `open_application` tool. "
                                "Call `open_application` right now to actually launch the requested application."
                            ),
                        )
                    )
                    continue

                logger.info(
                    "agent_responded_directly",
                    conversation_prefix=conv_id,
                    iteration=iterations,
                )
                from core.brain.language import normalize_response_text
                norm_content = normalize_response_text(llm_response.content)
                return AgentResponse(
                    content=norm_content,
                    model=llm_response.model,
                    tool_used=tool_used,
                    tool_result=tool_result_data,
                    iterations=iterations,
                )

            # Case 2: LLM wants to call a tool
            # Process the first tool call (handle one at a time for safety)
            raw_tool_call: ToolCall = llm_response.tool_calls[0]
            # Normalize tool name and argument parameter aliases to eliminate LLM syntax drift
            tool_call: ToolCall = self._registry.normalize_tool_call(raw_tool_call)

            logger.info(
                "agent_tool_call_received",
                conversation_prefix=conv_id,
                iteration=iterations,
                raw_tool_name=raw_tool_call.name,
                normalized_tool_name=tool_call.name,
                arguments=tool_call.arguments,
            )

            # Append the LLM's tool call decision to the message history
            # This is required by Ollama's multi-turn tool format:
            # the assistant message that contained the tool_call must be in history
            assistant_tool_msg = Message(
                role=MessageRole.ASSISTANT,
                content=llm_response.content or "",  # Usually empty when calling a tool
            )
            messages.append(assistant_tool_msg)

            # Execute the tool via the registry (enforces safety + validation)
            tool_result = await self._execute_tool(tool_call, conv_id, confirmed=auto_approve)

            # Track which tool was used (for the AgentResponse metadata)
            tool_used = tool_call.name
            tool_result_data = tool_result.data

            # Append tool result using native 'tool' role for accurate Ollama multi-turn parsing
            tool_result_message = Message(
                role=MessageRole.TOOL,
                content=tool_result.to_llm_content(),
                tool_name=tool_call.name,
            )
            messages.append(tool_result_message)

            if (
                tool_result.success
                and tool_result.display_text
                and tool_call.name in DIRECT_REPLY_TOOLS
                and len(llm_response.tool_calls) == 1
                and not re.search(r"\b(and|then|also)\b", message, re.IGNORECASE)
            ):
                return AgentResponse(
                    content=tool_result.display_text,
                    model=llm_response.model,
                    tool_used=tool_used,
                    tool_result=tool_result_data,
                    iterations=iterations,
                )

            # If tool failed, ask LLM to inform user gracefully
            if not tool_result.success:
                logger.warning(
                    "agent_tool_failed",
                    conversation_prefix=conv_id,
                    tool_name=tool_call.name,
                    error=tool_result.error,
                )
                # Continue loop — let LLM respond to the failure result

            # Guard against empty tool-call arguments (e.g. execute_terminal_command() with no command)
            # before surfacing an unexecutable pending_confirmation card to the UI.
            if (
                tool_result.data.get("status") == "pending_confirmation"
                and tool_call.name
                in {
                    "execute_terminal_command",
                    "web_search",
                    "deep_search",
                    "open_url",
                    "read_webpage",
                    "summarize_webpage",
                    "open_application",
                }
                and not any(
                    isinstance(v, str) and v.strip()
                    for v in tool_call.arguments.values()
                )
            ):
                logger.warning(
                    "agent_tool_missing_arguments",
                    conversation_prefix=conv_id,
                    tool_name=tool_call.name,
                    arguments=tool_call.arguments,
                )
                messages[-1] = Message(
                    role=MessageRole.TOOL,
                    content=(
                        f"Tool '{tool_call.name}' failed: missing required argument value. "
                        "Provide the exact command, query, url, or application name and retry."
                    ),
                    tool_name=tool_call.name,
                )
                continue

            # If tool returned pending_confirmation, return immediately with arguments for UI approval
            if (
                tool_result.data.get("status") == "pending_confirmation"
            ):
                logger.info(
                    "agent_tool_needs_confirmation",
                    tool_name=tool_call.name,
                )
                return AgentResponse(
                    content=(
                        f"I'd like to {tool_call.name.replace('_', ' ')} for you "
                        f"({', '.join(f'{k}={v}' for k, v in tool_call.arguments.items())}), "
                        f"but I need your confirmation first. Click Approve to run it."
                    ),
                    model=llm_response.model,
                    tool_used=tool_call.name,
                    tool_result={
                        "status": "pending_confirmation",
                        "tool_name": tool_call.name,
                        "arguments": dict(tool_call.arguments),
                    },
                    iterations=iterations,
                )

        # ── Max iterations reached — return last content if available
        logger.warning(
            "agent_max_iterations_reached",
            conversation_prefix=conv_id,
            max_iterations=self._max_iterations,
        )

        # Make one final LLM call to synthesize a response from what we have
        final_response = await self._llm.chat(messages=messages)

        from core.brain.language import normalize_response_text
        norm_final = normalize_response_text(final_response.content)
        return AgentResponse(
            content=norm_final,
            model=final_response.model,
            tool_used=tool_used,
            tool_result=tool_result_data,
            iterations=iterations,
        )

    async def _execute_tool(
        self,
        tool_call: ToolCall,
        conv_id: str,
        confirmed: bool = False,
    ) -> ToolResult:
        """
        Execute a tool call with error handling.

        Wraps ToolRegistry.dispatch() to catch registry-level errors and
        convert them to ToolResult objects so the agent loop can continue.

        Args:
            tool_call: The tool call from the LLM.
            conv_id: Conversation prefix for log correlation.
            confirmed: Whether CONFIRMATION-level tools are approved to run.

        Returns:
            ToolResult — always returns a result, never raises.
        """
        try:
            result = await self._registry.dispatch(tool_call, confirmed=confirmed)
            return result

        except ToolNotFoundError as e:
            import difflib
            all_names = self._registry.get_tool_names()
            matches = difflib.get_close_matches(tool_call.name, all_names, n=1, cutoff=0.5)
            suggestion = f" Did you mean '{matches[0]}'?" if matches else ""
            hint = f" Available tools: {', '.join(sorted(all_names))}."
            logger.warning("agent_tool_not_found", tool_name=tool_call.name, suggestion=suggestion)
            return ToolResult(
                tool_name=tool_call.name,
                success=False,
                error=f"{str(e)}{suggestion}{hint}",
                display_text=f"I tried to use '{tool_call.name}' but it's not available.{suggestion}",
            )

        except ToolPermissionError as e:
            logger.warning("agent_tool_permission_denied", tool_name=tool_call.name)
            return ToolResult(
                tool_name=tool_call.name,
                success=False,
                error=str(e),
                display_text=(
                    f"'{tool_call.name}' requires permission level {e.level.name} "
                    f"and cannot be executed automatically."
                ),
            )

        except ToolValidationError as e:
            logger.warning("agent_tool_validation_failed", tool_name=tool_call.name)
            return ToolResult(
                tool_name=tool_call.name,
                success=False,
                error=str(e),
                display_text=f"The arguments for '{tool_call.name}' failed safety validation.",
            )

        except Exception as e:
            logger.exception("agent_tool_unexpected_error", tool_name=tool_call.name, error=str(e))
            return ToolResult(
                tool_name=tool_call.name,
                success=False,
                error=str(e),
                display_text=f"An unexpected error occurred while running '{tool_call.name}'.",
            )


def _trim_history(history: list[Message], max_chars: int = 6000) -> list[Message]:
    """
    Keep the most recent conversation messages within a character budget.

    Prevents long conversation histories from silently overflowing the model's
    context window and degrading tool-calling accuracy.
    """
    if not history:
        return []

    kept: list[Message] = []
    total_chars = 0
    for msg in reversed(history):
        msg_len = len(msg.content or "")
        if total_chars + msg_len > max_chars and kept:
            break
        kept.append(msg)
        total_chars += msg_len

    kept.reverse()
    return kept
