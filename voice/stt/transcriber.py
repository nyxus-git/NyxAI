"""
voice/stt/transcriber.py

Speech-to-Text system for NyxAI using faster-whisper.

Architecture:
  - STTProvider: Abstract base class (same pattern as LLMProvider).
  - WhisperTranscriber: Concrete implementation using faster-whisper.
    - Loads on first call (lazy init) — startup is instant.
    - Runs on CUDA (RTX 4050) with float16 for maximum speed.
    - Falls back to CPU with int8 if CUDA is unavailable.
    - Supports English, Hindi, Marathi + auto-detection.

Usage:
    transcriber = WhisperTranscriber(model="small", device="cuda")
    result = transcriber.transcribe(audio_bytes)
    print(result.text)       # "आत्ता किती वाजले?"
    print(result.language)   # "mr"
"""

from __future__ import annotations

import io
import wave
from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import TYPE_CHECKING, Any

import numpy as np

from core.logging import get_logger

if TYPE_CHECKING:
    pass

logger = get_logger(__name__)


# Data Models


@dataclass
class TranscriptionSegment:
    """
    A single time-stamped segment of transcribed speech.

    Attributes:
        start: Segment start time in seconds.
        end: Segment end time in seconds.
        text: Transcribed text for this segment.
    """

    start: float
    end: float
    text: str


@dataclass
class TranscriptionResult:
    """
    Complete result from a transcription call.

    Attributes:
        text: Full transcribed text (all segments joined).
        language: Detected or forced language code ('en', 'hi', 'mr', etc.).
        language_probability: Confidence score for language detection (0.0–1.0).
        segments: List of time-stamped segments.
        duration_seconds: Total audio duration processed.
    """

    text: str
    language: str
    language_probability: float = 1.0
    segments: list[TranscriptionSegment] = field(default_factory=list)
    duration_seconds: float = 0.0

    @property
    def is_empty(self) -> bool:
        """Return True if no speech was detected."""
        return not self.text.strip()


# Abstract Provider


class STTProvider(ABC):
    """
    Abstract base class for NyxAI speech-to-text providers.

    All STT implementations must implement this interface so they are
    interchangeable. Currently implemented: WhisperTranscriber.
    Future options: whisper.cpp, Vosk, cloud ASR.
    """

    @abstractmethod
    def transcribe(self, audio_bytes: bytes, sample_rate: int = 16000) -> TranscriptionResult:
        """
        Transcribe audio bytes to text.

        Args:
            audio_bytes: Raw PCM audio as bytes (16-bit, mono, 16kHz recommended).
                         Also accepts WAV file bytes (with header).
            sample_rate: Sample rate of the audio. Default 16000 Hz (Whisper native).

        Returns:
            TranscriptionResult with text, language, and segments.
        """
        ...

    @abstractmethod
    def transcribe_file(self, file_path: str) -> TranscriptionResult:
        """
        Transcribe an audio file (WAV, MP3, etc.) to text.

        Args:
            file_path: Path to the audio file.

        Returns:
            TranscriptionResult with text, language, and segments.
        """
        ...

    @abstractmethod
    def get_model_name(self) -> str:
        """Return the model identifier being used."""
        ...


# Whisper Implementation


DEFAULT_ENGLISH_PROMPT = (
    "Hey Nyx, open Firefox, check battery, CPU usage, RAM, search the web, play music."
)

_HALLUCINATION_PHRASES = (
    "thank you for watching",
    "thanks for watching",
    "you can find the link in the description",
    "link in the description",
    "in the description",
    "check out the link",
    "see you in the next video",
    "see you next time",
    "until next time",
    "please subscribe",
    "like and subscribe",
    "subscribe to my channel",
    "subscribe to the channel",
    "don't forget to subscribe",
    "hit the notification bell",
    "i'm going to show you",
    "let's see what happens",
    "subtitles by",
    "amara.org",
    "transcribed by",
    "captioned by",
    "translated by",
    "thanks for listening",
    "thank you for listening",
    "alone.",
)

_EXACT_SILENCE_HALLUCINATIONS = {
    "you",
    "you.",
    "thank you",
    "thank you.",
    "thanks",
    "thanks.",
    "bye",
    "bye.",
    "bye-bye.",
    "okay.",
    "music",
    "[music]",
    "(music)",
    "applause",
    "[applause]",
    "...",
}


def filter_hallucinated_transcript(text: str, raw_rms: float) -> str:
    """Filter out known Whisper silence/outro hallucinations."""
    cleaned = text.strip()
    if not cleaned:
        return ""
    lower = cleaned.lower()
    if any(phrase in lower for phrase in _HALLUCINATION_PHRASES) and raw_rms < 0.05:
        return ""
    if lower in _EXACT_SILENCE_HALLUCINATIONS and raw_rms < 0.012:
        return ""
    return cleaned


