"""
tests/test_voice.py

Unit tests for the voice pipeline.

Design notes:
  - These tests do NOT load Whisper or Kokoro models (too slow/heavy for unit tests).
  - They test schemas, data models, routing logic, and integration of components
    that can be verified without GPU/model inference.
  - WhisperTranscriber and TTS model loading is tested via lazy-init unit tests.
  - Audio format conversion utilities are tested with real numpy arrays.
"""

import base64
import io
import json
import wave

import numpy as np
import pytest

from voice.stt.transcriber import (
    TranscriptionResult,
    TranscriptionSegment,
    WhisperTranscriber,
    filter_hallucinated_transcript,
)
from voice.tts.speaker import (
    NyxTTSSpeaker,
    _float32_to_wav_bytes,
    _PYTTSX3_LANGUAGES,
)


# TranscriptionResult Tests


class TestTranscriptionResult:
    """Tests for the TranscriptionResult data model."""

    def test_empty_text_is_empty(self):
        result = TranscriptionResult(text="", language="en")
        assert result.is_empty is True

    def test_whitespace_only_is_empty(self):
        result = TranscriptionResult(text="   \n  ", language="en")
        assert result.is_empty is True

    def test_non_empty_text_is_not_empty(self):
        result = TranscriptionResult(text="Hello NyxAI", language="en")
        assert result.is_empty is False

    def test_hindi_text_not_empty(self):
        result = TranscriptionResult(text="नमस्ते", language="hi")
        assert result.is_empty is False

    def test_default_language_probability(self):
        result = TranscriptionResult(text="test", language="en")
        assert result.language_probability == 1.0

    def test_segments_default_empty(self):
        result = TranscriptionResult(text="hello", language="en")
        assert result.segments == []

    def test_with_segments(self):
        seg = TranscriptionSegment(start=0.0, end=1.5, text="Hello")
        result = TranscriptionResult(
            text="Hello",
            language="en",
            segments=[seg],
        )
        assert len(result.segments) == 1
        assert result.segments[0].text == "Hello"
        assert result.segments[0].start == 0.0
        assert result.segments[0].end == 1.5


# WhisperTranscriber Initialization Tests


class TestWhisperTranscriberInit:
    """Tests that WhisperTranscriber initializes correctly without loading the model."""

    def test_default_initialization(self):
        """Whisper transcriber initializes with defaults without loading model."""
        t = WhisperTranscriber()
        assert t._model is None  # Lazy — not loaded yet
        assert t._model_name == "small"
        assert t._device == "cuda"
        assert t._compute_type == "float16"

    def test_cpu_initialization(self):
        t = WhisperTranscriber(model="tiny", device="cpu", compute_type="int8")
        assert t._model_name == "tiny"
        assert t._device == "cpu"
        assert t._compute_type == "int8"

    def test_auto_language_maps_to_none(self):
        """'auto' language should set _language to None (Whisper auto-detect)."""
        t = WhisperTranscriber(language="auto")
        assert t._language is None

    def test_explicit_language_preserved(self):
        """Explicit language codes should be preserved."""
        t = WhisperTranscriber(language="hi")
        assert t._language == "hi"

    def test_get_model_name(self):
        t = WhisperTranscriber(model="small")
        assert t.get_model_name() == "faster-whisper/small"

    def test_get_model_name_medium(self):
        t = WhisperTranscriber(model="medium")
        assert t.get_model_name() == "faster-whisper/medium"


# Audio Format Tests


