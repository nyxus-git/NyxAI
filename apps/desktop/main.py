#!/usr/bin/env python3
"""
apps/desktop/main.py

NyxAI Desktop Integration & Companion Controller.

Provides desktop automation and Wayland/Hyprland window controls:
  1. Window Toggling (SUPER + J): Focuses, minimizes, or launches the Companion UI.
  2. Push-To-Talk (SUPER + SPACE): Triggers audio recording and interacts with the voice pipeline.
  3. Desktop Daemon: Persistent user-space agent service monitoring backend health and handling IPC events.

Usage:
    python apps/desktop/main.py toggle-ui
    python apps/desktop/main.py ptt
    python apps/desktop/main.py daemon
    python apps/desktop/main.py status
"""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import shutil
import signal
import subprocess
import sys
from pathlib import Path
from typing import Any

import httpx

# Ensure project root is in sys.path
PROJECT_ROOT = Path(__file__).resolve().parent.parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from core.logging import configure_logging, get_logger

logger = get_logger(__name__)

BACKEND_URL = os.getenv("NYXAI_BACKEND_URL", "http://127.0.0.1:19420")
UI_URL = os.getenv("NYXAI_UI_URL", "http://127.0.0.1:19421")
SOCKET_PATH = Path(os.getenv("NYXAI_SOCKET_PATH", "/tmp/nyxai-desktop.sock"))


def send_desktop_notification(title: str, message: str) -> None:
    """Post desktop notification using notify-send if available on system."""
    if shutil.which("notify-send"):
        try:
            icon_file = PROJECT_ROOT / "apps" / "companion" / "public" / "favicon.svg"
            args = ["notify-send", "-a", "NyxAI"]
            if icon_file.is_file():
                args.extend(["-i", str(icon_file)])
            args.extend([title, message[:250]])
            subprocess.Popen(args)
        except Exception as e:
            logger.debug("notify_send_failed", error=str(e))


def is_hyprland() -> bool:
    """Check if currently running under Hyprland."""
    return bool(os.getenv("HYPRLAND_INSTANCE_SIGNATURE")) and shutil.which("hyprctl") is not None


def find_hyprland_window() -> dict[str, Any] | None:
    """Search for existing NyxAI companion window in Hyprland client list."""
    if not is_hyprland():
        return None

    try:
        proc = subprocess.run(
            ["hyprctl", "clients", "-j"],
            capture_output=True,
            text=True,
            check=True,
            timeout=3,
        )
        clients = json.loads(proc.stdout)
        for client in clients:
            title = client.get("title", "").lower()
            initial_title = client.get("initialTitle", "").lower()
            cls = client.get("class", "").lower()
            if "nyxai" in title or "nyxai" in initial_title or "nyxai" in cls or "19421" in title:
                return client
    except Exception as e:
        logger.warning("hyprctl_client_search_failed", error=str(e))

    return None


def launch_desktop_app(action: str = "toggle") -> bool:
    """
    Launch or toggle the dedicated PyQt6-WebEngine desktop app window.
    Works across KDE Plasma, GNOME, XFCE, Hyprland, and any Wayland/X11 DE.
    """
    desktop_script = PROJECT_ROOT / "apps" / "desktop" / "desktop_app.py"
    if not desktop_script.exists():
        return False

    python_bin = PROJECT_ROOT / ".venv" / "bin" / "python"
    executable = str(python_bin) if python_bin.exists() else sys.executable

    try:
        # Check whether PyQt6-WebEngine is importable before spawning
        check = subprocess.run(
            [executable, "-c", "import PyQt6.QtWebEngineWidgets"],
            capture_output=True,
            timeout=5,
        )
        if check.returncode != 0:
            return False

        subprocess.Popen(
            [executable, str(desktop_script), "--action", action],
            cwd=str(PROJECT_ROOT),
            start_new_session=True,
        )
        return True
    except Exception as e:
        logger.warning("desktop_app_launch_failed", error=str(e))
        return False


