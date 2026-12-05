"""
api/app/routers/chat.py

Chat endpoint router for NyxAI.

POST /chat

Accepts a user message, routes it through the ChatService to either:
  - Companion mode: Direct LLM conversation (mode="companion", default)
  - Agent mode: Tool-calling agentic loop (mode="agent")

Returns NyxAI's response with optional tool metadata.

The router delegates all business logic to ChatService — keeping the
router thin and focused only on HTTP concerns (request parsing,
response formatting, error handling).
"""

import json
import uuid

from fastapi import APIRouter, HTTPException, Request, status
from fastapi.responses import StreamingResponse

from api.app.schemas.chat import (
    AgentConfirmRequest,
    ChatRequest,
    ChatResponse,
    VisemeFrameSchema,
)
from api.app.services.avatar_service import (
    detect_response_emotion,
    synthesize_speech_with_visemes,
)
from core.agent.schemas import AgentMode, ToolCall
from core.agent.tool_registry import ToolNotFoundError, ToolPermissionError, ToolValidationError
from core.brain.llm import LLMConnectionError, LLMModelError, LLMTimeoutError
from core.logging import get_logger

logger = get_logger(__name__)

router = APIRouter(tags=["Chat"])


@router.post(
    "/chat",
    response_model=ChatResponse,
    summary="Send a message to NyxAI",
    description=(
        "Send a text message to NyxAI and receive a response. "
        "Supports English, Hindi, Marathi, and Hinglish. "
        "Use mode='companion' (default) for conversation, "
        "or mode='agent' to enable tool-calling (battery, apps, web search, etc)."
    ),
    responses={
        200: {"description": "NyxAI responded successfully."},
        422: {"description": "Invalid request (e.g., empty message)."},
        503: {"description": "Ollama LLM is unavailable."},
        504: {"description": "LLM request timed out."},
    },
)
async def chat(request: Request, body: ChatRequest) -> ChatResponse:
    """
    Process a user message and return NyxAI's response.

    Args:
        request: FastAPI Request object (used to access app.state).
        body: Validated ChatRequest with message, optional conversation_id, and mode.

    Returns:
        ChatResponse with NyxAI's reply, conversation metadata, and optional tool info.

    Raises:
        503: If Ollama is not running or the model is unavailable.
        504: If the LLM request times out.
        500: For unexpected errors.
    """
    chat_service = request.app.state.chat_service

    # Log incoming request (truncate message for log readability)
    message_preview = body.message[:80] + "..." if len(body.message) > 80 else body.message
    logger.info(
        "chat_request",
        conversation_id=str(body.conversation_id) if body.conversation_id else "new",
        message_preview=message_preview,
        message_length=len(body.message),
        mode=body.mode,
    )

    # Convert string mode to AgentMode enum
    agent_mode = AgentMode(body.mode)
    knowledge_store = getattr(request.app.state, "knowledge_store", None)

    from core.knowledge.rag_context import gather_rag_and_search_context
    is_expert, rag_context, sources = await gather_rag_and_search_context(
        query=body.message,
        knowledge_store=knowledge_store,
        assistant_mode=body.assistant_mode,
        document_ids=body.document_ids,
        use_web_search=body.use_web_search,
    )

    try:
        response_text, conversation_id, tool_used, tool_result = await chat_service.chat(
            message=body.message,
            conversation_id=body.conversation_id,
            mode=agent_mode,
            auto_approve=body.auto_approve,
            voice_mode=body.voice_mode,
            expert_context=rag_context,
            is_expert=is_expert,
        )

    except LLMConnectionError as e:
        logger.error("chat_llm_connection_error", error=str(e))
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail={
                "error": "llm_unavailable",
                "message": str(e),
                "hint": "Make sure Ollama is running: ollama serve",
            },
        ) from e

    except LLMModelError as e:
        logger.error("chat_llm_model_error", error=str(e))
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail={
                "error": "model_unavailable",
                "message": str(e),
            },
        ) from e

    except LLMTimeoutError as e:
        logger.error("chat_llm_timeout", error=str(e))
        raise HTTPException(
            status_code=status.HTTP_504_GATEWAY_TIMEOUT,
            detail={
                "error": "llm_timeout",
                "message": str(e),
                "hint": "The model may still be loading. Try again in a moment.",
            },
        ) from e

    except Exception as e:
        logger.exception("chat_unexpected_error", error=str(e))
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail={
                "error": "internal_error",
                "message": "An unexpected error occurred. Check the server logs.",
            },
        ) from e

    audio_b64 = None
    visemes_raw: list[dict] = []
    if body.tts:
        tts_speaker = getattr(request.app.state, "tts_speaker", None)
        if tts_speaker:
            try:
                audio_b64, visemes_raw = await synthesize_speech_with_visemes(
                    tts_speaker=tts_speaker,
                    text=response_text,
                    voice=body.voice,
                )
            except Exception as e:
                logger.warning("chat_tts_synthesis_failed", error=str(e))

    emotion = detect_response_emotion(
        response_text,
        tool_used=tool_used,
        tool_result=tool_result,
    )

    return ChatResponse(
        response=response_text,
        conversation_id=conversation_id,
        model=request.app.state.llm_provider.get_model_name(),
        mode=body.mode,
        tool_used=tool_used,
        tool_result=tool_result,
        audio=audio_b64,
        visemes=[VisemeFrameSchema(**frame) for frame in visemes_raw],
        emotion=emotion,
        assistant_mode="expert" if is_expert else "companion",
        sources=sources,
    )