class WhisperTranscriber(STTProvider):
    """
    Speech-to-text using faster-whisper (CTranslate2 backend).

    faster-whisper is 2–4x faster than OpenAI Whisper with the same accuracy.
    Supports CUDA for GPU acceleration (RTX 4050 = excellent performance).

    Args:
        model: Whisper model size. Options: tiny, base, small, medium, large-v3.
               'small' is the recommended default: fast + accurate multilingual.
        device: 'cuda' for GPU (default), 'cpu' for CPU-only.
        compute_type: 'float16' for CUDA (fast), 'int8' for CPU (memory-efficient).
        language: Language hint. 'auto' for detection, or 'en', 'hi', 'mr'.
    """

    def __init__(
        self,
        model: str = "small",
        device: str = "cuda",
        compute_type: str = "float16",
        language: str = "en",
        initial_prompt: str | None = None,
    ) -> None:
        self._model_name = model
        self._device = device
        self._compute_type = compute_type
        self._language = None if language in ("auto", "", None) else language
        self._initial_prompt = initial_prompt
        self._model: Any = None  # Lazy-loaded on first call

        logger.info(
            "whisper_transcriber_configured",
            model=model,
            device=device,
            compute_type=compute_type,
            language=language,
        )

    def _load_model(self) -> None:
        """
        Load the faster-whisper model (lazy initialization).

        Called automatically on first transcribe() call.
        Handles CUDA → CPU fallback if GPU is unavailable.
        """
        if self._model is not None:
            return

        logger.info(
            "whisper_model_loading",
            model=self._model_name,
            device=self._device,
            compute_type=self._compute_type,
            message="First call — downloading model if not cached (~460MB for small)...",
        )

        try:
            from faster_whisper import WhisperModel

            # Attempt to preload cublas if present in common locations (e.g. nvidia pip package or ollama)
            import os
            import ctypes
            for lib_dir in [
                "/usr/local/lib/ollama/cuda_v12",
                os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(__file__))), ".venv/lib/python3.14/site-packages/nvidia/cublas/lib"),
                os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(__file__))), ".venv/lib/python3.11/site-packages/nvidia/cublas/lib"),
            ]:
                if os.path.exists(lib_dir):
                    cublas_path = os.path.join(lib_dir, "libcublas.so.12")
                    if os.path.exists(cublas_path):
                        try:
                            ctypes.CDLL(cublas_path, mode=ctypes.RTLD_GLOBAL)
                            logger.debug("whisper_cublas_preloaded", path=cublas_path)
                        except Exception:
                            pass

            self._model = WhisperModel(
                self._model_name,
                device=self._device,
                compute_type=self._compute_type,
            )
            logger.info(
                "whisper_model_loaded",
                model=self._model_name,
                device=self._device,
            )

        except Exception as e:
            if "cuda" in str(e).lower() or "gpu" in str(e).lower() or "cublas" in str(e).lower():
                logger.warning(
                    "whisper_cuda_fallback",
                    error=str(e)[:100],
                    message="CUDA failed to initialize — falling back to CPU with int8",
                )
                from faster_whisper import WhisperModel

                self._device = "cpu"
                self._compute_type = "int8"
                self._model = WhisperModel(
                    self._model_name,
                    device="cpu",
                    compute_type="int8",
                )
                logger.info("whisper_model_loaded_cpu_fallback", model=self._model_name)
            else:
                raise

    def _audio_bytes_to_numpy(
        self, audio_bytes: bytes, sample_rate: int
    ) -> tuple[np.ndarray, int]:
        """
        Convert audio bytes to a float32 numpy array for Whisper.

        Handles:
          1. WAV file bytes (RIFF header)
          2. WebM, OGG, Opus, MP3 browser audio (via ffmpeg conversion)
          3. Raw PCM int16 bytes fallback

        Returns:
            Tuple of (float32 numpy array, sample_rate).
        """
        # 1. Try WAV header
        if audio_bytes[:4] == b"RIFF":
            try:
                with wave.open(io.BytesIO(audio_bytes), "rb") as wf:
                    actual_sr = wf.getframerate()
                    raw_bytes = wf.readframes(wf.getnframes())
                    audio_int16 = np.frombuffer(raw_bytes, dtype=np.int16)
                    audio_float32 = audio_int16.astype(np.float32) / 32768.0
                    return audio_float32, actual_sr
            except Exception as e:
                logger.warning("whisper_wav_parse_error", error=str(e))

        # 2. Try ffmpeg conversion for WebM, OGG, Opus, MP3 from browser MediaRecorder
        import tempfile
        import subprocess

        with tempfile.NamedTemporaryFile(suffix=".media", delete=False) as tmp:
            tmp.write(audio_bytes)
            tmp_path = tmp.name

        try:
            cmd = [
                "ffmpeg",
                "-loglevel", "quiet",
                "-y",
                "-i", tmp_path,
                "-f", "f32le",
                "-ac", "1",
                "-ar", "16000",
                "-"
            ]
            res = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
            if res.returncode == 0 and len(res.stdout) > 0:
                audio_float32 = np.frombuffer(res.stdout, dtype=np.float32)
                return audio_float32, 16000
        except Exception as e:
            logger.warning("whisper_ffmpeg_convert_error", error=str(e))
        finally:
            try:
                import os
                os.unlink(tmp_path)
            except OSError:
                pass

        # 3. Fallback to raw int16 PCM
        audio_int16 = np.frombuffer(audio_bytes, dtype=np.int16)
        audio_float32 = audio_int16.astype(np.float32) / 32768.0
        return audio_float32, sample_rate

    def transcribe(self, audio_bytes: bytes, sample_rate: int = 16000) -> TranscriptionResult:
        """
        Transcribe audio bytes to text using faster-whisper.

        Args:
            audio_bytes: Raw PCM int16 or WAV bytes. Mono, 16kHz recommended.
            sample_rate: Sample rate (used for raw PCM; ignored for WAV files).

        Returns:
            TranscriptionResult with transcribed text, detected language, and segments.
        """
        self._load_model()

        if self._model is None:
            raise RuntimeError("Whisper model failed to load")

        audio_float32, actual_rate = self._audio_bytes_to_numpy(audio_bytes, sample_rate)
        if actual_rate > 0 and actual_rate != 16000 and len(audio_float32) > 1:
            target_len = max(1, round(len(audio_float32) * 16000 / actual_rate))
            src_idx = np.linspace(0.0, len(audio_float32) - 1, target_len, dtype=np.float32)
            audio_float32 = np.interp(
                src_idx,
                np.arange(len(audio_float32), dtype=np.float32),
                audio_float32,
            ).astype(np.float32)
            actual_rate = 16000

        duration = len(audio_float32) / max(actual_rate, 1)

        # Measure raw signal BEFORE any gain normalization or padding so background noise
        # does not get amplified into Whisper silence hallucinations.
        raw_rms = (
            float(np.sqrt(np.mean(np.square(audio_float32))))
            if len(audio_float32) > 0
            else 0.0
        )
        raw_peak = float(np.max(np.abs(audio_float32))) if len(audio_float32) > 0 else 0.0

        if len(audio_float32) == 0 or duration < 0.2 or (raw_rms < 0.002 and raw_peak < 0.015):
            logger.info(
                "whisper_skipped_silence",
                duration_s=round(duration, 2),
                raw_rms=round(raw_rms, 5),
                raw_peak=round(raw_peak, 5),
            )
            return TranscriptionResult(
                text="",
                language=self._language or "en",
                language_probability=1.0,
                segments=[],
                duration_seconds=duration,
            )

        # Gently normalize genuinely quiet speech without over-amplifying room hum
        if 0.004 < raw_peak < 0.25:
            gain = min(0.45 / raw_peak, 6.0)
            audio_float32 = np.clip(audio_float32 * gain, -1.0, 1.0)

        audio_rms = float(np.sqrt(np.mean(np.square(audio_float32))))

        # Pad short boundaries with 250ms silence so crisp single words ("hi", "yes")
        # are never truncated or distorted at frame edges.
        pad_samples = int(0.25 * max(actual_rate, 16000))
        model_audio = np.pad(audio_float32, (pad_samples, pad_samples), mode="constant")
        is_clear_speech = raw_rms >= 0.015 or raw_peak >= 0.08
        prefer_vad = duration > 2.5

        logger.debug(
            "whisper_transcribing",
            audio_duration_s=round(duration, 2),
            raw_rms=round(raw_rms, 4),
            rms=round(audio_rms, 4),
            device=self._device,
            prefer_vad=prefer_vad,
        )

        def _run_model(use_vad: bool) -> tuple[list[TranscriptionSegment], list[str], Any]:
            kwargs: dict[str, Any] = {
                "language": self._language,
                "beam_size": 5,
                "condition_on_previous_text": False,
                "vad_filter": use_vad,
            }
            if self._initial_prompt:
                kwargs["initial_prompt"] = self._initial_prompt
            if use_vad:
                kwargs["vad_parameters"] = {
                    "threshold": 0.28,
                    "min_speech_duration_ms": 100,
                    "min_silence_duration_ms": 350,
                    "speech_pad_ms": 350,
                }
            segs_iter, info_obj = self._model.transcribe(model_audio, **kwargs)
            segs: list[TranscriptionSegment] = []
            parts: list[str] = []
            no_speech_limit = 0.80 if is_clear_speech else 0.60
            for seg in segs_iter:
                no_speech = getattr(seg, "no_speech_prob", 0.0)
                avg_logprob = getattr(seg, "avg_logprob", 0.0)
                compression_ratio = getattr(seg, "compression_ratio", 0.0)
                if (
                    no_speech > no_speech_limit
                    or (not is_clear_speech and no_speech > 0.40 and avg_logprob < -0.95)
                    or compression_ratio > 2.4
                ):
                    continue
                text_seg = seg.text.strip()
                segs.append(TranscriptionSegment(start=seg.start, end=seg.end, text=text_seg))
                if text_seg:
                    parts.append(text_seg)
            return segs, parts, info_obj

        try:
            segments, full_text_parts, info = _run_model(use_vad=prefer_vad)
            # Retry without VAD if Silero clipped a longer clip that clearly had speech energy
            if (
                prefer_vad
                and not full_text_parts
                and (raw_rms > 0.008 or raw_peak > 0.05)
                and duration >= 0.35
            ):
                logger.info(
                    "whisper_vad_empty_retrying_without_vad",
                    raw_rms=round(raw_rms, 4),
                    duration_s=round(duration, 2),
                )
                segments, full_text_parts, info = _run_model(use_vad=False)

        except Exception as e:
            if self._device == "cuda" and ("cublas" in str(e).lower() or "cuda" in str(e).lower() or "library" in str(e).lower()):
                logger.warning(
                    "whisper_runtime_cuda_error_fallback",
                    error=str(e)[:100],
                    message="CUDA runtime execution failed — falling back to CPU mode",
                )
                from faster_whisper import WhisperModel
                self._device = "cpu"
                self._compute_type = "int8"
                self._model = WhisperModel(
                    self._model_name,
                    device="cpu",
                    compute_type="int8",
                )
                segments, full_text_parts, info = _run_model(use_vad=prefer_vad)
                if prefer_vad and not full_text_parts and (raw_rms > 0.008 or raw_peak > 0.05) and duration >= 0.25:
                    segments, full_text_parts, info = _run_model(use_vad=False)
            else:
                raise

        raw_full_text = " ".join(full_text_parts).strip()
        full_text = filter_hallucinated_transcript(raw_full_text, raw_rms)
        if raw_full_text and not full_text:
            logger.info(
                "whisper_filtered_silence_hallucination",
                text=raw_full_text[:60],
                raw_rms=round(raw_rms, 4),
            )
            segments = []

        # Sanitize language detection using the transcribed text content
        final_language = info.language
        if full_text:
            from core.brain.language import detect_response_language
            script_lang = detect_response_language(full_text)
            # If text is Latin script English, ensure language is 'en' even if Whisper guessed 'mr' or 'hi'
            if script_lang == "en" and final_language in ("mr", "hi"):
                final_language = "en"
            elif script_lang in ("hi", "mr"):
                final_language = script_lang

        logger.info(
            "whisper_transcription_complete",
            language=final_language,
            raw_whisper_lang=info.language,
            language_probability=round(info.language_probability, 3),
            text_preview=full_text[:60],
            duration_s=round(duration, 2),
            segment_count=len(segments),
        )

        return TranscriptionResult(
            text=full_text,
            language=final_language,
            language_probability=info.language_probability,
            segments=segments,
            duration_seconds=duration,
        )

    def transcribe_file(self, file_path: str) -> TranscriptionResult:
        """
        Transcribe an audio file using faster-whisper.

        Args:
            file_path: Path to an audio file (WAV, MP3, FLAC, etc.).
                       ffmpeg is used internally by faster-whisper for format conversion.

        Returns:
            TranscriptionResult with text and language info.
        """
        self._load_model()

        if self._model is None:
            raise RuntimeError("Whisper model failed to load")

        logger.info("whisper_transcribe_file", path=file_path)

        segments_iter, info = self._model.transcribe(
            file_path,
            language=self._language,
            beam_size=5,
            vad_filter=True,
        )

        segments = []
        full_text_parts = []
        for seg in segments_iter:
            segments.append(
                TranscriptionSegment(start=seg.start, end=seg.end, text=seg.text.strip())
            )
            full_text_parts.append(seg.text.strip())

        raw_full_text = " ".join(full_text_parts).strip()
        full_text = filter_hallucinated_transcript(raw_full_text, raw_rms=0.0)
        if raw_full_text and not full_text:
            logger.info("whisper_filtered_silence_hallucination", text=raw_full_text[:60])
            segments = []

        logger.info(
            "whisper_file_transcription_complete",
            language=info.language,
            text_preview=full_text[:60],
        )

        return TranscriptionResult(
            text=full_text,
            language=info.language,
            language_probability=info.language_probability,
            segments=segments,
        )

    def get_model_name(self) -> str:
        """Return the Whisper model identifier."""
        return f"faster-whisper/{self._model_name}"