def toggle_ui() -> bool:
    """
    Toggle or focus the NyxAI Companion UI.
    Prefers the dedicated PyQt6 desktop app on all Linux DEs (KDE, GNOME, XFCE, Hyprland).
    Falls back to Hyprland window toggling or browser app mode if PyQt6 is unavailable.
    """
    logger.info("toggle_ui_requested")

    if launch_desktop_app(action="toggle"):
        return True

    if is_hyprland():
        window = find_hyprland_window()
        if window:
            address = window.get("address")
            focus_history = window.get("focusHistoryID", -1)
            # If currently focused (focusHistoryID == 0), minimize/move or toggle special
            try:
                if focus_history == 0:
                    logger.info("companion_window_already_focused_toggling_away")
                    # Toggle away or move to special workspace
                    subprocess.run(["hyprctl", "dispatch", "movetoworkspacesilent", "special:nyxai"], check=True, timeout=3)
                else:
                    logger.info("focusing_companion_window", address=address)
                    subprocess.run(["hyprctl", "dispatch", "focuswindow", f"address:{address}"], check=True, timeout=3)
                return True
            except Exception as e:
                logger.warning("hyprctl_dispatch_failed", error=str(e))

    # If window is not open or not in Hyprland, launch browser in app mode
    browsers = [
        ("google-chrome-stable", ["--app=" + UI_URL, "--class=nyxai-companion"]),
        ("google-chrome", ["--app=" + UI_URL, "--class=nyxai-companion"]),
        ("chromium", ["--app=" + UI_URL, "--class=nyxai-companion"]),
        ("brave", ["--app=" + UI_URL, "--class=nyxai-companion"]),
        ("firefox", ["--new-window", UI_URL]),
    ]

    for bin_name, args in browsers:
        if shutil.which(bin_name):
            logger.info("launching_companion_browser", browser=bin_name, url=UI_URL)
            subprocess.Popen([bin_name] + args)
            return True

    # Fallback to xdg-open
    if shutil.which("xdg-open"):
        logger.info("launching_companion_fallback_xdg_open", url=UI_URL)
        subprocess.Popen(["xdg-open", UI_URL])
        return True

    logger.error("no_suitable_browser_found")
    return False


async def run_ptt() -> None:
    """Trigger Push-To-Talk voice interaction directly via terminal/desktop shortcut."""
    from voice.wakeword.listener import PushToTalkListener
    from voice.tts.speaker import NyxTTSSpeaker

    print("\n[NyxAI PTT] Listening... (Press Enter or wait for speech)")
    listener = PushToTalkListener(sample_rate=16000)

    try:
        # Run record in thread to prevent blocking event loop
        loop = asyncio.get_running_loop()
        wav_bytes = await loop.run_in_executor(None, listener.record_until_keypress)

        if not wav_bytes:
            print("[NyxAI PTT] No audio captured.")
            return

        print(f"[NyxAI PTT] Captured {len(wav_bytes)} bytes. Processing...")

        import base64
        from voice.tts.speaker import play_wav_bytes

        # Fast-path: query backend /voice/ask to utilize shared STT and TTS in memory without VRAM contention
        backend_handled = False
        try:
            b64_audio = base64.b64encode(wav_bytes).decode("utf-8")
            async with httpx.AsyncClient(timeout=60.0) as client:
                resp = await client.post(
                    f"{BACKEND_URL}/voice/ask",
                    json={
                        "data": b64_audio,
                        "mode": "agent",
                        "auto_approve": True,
                    },
                )
                if resp.status_code == 200:
                    data = resp.json()
                    transcript = data.get("transcript", "")
                    lang = data.get("language", "hi")
                    reply = data.get("text", "")
                    print(f"\nUser: {transcript} (lang={lang})")
                    print(f"\nNyxAI: {reply}\n")
                    if data.get("audio"):
                        wav_resp = base64.b64decode(data["audio"])
                        play_wav_bytes(wav_resp)
                    backend_handled = True
                elif resp.status_code == 422:
                    print("[NyxAI PTT] No speech detected.")
                    return
        except Exception as e:
            logger.debug("ptt_backend_voice_ask_fallback", error=str(e))

        if not backend_handled:
            # Fallback to local transcription and synthesis
            from voice.stt.transcriber import WhisperTranscriber
            from voice.tts.speaker import NyxTTSSpeaker

            transcriber = WhisperTranscriber(model="small")
            result = transcriber.transcribe(wav_bytes)

            if not result.text.strip():
                print("[NyxAI PTT] Speech not recognized.")
                return

            print(f"\nUser: {result.text} (lang={result.language})")

            # Query backend chat
            async with httpx.AsyncClient(timeout=60.0) as client:
                chat_resp = await client.post(
                    f"{BACKEND_URL}/chat",
                    json={
                        "message": result.text,
                        "mode": "agent",
                        "auto_approve": True,
                        "voice_mode": True,
                    },
                )
                chat_data = chat_resp.json()
                reply = chat_data.get("response") or chat_data.get("reply", "")
                print(f"\nNyxAI: {reply}\n")

                # Speak response with authentic Indian female voice matching reply language
                from core.brain.language import detect_response_language
                spoken_lang = detect_response_language(reply)
                speaker = NyxTTSSpeaker(prefer_mithi_for_english=False, use_edge_neural=True)
                speaker.speak(reply, language=spoken_lang)

    except Exception as e:
        logger.error("ptt_execution_failed", error=str(e))
        print(f"[NyxAI PTT Error]: {e}")


