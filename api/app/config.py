"""
api/app/config.py

NyxAI application configuration using Pydantic Settings.

All configuration is read from environment variables or a .env file.
No values are hardcoded — especially the model name.

Usage:
    from api.app.config import get_settings
    settings = get_settings()
    print(settings.ollama_model)  # e.g. "qwen2.5:3b"

The get_settings() function is cached with @lru_cache so the .env file
is only parsed once per process lifetime.
"""

from functools import lru_cache

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """
    NyxAI application settings.

    Values are loaded in priority order:
      1. Actual environment variables (highest priority)
      2. Values in .env file
      3. Default values defined here (lowest priority)

    Never hardcode secrets or model names — always use env vars.
    """

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",  # Ignore unknown env vars gracefully
    )

    # App
    app_name: str = Field(default="NyxAI", description="Application display name")
    app_version: str = Field(default="0.1.0", description="Application version string")
    log_level: str = Field(default="INFO", description="Logging level: DEBUG, INFO, WARNING, ERROR")

    # Server
    host: str = Field(default="127.0.0.1", description="API server bind host")
    port: int = Field(default=19420, description="API server bind port")

    # Ollama / LLM
    ollama_base_url: str = Field(
        default="http://localhost:11434",
        description="Ollama server base URL",
    )
    ollama_model: str = Field(
        default="qwen2.5:7b",
        description=(
            "Ollama model name. Never hardcoded — always read from environment. "
            "Upgraded for 6GB VRAM: qwen2.5:7b (or qwen2.5:3b as lightweight fallback)"
        ),
    )
    ollama_timeout: float = Field(
        default=120.0,
        description="Ollama HTTP request timeout in seconds",
    )

    ollama_num_ctx: int = Field(
        default=4096,
        description="Context window used for every LLM request (one value avoids model reloads).",
    )

    # Conversation
    max_conversation_tokens: int = Field(
        default=4096,
        description="Maximum tokens to send in conversation context window",
    )
    default_language: str = Field(
        default="en",
        description="Default response language (English-only).",
    )

    # STT (Speech-to-Text)
    whisper_model: str = Field(
        default="small",
        description="Whisper model size: tiny, base, small, medium, large-v3. Default: small.",
    )
    whisper_device: str = Field(
        default="cuda",
        description="Device for Whisper inference: 'cuda' or 'cpu'. cuda uses RTX 4050.",
    )
    whisper_compute_type: str = Field(
        default="float16",
        description="Whisper compute type: float16 (CUDA), int8 (CPU). float16 on GPU is fastest.",
    )
    whisper_language: str = Field(
        default="en",
        description="STT language code (default: 'en' for English-only).",
    )

    # TTS (Text-to-Speech)
    tts_engine: str = Field(
        default="edge_tts",
        description="TTS engine: 'edge_tts' (high-fidelity neural female voices), 'kokoro' (English), 'mithi', or 'pyttsx3' (fallback).",
    )
    tts_voice: str = Field(
        default="en-IN-NeerjaExpressiveNeural",
        description="TTS voice name: for Edge ('en-IN-NeerjaExpressiveNeural', 'hi-IN-SwaraNeural', 'mr-IN-AarohiNeural') or Kokoro ('af_heart').",
    )
    tts_speed: float = Field(
        default=1.0,
        description="TTS speech speed multiplier. 1.0 = normal, 1.2 = slightly faster.",
    )
    tts_use_edge_neural: bool = Field(
        default=True,
        description="Whether to use Microsoft Edge Neural voices (Swara, Aarohi, Neerja) for high-accuracy speech.",
    )
    tts_prefer_edge_for_english: bool = Field(
        default=True,
        description="Whether to use Edge Neural Neerja (expressive Indian female voice) for English conversation.",
    )
    tts_use_mithi: bool = Field(
        default=False,
        description="Whether to use Mithi for local Indian female voices (requires >1GB free VRAM).",
    )
    tts_prefer_mithi_for_english: bool = Field(
        default=False,
        description="Whether to use Mithi's Indian female voice for English as well as Hindi/Marathi.",
    )

    # Audio recording
    audio_sample_rate: int = Field(
        default=16000,
        description="Microphone sample rate in Hz. Whisper expects 16000 Hz.",
    )
    audio_channels: int = Field(
        default=1,
        description="Microphone channels. 1 = mono (required by Whisper).",
    )

    # Memory / persistence
    memory_db_path: str = Field(
        default="./data/nyx_memory.db",
        description="Path to the SQLite database file for conversation + memory storage.",
    )
    chroma_db_path: str = Field(
        default="./data/chroma",
        description="Directory path for ChromaDB persistent vector store.",
    )
    embedding_model: str = Field(
        default="nomic-embed-text",
        description=(
            "Ollama model to use for generating embeddings. "
            "Must be pulled with: ollama pull nomic-embed-text"
        ),
    )
    memory_retrieval_top_k: int = Field(
        default=5,
        description="Number of top semantic memory results to inject into LLM context.",
    )
    max_history_turns: int = Field(
        default=20,
        description="Maximum number of conversation turns to retain in short-term memory.",
    )
    long_term_memory_enabled: bool = Field(
        default=True,
        description="Whether to inject long-term user memories into the system prompt.",
    )
    episodic_memory_enabled: bool = Field(
        default=True,
        description="Whether to record tool executions and events as episodic memories.",
    )
    semantic_memory_enabled: bool = Field(
        default=False,
        description=(
            "Whether to use ChromaDB vector search for memory retrieval. "
            "Requires: ollama pull nomic-embed-text. Off by default until confirmed."
        ),
    )

    # Knowledge Base (PostgreSQL + pgvector RAG)
    postgres_dsn: str = Field(
        default="postgresql://docmind:docmind@127.0.0.1:5432/nyxai",
        description="PostgreSQL connection string for pgvector document & image RAG storage.",
    )

    # Validators
    @field_validator("log_level")
    @classmethod
    def validate_log_level(cls, v: str) -> str:
        allowed = {"DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"}
        upper = v.upper()
        if upper not in allowed:
            raise ValueError(f"log_level must be one of {allowed}, got '{v}'")
        return upper

    @field_validator("ollama_base_url")
    @classmethod
    def validate_ollama_url(cls, v: str) -> str:
        if not v.startswith(("http://", "https://")):
            raise ValueError(f"OLLAMA_BASE_URL must start with http:// or https://. Got: '{v}'")
        return v.rstrip("/")


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """
    Return the cached application settings instance.

    This function is safe to call from anywhere — it only loads and
    validates the configuration once per process.

    Returns:
        Settings instance populated from environment / .env file.
    """
    return Settings()