@router.post("/chat/stream", summary="Stream a chat response as NDJSON")
async def chat_stream(request: Request, body: ChatRequest) -> StreamingResponse:
    """
    Stream tokens immediately for conversational or Expert/RAG/Interview queries,
    or return instant fast-path / tool results as a single NDJSON completion event.
    """
    chat_service = request.app.state.chat_service
    llm_provider = request.app.state.llm_provider
    memory_service = chat_service._memory
    knowledge_store = getattr(request.app.state, "knowledge_store", None)

    async def event_generator():
        try:
            from core.agent.router import DomainClassifier
            from core.brain.llm import Message, MessageRole
            from core.knowledge.rag_context import gather_rag_and_search_context

            conv_uuid = body.conversation_id or uuid.uuid4()
            conv_key = str(conv_uuid)
            await memory_service.short_term.ensure_conversation(
                conversation_id=conv_key,
                mode=body.mode,
            )

            clean = body.message.strip().lower()
            is_fastpath = (
                not body.document_ids
                and not body.use_web_search
                and body.assistant_mode != "expert"
                and (
                    clean in {
                        "hi", "hey", "hello", "hi nyx", "hey nyx", "hello nyx", "wake up nyx", "nyx",
                    }
                    or any(
                        k in clean
                        for k in (
                            "system health", "full system health", "telemetry check", "cpu and ram",
                            "battery and cpu", "check my battery", "what's my battery", "what is my battery",
                            "arch update", "arch linux update", "pacman -qu", "checkupdates",
                            "scan job", "job board", "jobs queue", "pending jobs", "job matches",
                            "activate all tasks", "activate tasks", "morning routine", "daily briefing",
                            "daily digest", "morning briefing", "system briefing", "brief me", "run all tasks",
                            "youtube",
                        )
                    )
                )
            )

            agent_mode = AgentMode(body.mode)
            detected_domains = DomainClassifier().classify(body.message) if agent_mode == AgentMode.AGENT else []

            # Route desktop/system/app tools when explicitly requested and no RAG docs are attached
            use_agent_tools = (
                not body.document_ids
                and not body.use_web_search
                and body.assistant_mode != "expert"
                and bool(detected_domains)
                and detected_domains != ["browser"]
            )

            if is_fastpath or use_agent_tools:
                response_text, resolved_conv_id, tool_used, tool_result = await chat_service.chat(
                    message=body.message,
                    conversation_id=conv_uuid,
                    mode=agent_mode,
                    auto_approve=body.auto_approve,
                    voice_mode=body.voice_mode,
                )
                emotion = detect_response_emotion(
                    response_text, tool_used=tool_used, tool_result=tool_result
                )
                payload = {
                    "type": "done",
                    "response": response_text,
                    "conversation_id": str(resolved_conv_id),
                    "tool_used": tool_used,
                    "tool_result": tool_result,
                    "emotion": emotion,
                    "assistant_mode": "companion",
                    "sources": [],
                }
                yield json.dumps(payload) + "\n"
                return

            # Gather Hybrid pgvector RAG + headless Quick Web Search if in Expert/Auto/PDF mode
            is_expert, rag_context, sources = await gather_rag_and_search_context(
                query=body.message,
                knowledge_store=knowledge_store,
                assistant_mode=body.assistant_mode,
                document_ids=body.document_ids,
                use_web_search=body.use_web_search,
            )

            history = await memory_service.short_term.get_history(conv_key)
            history = history[-8:]
            system_msg = await chat_service._build_system_message(
                query=body.message,
                voice_mode=body.voice_mode,
                is_expert=is_expert,
                extra_context=rag_context,
            )
            user_msg = Message(role=MessageRole.USER, content=body.message)
            full_tokens: list[str] = []

            async for chunk in llm_provider.stream_chat(
                [system_msg] + history + [user_msg],
                temperature=0.35 if is_expert else 0.7,
                max_tokens=720 if is_expert else 260,
                num_ctx=4096 if is_expert else 2048,
            ):
                if await request.is_disconnected():
                    logger.info("chat_stream_client_disconnected")
                    return
                if chunk:
                    full_tokens.append(chunk)
                    yield json.dumps({"type": "token", "token": chunk}) + "\n"

            full_text = "".join(full_tokens).strip()
            from core.brain.language import detect_response_language, normalize_response_text
            full_text = normalize_response_text(full_text, detect_response_language(full_text))

            await memory_service.short_term.save_message(
                conversation_id=conv_key, role=MessageRole.USER, content=body.message
            )
            await memory_service.short_term.save_message(
                conversation_id=conv_key, role=MessageRole.ASSISTANT, content=full_text
            )

            emotion = detect_response_emotion(full_text)
            yield json.dumps(
                {
                    "type": "done",
                    "response": full_text,
                    "conversation_id": conv_key,
                    "tool_used": None,
                    "tool_result": None,
                    "emotion": emotion,
                    "assistant_mode": "expert" if is_expert else "companion",
                    "sources": sources,
                }
            ) + "\n"
        except Exception as exc:
            logger.warning("chat_stream_error", error=str(exc))
            yield json.dumps({"type": "error", "message": str(exc)}) + "\n"

    return StreamingResponse(event_generator(), media_type="application/x-ndjson")