class TestAudioConversion:
    """Tests for audio format conversion utilities."""

    def test_float32_to_wav_bytes_returns_bytes(self):
        """Conversion produces non-empty WAV bytes."""
        samples = np.zeros(16000, dtype=np.float32)  # 1 second of silence
        result = _float32_to_wav_bytes(samples, sample_rate=24000)
        assert isinstance(result, bytes)
        assert len(result) > 0

    def test_wav_bytes_has_riff_header(self):
        """Output WAV bytes should start with RIFF header."""
        samples = np.random.uniform(-0.5, 0.5, 8000).astype(np.float32)
        wav = _float32_to_wav_bytes(samples, sample_rate=16000)
        assert wav[:4] == b"RIFF"

    def test_wav_bytes_parseable(self):
        """Output WAV bytes should be readable by the wave module."""
        samples = np.random.uniform(-0.5, 0.5, 8000).astype(np.float32)
        wav = _float32_to_wav_bytes(samples, sample_rate=16000)

        with wave.open(io.BytesIO(wav), "rb") as wf:
            assert wf.getnchannels() == 1
            assert wf.getsampwidth() == 2  # 16-bit
            assert wf.getframerate() == 16000

    def test_clipping_does_not_corrupt(self):
        """Values outside [-1, 1] should be clipped, not cause errors."""
        samples = np.array([2.0, -3.0, 0.5, 1.5], dtype=np.float32)
        wav = _float32_to_wav_bytes(samples, sample_rate=16000)
        assert len(wav) > 0  # Should not raise or return empty

    def test_transcriber_wav_detection(self):
        """WhisperTranscriber should detect WAV header and parse correctly."""
        t = WhisperTranscriber()

        # Create a minimal WAV file
        samples = np.zeros(16000, dtype=np.float32)
        wav_bytes = _float32_to_wav_bytes(samples, sample_rate=16000)

        # Should parse without error (model not loaded — just tests byte parsing logic)
        audio_array, sr = t._audio_bytes_to_numpy(wav_bytes, sample_rate=16000)
        assert sr == 16000
        assert isinstance(audio_array, np.ndarray)
        assert audio_array.dtype == np.float32

    def test_transcriber_raw_pcm_parsing(self):
        """WhisperTranscriber should handle raw int16 PCM bytes."""
        t = WhisperTranscriber()

        # Raw int16 PCM (no WAV header)
        raw_pcm = np.zeros(16000, dtype=np.int16).tobytes()
        audio_array, sr = t._audio_bytes_to_numpy(raw_pcm, sample_rate=16000)
        assert sr == 16000
        assert isinstance(audio_array, np.ndarray)
        assert audio_array.dtype == np.float32


class TestHallucinationAndSilenceGuard:
    """Tests that silence and Whisper outro hallucinations are rejected."""

    def test_filters_youtube_outro_hallucinations(self):
        assert filter_hallucinated_transcript("Thanks for watching!", raw_rms=0.01) == ""
        assert (
            filter_hallucinated_transcript(
                "You can find the link in the description.", raw_rms=0.015
            )
            == ""
        )
        assert filter_hallucinated_transcript("Thank you for watching!", raw_rms=0.02) == ""
        assert filter_hallucinated_transcript("Thank you.", raw_rms=0.005) == ""

    def test_preserves_real_speech(self):
        assert (
            filter_hallucinated_transcript("Hey Nyx check my battery", raw_rms=0.02)
            == "Hey Nyx check my battery"
        )

    def test_transcribe_skips_near_silence_without_running_whisper(self):
        class FailIfCalledModel:
            def transcribe(self, *args, **kwargs):
                raise AssertionError("Whisper model should not run on silent audio")

        t = WhisperTranscriber()
        t._model = FailIfCalledModel()
        silent_wav = _float32_to_wav_bytes(np.zeros(16000, dtype=np.float32), sample_rate=16000)
        res = t.transcribe(silent_wav)
        assert res.is_empty
        assert res.text == ""

    def test_short_clear_speech_resamples_pads_and_avoids_prompt_bias(self):
        captured: dict[str, object] = {}

        class FakeSeg:
            start = 0.25
            end = 0.65
            text = " Hi."
            no_speech_prob = 0.55
            avg_logprob = -1.05
            compression_ratio = 1.0

        class FakeInfo:
            language = "en"
            language_probability = 0.98

        class FakeModel:
            def transcribe(self, audio, **kwargs):
                captured["audio_len"] = len(audio)
                captured["kwargs"] = kwargs
                return [FakeSeg()], FakeInfo()

        t = WhisperTranscriber(language="en")
        t._model = FakeModel()
        # 0.5s of 48kHz audio (~24000 samples) -> resampled to 8000 samples + 4000 pad on each side = 16000
        tone_48k = 0.15 * np.sin(2 * np.pi * 220 * np.arange(24000) / 48000).astype(np.float32)
        wav_48k = _float32_to_wav_bytes(tone_48k, sample_rate=48000)

        res = t.transcribe(wav_48k)
        assert res.text == "Hi."
        assert captured["audio_len"] == 16000
        kwargs = captured["kwargs"]
        assert isinstance(kwargs, dict)
        assert "initial_prompt" not in kwargs
        assert kwargs["beam_size"] == 5
        assert kwargs["vad_filter"] is False


