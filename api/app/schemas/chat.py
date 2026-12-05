"""
api/app/schemas/chat.py

Pydantic schemas for the /chat endpoint.
"""

from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, Field


class ChatRequest(BaseModel):
    """Request schema for POST /chat."""

    message: str = Field(
        description="The user's input message. Supports English, Hindi, Marathi, and Hinglish.",
        min_length=1,
        max_length=8192,
    )
    conversation_id: UUID | None = Field(
        default=None,
        description=(
            "Optional conversation UUID for multi-turn context. "
            "If None, a new conversation is started. "
        ),
    )
    mode: Literal["companion", "agent"] = Field(
        default="companion",
        description=(
            "Operating mode. "
            "'companion' — pure conversational AI, no tools. "
            "'agent' — tool-enabled mode; NyxAI can take real actions."
        ),
    )
    tts: bool = Field(
        default=True,
        description="Whether to generate TTS audio in response. Default: True.",
    )
    voice: str | None = Field(
        default=None,
        description="Optional TTS voice ID override (e.g., 'af_heart', 'af_bella', 'af_nova').",
    )
    voice_mode: bool = Field(
        default=False,
        description="When True, enforces concise 1-2 sentence spoken conversational pacing.",
    )
    auto_approve: bool = Field(
        default=True,
        description="When True in agent mode, allowlisted confirmation tools (e.g. open_application) run automatically.",
    )
    assistant_mode: Literal["auto", "companion", "expert"] = Field(
        default="auto",
        description="Response style: 'auto' switches dynamically between casual Companion and ChatGPT Expert/RAG mode.",
    )
    document_ids: list[str] = Field(
        default_factory=list,
        description="Optional list of uploaded knowledge document UUIDs to retrieve evidence from.",
    )
    use_web_search: bool = Field(
        default=False,
        description="When True, runs headless quick search and injects live web snippets into context.",
    )

    model_config = {
        "json_schema_extra": {
            "examples": [
                {
                    "summary": "Companion mode (default)",
                    "value": {
                        "message": "Hello NyxAI! आज काय plan आहे?",
                        "conversation_id": None,
                        "mode": "companion",
                    },
                },
                {
                    "summary": "Agent mode — battery check",
                    "value": {
                        "message": "What's my battery level?",
                        "conversation_id": None,
                        "mode": "agent",
                    },
                },
                {
                    "summary": "Agent mode — open app",
                    "value": {
                        "message": "VS Code उघड.",
                        "conversation_id": None,
                        "mode": "agent",
                    },
                },
            ]
        }
    }


class VisemeFrameSchema(BaseModel):
    """Timed mouth-opening viseme frame generated from synthesized audio."""

    time_seconds: float
    mouth_open: float
    viseme: str


class AgentConfirmRequest(BaseModel):
    """Request schema for POST /agent/confirm."""

    tool_name: str = Field(min_length=1, max_length=128)
    arguments: dict[str, Any] = Field(default_factory=dict)
    conversation_id: UUID | None = None
    tts: bool = True
    voice: str | None = None


class ChatResponse(BaseModel):
    """Response schema for POST /chat."""

    response: str = Field(description="NyxAI's reply to the user's message.")
    conversation_id: UUID = Field(
        description=(
            "UUID for this conversation session. "
            "Pass this back in subsequent requests to maintain context."
        )
    )
    model: str = Field(description="The LLM model that generated this response.")
    mode: Literal["companion", "agent"] = Field(
        description="The mode that was used to generate this response."
    )
    tool_used: str | None = Field(
        default=None,
        description=(
            "Name of the tool that was called, if any. "
            "Only set when mode='agent' and a tool was invoked."
        ),
    )
    tool_result: dict[str, Any] | None = Field(
        default=None,
        description=(
            "Raw output data from the tool, if one was called. "
            "Structure varies by tool."
        ),
    )
    audio: str | None = Field(
        default=None,
        description="Base64-encoded WAV audio of NyxAI's speech response.",
    )
    visemes: list[VisemeFrameSchema] = Field(
        default_factory=list,
        description="Timed lip-sync frames aligned with the audio output.",
    )
    emotion: str = Field(
        default="idle",
        description="Suggested avatar emotional state for the response.",
    )
    assistant_mode: str = Field(
        default="companion",
        description="Resolved persona mode ('companion' or 'expert').",
    )
    sources: list[dict[str, Any]] = Field(
        default_factory=list,
        description="Retrieved PDF/image/web citations supporting this answer.",
    )

    model_config = {
        "json_schema_extra": {
            "examples": [
                {
                    "summary": "Companion response",
                    "value": {
                        "response": "अरे, मी NyxAI! आज सगळं ठीक आहे. 😊",
                        "conversation_id": "550e8400-e29b-41d4-a716-446655440000",
                        "model": "qwen2.5:3b",
                        "mode": "companion",
                        "tool_used": None,
                        "tool_result": None,
                    },
                },
                {
                    "summary": "Agent response with battery tool",
                    "value": {
                        "response": "Your battery is at 78% and charging! ⚡",
                        "conversation_id": "550e8400-e29b-41d4-a716-446655440001",
                        "model": "qwen2.5:3b",
                        "mode": "agent",
                        "tool_used": "get_battery_status",
                        "tool_result": {
                            "percent": 78.0,
                            "plugged_in": True,
                            "status": "Charging",
                        },
                    },
                },
            ]
        }
    }