async def check_status() -> int:
    """Check status of NyxAI core backend, UI, and audio subsystems."""
    print("========================================")
    print("   NyxAI Persistent System Status       ")
    print("========================================")

    all_healthy = True

    # 1. Core Backend
    async with httpx.AsyncClient(timeout=5.0) as client:
        try:
            resp = await client.get(f"{BACKEND_URL}/health")
            if resp.status_code == 200:
                data = resp.json()
                print(f"[✓] Core Backend: RUNNING ({BACKEND_URL})")
                print(f"    Status: {data.get('status')}")
                llm = data.get("llm", {})
                print(f"    LLM: {llm.get('provider')} | model={llm.get('model')} | ready={llm.get('healthy')}")
            else:
                print(f"[✗] Core Backend: Responded with HTTP {resp.status_code}")
                all_healthy = False
        except Exception as e:
            print(f"[✗] Core Backend: NOT REACHABLE ({e})")
            all_healthy = False

    # 2. Companion UI
    async with httpx.AsyncClient(timeout=3.0) as client:
        try:
            resp = await client.get(UI_URL)
            if resp.status_code in (200, 304):
                print(f"[✓] Companion UI: RUNNING ({UI_URL})")
            else:
                print(f"[?] Companion UI: HTTP {resp.status_code}")
        except Exception:
            print(f"[-] Companion UI: Offline or not serving at {UI_URL}")

    # 3. Environment & Window Manager
    wm = "Hyprland (Wayland)" if is_hyprland() else os.getenv("XDG_CURRENT_DESKTOP", "Unknown")
    print(f"[i] Desktop Environment: {wm}")
    print(f"[i] Socket IPC Path: {SOCKET_PATH}")

    print("========================================")
    return 0 if all_healthy else 1