# TTS Language Routing Tests


class TestNyxTTSSpeakerRouting:
    """Tests for NyxTTSSpeaker language routing logic."""

    def test_hindi_routes_to_pyttsx3(self):
        """Hindi should route to the pyttsx3 provider."""
        speaker = NyxTTSSpeaker.__new__(NyxTTSSpeaker)  # Create without __init__
        speaker._kokoro = object()   # Mock
        speaker._pyttsx3 = object()  # Mock

        provider = NyxTTSSpeaker._get_provider(speaker, "hi")
        assert provider is speaker._pyttsx3

    def test_marathi_routes_to_pyttsx3(self):
        """Marathi should route to the pyttsx3 provider."""
        speaker = NyxTTSSpeaker.__new__(NyxTTSSpeaker)
        speaker._kokoro = object()
        speaker._pyttsx3 = object()

        provider = NyxTTSSpeaker._get_provider(speaker, "mr")
        assert provider is speaker._pyttsx3

    def test_english_routes_to_kokoro(self):
        """English should route to the Kokoro provider."""
        speaker = NyxTTSSpeaker.__new__(NyxTTSSpeaker)
        speaker._kokoro = object()
        speaker._pyttsx3 = object()

        provider = NyxTTSSpeaker._get_provider(speaker, "en")
        assert provider is speaker._kokoro

    def test_unknown_language_routes_to_kokoro(self):
        """Unknown language codes should fall back to Kokoro."""
        speaker = NyxTTSSpeaker.__new__(NyxTTSSpeaker)
        speaker._kokoro = object()
        speaker._pyttsx3 = object()

        provider = NyxTTSSpeaker._get_provider(speaker, "fr")
        assert provider is speaker._kokoro

    def test_pyttsx3_language_set_contents(self):
        """Verify PYTTSX3_LANGUAGES contains expected Indian languages."""
        assert "hi" in _PYTTSX3_LANGUAGES
        assert "mr" in _PYTTSX3_LANGUAGES
        assert "en" not in _PYTTSX3_LANGUAGES
        assert "fr" not in _PYTTSX3_LANGUAGES

    def test_nyx_speaker_engine_name(self):
        """NyxTTSSpeaker should identify as the router."""
        speaker = NyxTTSSpeaker.__new__(NyxTTSSpeaker)
        assert NyxTTSSpeaker.get_engine_name(speaker) == "nyx-tts-router"


# Voice WebSocket Schema Tests