@router.post(
    "/agent/confirm",
    response_model=ChatResponse,
    summary="Execute a pending confirmation-level tool approved by the user",
)
async def confirm_agent_tool(request: Request, body: AgentConfirmRequest) -> ChatResponse:
    """Execute a CONFIRMATION-level tool (e.g. open_application) after user approval."""
    registry = getattr(request.app.state, "tool_registry", None)
    if registry is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail={"error": "agent_unavailable", "message": "Tool registry is not initialized."},
        )

    conv_id = body.conversation_id or uuid.uuid4()
    tool_call = ToolCall(name=body.tool_name, arguments=body.arguments)

    try:
        result = await registry.dispatch(tool_call, confirmed=True)
    except (ToolNotFoundError, ToolPermissionError, ToolValidationError) as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"error": "tool_rejected", "message": str(exc)},
        ) from exc

    reply_text = (
        result.display_text
        if result.success and result.display_text
        else (result.error or f"Could not run {body.tool_name}.")
    )

    audio_b64 = None
    visemes_raw: list[dict] = []
    if body.tts:
        tts_speaker = getattr(request.app.state, "tts_speaker", None)
        if tts_speaker:
            try:
                audio_b64, visemes_raw = await synthesize_speech_with_visemes(
                    tts_speaker=tts_speaker,
                    text=reply_text,
                    voice=body.voice,
                )
            except Exception as exc:
                logger.warning("confirm_tts_failed", error=str(exc))

    emotion = detect_response_emotion(reply_text, tool_used=body.tool_name, tool_result=result.data or {"error": result.error})

    return ChatResponse(
        response=reply_text,
        conversation_id=conv_id,
        model=request.app.state.llm_provider.get_model_name(),
        mode="agent",
        tool_used=body.tool_name,
        tool_result=result.data or ({"error": result.error} if result.error else None),
        audio=audio_b64,
        visemes=[VisemeFrameSchema(**frame) for frame in visemes_raw],
        emotion=emotion,
    )