async def run_hands_free_listener_task(
    stop_event: asyncio.Event,
    wake_word: str = "hey_nyx",
) -> None:
    """
    Continuous background hands-free voice task.
    Listens for 'Hey Nyx' / 'Hey Jarvis', triggers activation chime,
    buffers speech with VAD, sends audio to backend, speaks response,
    prints to console like JARVIS, and posts desktop notifications.
    """
    from api.app.config import get_settings
    from voice.wakeword.listener import HandsFreeVoiceListener
    from voice.tts.speaker import NyxTTSSpeaker
    from voice.stt.transcriber import WhisperTranscriber

    settings = get_settings()
    listener = HandsFreeVoiceListener(wake_words=["hey_jarvis", "hey_nyx"], sample_rate=16000)
    speaker = NyxTTSSpeaker(prefer_mithi_for_english=False, use_edge_neural=True)
    transcriber = WhisperTranscriber(
        model=settings.whisper_model,
        device=settings.whisper_device,
        compute_type=settings.whisper_compute_type,
        language=settings.whisper_language,
    )
    loop = asyncio.get_running_loop()

    logger.info("hands_free_listener_started", message="Listening for 'Hey Nyx' or 'Hey Jarvis'...")
    send_desktop_notification("NyxAI Online", "Hands-free listening is active. Say 'Hey Nyx' anytime.")
    print("🎧 Listening for wake word ('Hey Nyx' / 'Hey Jarvis')...\n")

    while not stop_event.is_set():
        try:
            # Run blocking listen in worker thread with longer timeout to avoid 2s mic churn
            wav_bytes = await loop.run_in_executor(None, lambda: listener.listen_turn(timeout_seconds=30.0))
            if not wav_bytes or stop_event.is_set():
                continue

            print("\n⚡ [JARVIS] Wake Word Detected! Processing your voice command...")
            logger.info("hands_free_turn_captured", size_bytes=len(wav_bytes))

            # Verify backend is running
            backend_ok = False
            async with httpx.AsyncClient(timeout=5.0) as client:
                try:
                    resp = await client.get(f"{BACKEND_URL}/health")
                    backend_ok = (resp.status_code == 200)
                except Exception:
                    backend_ok = False

            if not backend_ok:
                print("⚠️  NyxAI Core backend is not responding on port 19420. Start it with './scripts/run.sh start'")
                logger.warning("backend_not_ready_for_hands_free")
                continue

            print("🔍 Transcribing speech...")
            stt_result = transcriber.transcribe(wav_bytes)

            query = stt_result.text.strip()
            if not query:
                print("⚠️  No clear speech recognized. Resuming listening...")
                logger.info("empty_speech_transcription")
                continue

            lang_emoji = {"en": "🇬🇧", "hi": "🇮🇳", "mr": "🇮🇳"}.get(stt_result.language, "🌐")
            print(f"\n{lang_emoji} You ({stt_result.language}): {query}")
            print("💭 NyxAI is thinking...")

            # Route to backend agent with auto_approve enabled for voice
            tool_used = None
            async with httpx.AsyncClient(timeout=60.0) as client:
                chat_resp = await client.post(
                    f"{BACKEND_URL}/chat",
                    json={
                        "message": query,
                        "mode": "agent",
                        "auto_approve": True,
                        "voice_mode": True,
                    },
                )
                chat_data = chat_resp.json()
                reply = chat_data.get("response") or chat_data.get("reply", "")
                tool_used = chat_data.get("tool_used")

            if tool_used:
                print(f"🔧 Tool executed: {tool_used}")

            print(f"\n🤖 NyxAI: {reply}\n")
            print("🔊 Speaking response...")

            # Detect actual reply language so TTS uses the matching voice engine
            from core.brain.language import detect_response_language
            spoken_lang = detect_response_language(reply)

            # Post Linux desktop notification
            send_desktop_notification(f"NyxAI ({spoken_lang.upper()})", reply)

            # Speak response (barge-in enabled)
            await loop.run_in_executor(
                None,
                lambda: speaker.speak(reply, language=spoken_lang),
            )

            print("🎧 Ready! Listening for 'Hey Nyx' / 'Hey Jarvis'...\n")

        except asyncio.CancelledError:
            break
        except Exception as e:
            logger.error("hands_free_turn_error", error=str(e))
            print(f"⚠️  Voice turn error: {e}")
            await asyncio.sleep(0.5)


async def run_listen(wake_word: str = "hey_nyx") -> None:
    """Run interactive hands-free listening in the foreground (JARVIS Mode)."""
    configure_logging("INFO")
    print("\n" + "═" * 62)
    print("  🤖 NyxAI — JARVIS Terminal HUD (Hands-Free Voice Mode)")
    print("  ⚡ Say 'Hey Nyx' or 'Hey Jarvis' anytime to speak")
    print("  🔊 Natural Female Voice (Mithi/Charvi) with Barge-In active")
    print("  ⏹️  Press Ctrl+C to stop")
    print("═" * 62 + "\n")
    stop_event = asyncio.Event()

    def _sig_handler() -> None:
        print("\n\n⏹️  Stopping JARVIS mode...")
        stop_event.set()

    loop = asyncio.get_running_loop()
    for sig in (signal.SIGTERM, signal.SIGINT):
        loop.add_signal_handler(sig, _sig_handler)

    await run_hands_free_listener_task(stop_event, wake_word=wake_word)