class TestVoiceSchemas:
    """Tests for WebSocket message schema serialization."""

    def test_voice_transcript_serializes(self):
        from api.app.schemas.voice import VoiceTranscriptMessage
        msg = VoiceTranscriptMessage(text="Hello", language="en", language_probability=0.99)
        data = msg.model_dump()
        assert data["type"] == "transcript"
        assert data["text"] == "Hello"
        assert data["language"] == "en"

    def test_voice_thinking_serializes(self):
        from api.app.schemas.voice import VoiceThinkingMessage
        msg = VoiceThinkingMessage()
        data = msg.model_dump()
        assert data["type"] == "thinking"

    def test_voice_idle_serializes(self):
        from api.app.schemas.voice import VoiceIdleMessage
        msg = VoiceIdleMessage()
        assert msg.model_dump()["type"] == "idle"

    def test_voice_response_with_audio(self):
        from api.app.schemas.voice import VoiceResponseMessage
        # Create fake base64 audio
        fake_wav = _float32_to_wav_bytes(np.zeros(100, dtype=np.float32), 16000)
        audio_b64 = base64.b64encode(fake_wav).decode()

        msg = VoiceResponseMessage(
            text="Your battery is at 78%!",
            audio=audio_b64,
            tool_used="get_battery_status",
        )
        data = msg.model_dump()
        assert data["type"] == "response"
        assert data["text"] == "Your battery is at 78%!"
        assert data["tool_used"] == "get_battery_status"
        assert len(data["audio"]) > 0

    def test_voice_error_serializes(self):
        from api.app.schemas.voice import VoiceErrorMessage
        msg = VoiceErrorMessage(message="STT failed", code="stt_error")
        data = msg.model_dump()
        assert data["type"] == "error"
        assert data["code"] == "stt_error"

    def test_audio_message_default_mode(self):
        from api.app.schemas.voice import VoiceAudioMessage
        msg = VoiceAudioMessage(data="base64data==")
        assert msg.mode == "companion"  # Default mode


# PushToTalkListener Tests


class TestPushToTalkListener:
    """Tests for PushToTalkListener (non-interactive parts only)."""

    def test_initialization(self):
        from voice.wakeword.listener import PushToTalkListener
        listener = PushToTalkListener(sample_rate=16000, channels=1)
        assert listener._sample_rate == 16000
        assert listener._channels == 1

    def test_to_wav_bytes(self):
        """_to_wav_bytes should produce valid WAV bytes."""
        from voice.wakeword.listener import PushToTalkListener
        listener = PushToTalkListener()

        # Create fake int16 audio (1 second of silence)
        audio_data = np.zeros((16000, 1), dtype=np.int16)
        wav_bytes = listener._to_wav_bytes(audio_data)

        assert wav_bytes[:4] == b"RIFF"

        with wave.open(io.BytesIO(wav_bytes), "rb") as wf:
            assert wf.getnchannels() == 1
            assert wf.getframerate() == 16000
            assert wf.getsampwidth() == 2

    def test_to_wav_bytes_with_real_audio(self):
        """Verify WAV output preserves audio length."""
        from voice.wakeword.listener import PushToTalkListener
        listener = PushToTalkListener(sample_rate=16000)

        # 0.5 seconds of audio
        audio_data = np.random.randint(-1000, 1000, (8000, 1), dtype=np.int16)
        wav_bytes = listener._to_wav_bytes(audio_data)

        with wave.open(io.BytesIO(wav_bytes), "rb") as wf:
            frame_count = wf.getnframes()
            # 0.5 seconds * 16000 Hz = 8000 frames
            assert abs(frame_count - 8000) < 100  # Allow small tolerance


