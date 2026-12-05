"""
core/brain/language.py

English-only language helpers for NyxAI.
"""

from __future__ import annotations

import re


def detect_response_language(text: str) -> str:
    """Return 'en' (NyxAI is currently configured for English-only mode)."""
    return "en"


def detect_conversation_language(text: str) -> str:
    """Return 'en' (NyxAI is currently configured for English-only mode)."""
    return "en"


def normalize_response_text(text: str, language: str | None = None) -> str:
    """Clean whitespace and formatting in English assistant replies."""
    if not text:
        return ""
    cleaned = re.sub(r"[ \t]+", " ", text)
    cleaned = re.sub(r"\n{3,}", "\n\n", cleaned)
    return cleaned.strip()