async def run_daemon(hands_free: bool = False, wake_word: str = "hey_jarvis") -> None:
    """
    Run persistent desktop daemon.
    Listens for IPC commands on Unix Domain Socket (/tmp/nyxai-desktop.sock).
    If hands_free is True, also runs background openWakeWord listener.
    """
    configure_logging("INFO")
    logger.info("nyxai_desktop_daemon_starting", socket=str(SOCKET_PATH), hands_free=hands_free)

    if SOCKET_PATH.exists():
        try:
            SOCKET_PATH.unlink()
        except OSError:
            pass

    loop = asyncio.get_running_loop()
    stop_event = asyncio.Event()

    def _sig_handler() -> None:
        logger.info("daemon_received_stop_signal")
        stop_event.set()

    for sig in (signal.SIGTERM, signal.SIGINT):
        loop.add_signal_handler(sig, _sig_handler)

    async def handle_client(reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
        try:
            data = await reader.readline()
            command = data.decode().strip()
            logger.info("daemon_command_received", command=command)

            response = {"status": "ok", "command": command}
            if command == "toggle-ui":
                success = toggle_ui()
                response["success"] = success
            elif command == "status":
                response["running"] = True
                response["hands_free"] = hands_free
            else:
                response["error"] = f"Unknown command: {command}"

            writer.write(json.dumps(response).encode() + b"\n")
            await writer.drain()
        except Exception as err:
            logger.warning("daemon_client_handling_error", error=str(err))
        finally:
            writer.close()
            await writer.wait_closed()

    server = await asyncio.start_unix_server(handle_client, path=str(SOCKET_PATH))
    logger.info("daemon_listening_on_socket", path=str(SOCKET_PATH))

    tasks = [stop_event.wait()]
    if hands_free:
        tasks.append(run_hands_free_listener_task(stop_event, wake_word=wake_word))

    try:
        await asyncio.gather(*tasks, return_exceptions=True)
    finally:
        server.close()
        await server.wait_closed()
        if SOCKET_PATH.exists():
            SOCKET_PATH.unlink()
        logger.info("daemon_stopped_cleanly")


def main() -> None:
    parser = argparse.ArgumentParser(description="NyxAI Desktop Integration & Companion Controller")
    subparsers = parser.add_subparsers(dest="command", help="Sub-commands")

    subparsers.add_parser("toggle-ui", help="Toggle or focus Companion UI (SUPER+J)")
    subparsers.add_parser("ptt", help="Trigger push-to-talk voice input (SUPER+SPACE)")
    subparsers.add_parser("status", help="Check status of all NyxAI services")

    daemon_parser = subparsers.add_parser("daemon", help="Run desktop daemon for IPC/shortcuts")
    daemon_parser.add_argument(
        "--hands-free",
        action="store_true",
        help="Enable continuous hands-free 'Hey Nyx' wake word listening",
    )
    daemon_parser.add_argument(
        "--wake-word",
        type=str,
        default="hey_jarvis",
        help="Wake phrase model to use (default: hey_jarvis)",
    )

    listen_parser = subparsers.add_parser("listen", help="Run hands-free wake word listener directly in console")
    listen_parser.add_argument(
        "--wake-word",
        type=str,
        default="hey_jarvis",
        help="Wake phrase model to use (default: hey_jarvis)",
    )

    args = parser.parse_args()

    if args.command == "toggle-ui":
        success = toggle_ui()
        sys.exit(0 if success else 1)
    elif args.command == "ptt":
        asyncio.run(run_ptt())
    elif args.command == "status":
        code = asyncio.run(check_status())
        sys.exit(code)
    elif args.command == "daemon":
        asyncio.run(run_daemon(hands_free=args.hands_free, wake_word=args.wake_word))
    elif args.command == "listen":
        asyncio.run(run_listen(wake_word=args.wake_word))
    else:
        parser.print_help()
        sys.exit(1)


if __name__ == "__main__":
    main()
