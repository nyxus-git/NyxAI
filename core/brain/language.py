"""
core/brain/language.py

Lightweight language detection for NyxAI TTS routing.

Uses Unicode character block ranges to determine if text is primarily
in Devanagari (Hindi/Marathi), other Indic scripts, or Latin/English.
No external dependencies — pure Python, instant execution.

This is NOT a full language identifier (use langdetect/fasttext for that).
Its sole purpose is to route TTS to the correct engine:
  - Devanagari text → pyttsx3/eSpeak-NG (supports hi, mr)
  - Latin/other     → Kokoro (English TTS)

Usage:
    from core.brain.language import detect_response_language
    lang = detect_response_language("यह एक Python tutorial है।")
    # lang == "hi"
"""

from __future__ import annotations

# Unicode Block Ranges

# Indic script ranges with their primary language codes
_INDIC_RANGES: list[tuple[int, int, str]] = [
    (0x0900, 0x097F, "hi"),  # Devanagari (Hindi / Marathi)
    (0x0A80, 0x0AFF, "gu"),  # Gujarati
    (0x0A00, 0x0A7F, "pa"),  # Gurmukhi (Punjabi)
    (0x0B80, 0x0BFF, "ta"),  # Tamil
    (0x0C00, 0x0C7F, "te"),  # Telugu
    (0x0C80, 0x0CFF, "kn"),  # Kannada
    (0x0D00, 0x0D7F, "ml"),  # Malayalam
    (0x0980, 0x09FF, "bn"),  # Bengali
]

# Marathi-exclusive vocabulary markers (common words unique to Marathi, NOT shared with Hindi).
_MARATHI_MARKERS: frozenset[str] = frozenset([
    "आहे", "आहेत", "नाही", "नाहीत", "आपण", "तुम्ही", "सांगा", "मला", "तुला", "त्याला", "तिला",
    "येथे", "तिथे", "होते", "होईल", "असेल", "म्हणजे", "कसे", "केव्हा", "कुठे", "कशी", "कसा",
    "मी", "आम्ही", "करूया", "बघूया", "बघ", "बघा", "सांगतो", "सांगते", "खूप", "खूपच", "छान",
    "बरं", "द्या", "घ्या", "नका", "चाललंय", "झाले", "झाला", "झाली", "करतो", "करते", "आहोत",
    "करायचे", "केले", "केली", "शकता", "शकते"
])

# Hindi-exclusive vocabulary markers (common words unique to Hindi, NOT shared with Marathi).
_HINDI_MARKERS: frozenset[str] = frozenset([
    "है", "हैं", "हूँ", "था", "थी", "थे", "होगा", "होगी", "होंगे",
    "रहा", "रही", "रहे", "क्या", "क्यों", "कहाँ", "कब", "कैसे", "कैसा", "कैसी",
    "मेरा", "मेरी", "मेरे", "आपका", "आपकी", "आपके", "हमारा", "हमारी", "हमारे",
    "नहीं", "बहुत", "अच्छा", "अच्छी", "नमस्ते", "बताओ", "करिए", "सकती", "सकता"
])