class TestEdgeTTSSpeaker:
    """Tests for EdgeTTSSpeaker neural female TTS."""

    def test_empty_text_returns_empty_bytes(self) -> None:
        from voice.tts.speaker import EdgeTTSSpeaker
        speaker = EdgeTTSSpeaker()
        assert speaker.synthesize("   ") == b""

    def test_voice_mapping_contains_expected_female_voices(self) -> None:
        from voice.tts.speaker import EdgeTTSSpeaker
        assert "hi-IN-SwaraNeural" in EdgeTTSSpeaker.VOICE_MAP.values()
        assert "mr-IN-AarohiNeural" in EdgeTTSSpeaker.VOICE_MAP.values()

    def test_edge_tts_routing_in_nyx_speaker(self) -> None:
        from voice.tts.speaker import EdgeTTSSpeaker, NyxTTSSpeaker
        speaker = NyxTTSSpeaker(use_edge_neural=True, use_mithi=False)
        provider_hi = speaker._get_provider("hi")
        assert isinstance(provider_hi, EdgeTTSSpeaker)

        # By default, English routes to EdgeTTSSpeaker (Neerja Indian female voice)
        provider_en = speaker._get_provider("en")
        assert isinstance(provider_en, EdgeTTSSpeaker)

        # When a Kokoro voice is explicitly requested, it routes to Kokoro
        provider_af = speaker._get_provider("en", voice="af_heart")
        assert provider_af is speaker._kokoro


class TestMithiSpeaker:
    """Tests for MithiSpeaker authentic Indian female TTS (Oomni/mithi-v2-flash)."""

    def test_empty_text_returns_empty_bytes(self) -> None:
        from voice.tts.speaker import MithiSpeaker
        speaker = MithiSpeaker()
        assert speaker.synthesize("   ") == b""

    def test_female_voices_present(self) -> None:
        from voice.tts.speaker import MithiSpeaker
        assert "charvi" in MithiSpeaker.FEMALE_VOICES
        assert "ahana" in MithiSpeaker.FEMALE_VOICES
        assert "vaidehi" in MithiSpeaker.FEMALE_VOICES
        assert "malini" in MithiSpeaker.FEMALE_VOICES
        assert "jahnavi" in MithiSpeaker.FEMALE_VOICES

    def test_clean_tts_text_strips_markdown_and_emojis(self) -> None:
        from voice.tts.speaker import clean_tts_text
        raw = "**नमस्ते!** `system` *ready* [link](http://example.com) 🚀"
        cleaned = clean_tts_text(raw)
        assert cleaned == "नमस्ते! system ready link"

    def test_mithi_routing_in_nyx_speaker(self) -> None:
        from voice.tts.speaker import MithiSpeaker, NyxTTSSpeaker
        speaker = NyxTTSSpeaker(use_mithi=True, prefer_mithi_for_english=False, use_edge_neural=False)
        provider_hi = speaker._get_provider("hi")
        assert isinstance(provider_hi, MithiSpeaker)

        provider_mr = speaker._get_provider("mr")
        assert isinstance(provider_mr, MithiSpeaker)

        provider_en = speaker._get_provider("en")
        assert provider_en is speaker._kokoro

    def test_mithi_english_routing_when_preferred(self) -> None:
        from voice.tts.speaker import MithiSpeaker, NyxTTSSpeaker
        speaker = NyxTTSSpeaker(use_mithi=True, prefer_mithi_for_english=True)
        provider_en = speaker._get_provider("en")
        assert isinstance(provider_en, MithiSpeaker)

    def test_mithi_frontend_phonemizes_full_indic_sentence(self) -> None:
        """Verify Mithi frontend does not truncate Hindi or Marathi to a single character."""
        import importlib.util
        from pathlib import Path
        model_dir = Path(__file__).resolve().parent.parent / "models" / "tts" / "mithi-v2-flash"
        run_py = model_dir / "run.py"
        if not run_py.exists():
            return

        spec = importlib.util.spec_from_file_location("mithi_run_test", str(run_py))
        if spec is None or spec.loader is None:
            return
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)

        from mithi_tts import frontend as fe
        _, ps_mr = fe.phonemes("हे आणि तुम्हाला काय मदत करू शकती?", "mr")
        # Ensure we have full phonemes (>20 chars), not a truncated 2-character stub
        assert len(ps_mr) >= 20

        _, ps_hi = fe.phonemes("नमस्ते! आप कैसे हैं?", "hi")
        assert len(ps_hi) >= 10