def detect_response_language(text: str) -> str:
    """
    Detect the primary language of text for TTS engine routing.

    Examines the Unicode character distribution of the text to determine
    whether it's primarily Devanagari (Hindi/Marathi) or Latin/other.

    For Devanagari text, attempts to distinguish Hindi from Marathi by
    checking for Marathi-specific vocabulary markers.

    Args:
        text: The text to analyze. Typically the LLM's response.

    Returns:
        Language code string:
          - "hi" for Hindi (Devanagari, no strong Marathi markers)
          - "mr" for Marathi (Devanagari with Marathi vocabulary)
          - "en" for English / Latin script (default)
          - Other codes for detected Indic scripts (gu, pa, ta, te, kn, ml, bn)

    Examples:
        >>> detect_response_language("List comprehension एक तरीका है।")
        'hi'
        >>> detect_response_language("हे खूप simple आहे!")
        'mr'
        >>> detect_response_language("Hello! How are you?")
        'en'
        >>> detect_response_language("Yaar, chal karte hain yeh!")
        'en'
    """
    if not text or not text.strip():
        return "en"

    # Count alphabetic characters by script block
    total_alpha = 0
    script_counts: dict[str, int] = {}

    for char in text:
        if not char.isalpha():
            continue
        total_alpha += 1
        cp = ord(char)
        for start, end, lang_code in _INDIC_RANGES:
            if start <= cp <= end:
                script_counts[lang_code] = script_counts.get(lang_code, 0) + 1
                break

    if total_alpha == 0:
        return "en"

    # Find the dominant script
    if not script_counts:
        return "en"

    dominant_lang, dominant_count = max(script_counts.items(), key=lambda x: x[1])
    dominant_ratio = dominant_count / total_alpha

    # Need at least 20% Indic characters to call it an Indic language.
    # Hinglish with a few Devanagari words stays "en" (routed to Kokoro).
    if dominant_ratio < 0.20:
        return "en"

    # For Devanagari: distinguish Hindi vs Marathi using relative marker frequency
    if dominant_lang == "hi":
        import re
        clean_words = set(re.findall(r"[\u0900-\u097F]+", text))
        mar_score = len(clean_words & _MARATHI_MARKERS)
        hin_score = len(clean_words & _HINDI_MARKERS)
        if mar_score > hin_score:
            return "mr"
        return "hi"

    return dominant_lang


def is_devanagari(text: str) -> bool:
    """
    Return True if the text contains a significant amount of Devanagari script.

    Args:
        text: Text to check.

    Returns:
        True if the dominant detected language is Hindi or Marathi.
    """
    lang = detect_response_language(text)
    return lang in ("hi", "mr")


_HINGLISH_MARKERS: frozenset[str] = frozenset([
    "hai", "hain", "hoon", "hun", "kya", "kaise", "kaisi", "karo", "kar", "karti", "karta",
    "batao", "bata", "kitna", "kitni", "aaj", "kal", "yaar", "jaan", "mera", "meri", "mere",
    "tum", "tumhara", "tumhari", "aap", "mujhe", "nahi", "haan", "accha", "achha", "theek",
    "kholo", "chalao", "sunao", "lagao", "thak", "khana", "chai", "baat", "bahut",
    "aahe", "kaay", "kasa", "kashi", "mala", "tula", "ughad", "ugad", "sang", "zala",
])


def detect_conversation_language(text: str) -> str:
    """
    Detect conversation language for LLM prompt conditioning.

    Same as detect_response_language() for Devanagari/Indic scripts, but also
    distinguishes Romanized Hinglish/Marathish ('hinglish') from pure English ('en')
    so the LLM is not forced into English-only mode when the user writes Hinglish.
    """
    base = detect_response_language(text)
    if base != "en":
        return base

    import re
    words = set(re.findall(r"[a-zA-Z]+", text.lower()))
    if len(words & _HINGLISH_MARKERS) >= 1 and any(w in words for w in ("hai", "hain", "hoon", "hun", "kya", "karo", "batao", "kitna", "kitni", "yaar", "jaan", "aahe", "ughad", "ugad", "kholo", "mujhe", "mera", "meri", "tum", "kaisi", "kaise", "nahi", "haan")):
        return "hinglish"
    return "en"


def normalize_response_text(content: str, language: str | None = None) -> str:
    """
    Clean and normalize minor LLM generation artifacts for spoken Indic and English text:
    - Normalizes isolated single-letter 'म ' typo at sentence boundaries to 'मैं ' (Hindi) or 'मी ' (Marathi).
    - Corrects corrupted feminine endings in Marathi (e.g. 'शकती' -> 'शकते').
    - Cleans duplicate whitespace while preserving punctuation.
    """
    if not content:
        return ""
    import re
    lang = language or detect_response_language(content)
    text = content

    if lang == "hi":
        text = re.sub(r"(^|[.!?।]\s*)म\s+", r"\1मैं ", text)
    elif lang == "mr":
        text = re.sub(r"(^|[.!?।]\s*)म\s+", r"\1मी ", text)
        text = re.sub(r"शकती(?=\s|[.!?।]|$)", "शकते", text)
        text = re.sub(r"मदद(?=\s|[.!?।]|$)", "मदत", text)

    return text.strip()
