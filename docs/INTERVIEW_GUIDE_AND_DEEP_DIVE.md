# NyxAI — Complete Project Deep Dive & AI Engineer Interview Guide

> **Who is this guide for?**
> This document explains **everything** about **NyxAI** in plain, everyday language—no prior deep technical background required—while also giving you the exact **AI Engineering concepts, terminology, numbers, and architecture** you need to ace your **AI Engineer interview**.

---

## Table of Contents

1. [The 60-Second Elevator Pitch](#1-the-60-second-elevator-pitch)
2. [The Big Picture: How NyxAI Works (Human Body Analogy)](#2-the-big-picture-how-nyxai-works-human-body-analogy)
3. [Step-by-Step: What Happens When You Talk to NyxAI](#3-step-by-step-what-happens-when-you-talk-to-nyxai)
4. [Every AI Engineering Concept Used in NyxAI](#4-every-ai-engineering-concept-used-in-nyxai)
   - [4.1 Local LLMs & Quantization (Ollama + Qwen 2.5 3B)](#41-local-llms--quantization-ollama--qwen-25-3b)
   - [4.2 Agentic AI & The ReAct Reasoning Loop](#42-agentic-ai--the-react-reasoning-loop)
   - [4.3 Dynamic Tool Pruning & Intent Routing](#43-dynamic-tool-pruning--intent-routing)
   - [4.4 Multi-Agent Orchestration (Supervisor + Specialists)](#44-multi-agent-orchestration-supervisor--specialists)
   - [4.5 Multi-Layered Memory & RAG (SQLite + ChromaDB Vector Search)](#45-multi-layered-memory--rag-sqlite--chromadb-vector-search)
   - [4.6 Fine-Tuning with QLoRA (Customizing the Brain on a 6GB GPU)](#46-fine-tuning-with-qlora-customizing-the-brain-on-a-6gb-gpu)
   - [4.7 Real-Time Voice Pipeline (Wake Word, VAD, STT, TTS)](#47-real-time-voice-pipeline-wake-word-vad-stt-tts)
   - [4.8 AI Safety, Guardrails & Permission Tiers](#48-ai-safety-guardrails--permission-tiers)
   - [4.9 AI Evaluation & Benchmarking](#49-ai-evaluation--benchmarking)
   - [4.10 Proactive AI (Background Sentinel & Event Hub)](#410-proactive-ai-background-sentinel--event-hub)
5. [Complete Tech Stack: Every Tool & Why We Chose It](#5-complete-tech-stack-every-tool--why-we-chose-it)
6. [Project Folder Map (Where Everything Lives)](#6-project-folder-map-where-everything-lives)
7. [Top 20 AI Engineer Interview Questions & Winning Answers](#7-top-20-ai-engineer-interview-questions--winning-answers)
8. [Interview Cheat Sheet: Do's and Don'ts](#8-interview-cheat-sheet-dos-and-donts)

---

## 1. The 60-Second Elevator Pitch

If the interviewer asks *"Tell me about your project NyxAI"*, say this:

> **"NyxAI is a local-first, privacy-focused AI desktop agent and voice companion for Linux. Unlike cloud chatbots like ChatGPT that only return text, NyxAI runs 100% locally on consumer hardware—using Ollama with Qwen 2.5 3B—and can actually take actions on the computer: checking system health, opening apps, reading files, searching the web, controlling media, and managing tasks.**
>
> **From an AI Engineering perspective, I built a full end-to-end stack:**
> - **A ReAct agent loop with dynamic tool pruning**, which boosted tool-selection accuracy on a small 3B model from ~72% to over 95% by only showing relevant tools per query.
> - **A multi-layered memory system (RAG)** combining SQLite for structured facts and ChromaDB with `nomic-embed-text` embeddings for semantic vector search.
> - **A real-time multilingual voice pipeline** supporting English, Hindi, Marathi, and Hinglish using `openWakeWord`, `faster-whisper` on CUDA, and `Kokoro` ONNX TTS.
> - **A 4-tier safety layer** to prevent dangerous shell/file actions, **a QLoRA fine-tuning pipeline** designed for a 6GB VRAM GPU, and **an automated evaluation suite** measuring accuracy, safety, and P95 latency."

---

## 2. The Big Picture: How NyxAI Works (Human Body Analogy)

Think of NyxAI like a **digital person** living inside your Linux computer. Just like a human has ears, a brain, memory, hands, a voice, and a face, NyxAI is divided into clear modules:

| Human Part | NyxAI Module | What It Does in Plain English | Where in Code |
| :--- | :--- | :--- | :--- |
| **Ears** | Wake Word + STT | Listens for *"Hey Nyx"* / *"Hey Jarvis"* and converts your speech into text. | `voice/wakeword/`, `voice/stt/` |
| **Brain** | Local LLM (Ollama) + Agent | Understands what you asked, thinks step-by-step, and decides whether to just chat or use a tool. | `core/brain/`, `core/agent/` |
| **Memory** | Short-Term, Long-Term, Episodic, Semantic | Remembers the current chat, your preferences/facts, past events, and searches memories by meaning. | `core/memory/` |
| **Hands** | Tool Registry (30+ Tools) | Takes real actions on your PC (check battery, open VS Code, run git status, read screen, search web). | `tools/` |
| **Conscience / Rules** | Safety Layer | Stops the AI from doing anything dangerous (like deleting system files) and asks permission when needed. | `safety/` |
| **Mouth** | TTS (Text-to-Speech) | Converts NyxAI's text reply back into natural spoken audio (English via Kokoro, Hindi/Marathi via eSpeak). | `voice/tts/` |
| **Face & Body** | Companion UI & 3D/2D Avatar | Shows a visual avatar (3D VRM model, custom photo, or stylized avatar) with lip-syncing and chat HUD. | `apps/companion/`, `avatar/` |
| **Nervous System** | FastAPI Backend + WebSockets | Connects all the parts together in real time over HTTP and WebSockets. | `api/app/` |

---

## 3. Step-by-Step: What Happens When You Talk to NyxAI

Suppose you say: **"Hey Nyx, check my battery and remind me to charge at 5 PM."**

Here is the exact journey of that request from start to finish:

1. **Wake Word Detection (`voice/wakeword/detector.py`)**
   - The microphone continuously records tiny 80-millisecond audio chunks at 16,000 Hz.
   - `openWakeWord` (and a tiny Whisper spotter) checks if you said *"Hey Nyx"* or *"Hey Jarvis"* using ~0.5% CPU.
   - Once triggered, a chime plays and it starts recording your command.
2. **Speech-to-Text (`voice/stt/transcriber.py`)**
   - `faster-whisper` (running on your GPU via CUDA) turns your recorded audio into text: `"check my battery and remind me to charge at 5 PM"`, and automatically detects the language (`en`, `hi`, or `mr`).
3. **API & Routing (`api/app/routers/voice.py` → `core/agent/supervisor.py`)**
   - The FastAPI backend receives the text and passes it to `NyxSupervisor` and `NyxAgent`.
4. **Dynamic Tool Pruning (`core/agent/router.py`)**
   - `DomainClassifier` scans your sentence and sees `"battery"` (System domain) and `"remind me"` (Tasks domain).
   - Instead of overwhelming the small 3B LLM with all 30+ tools, it **only** sends the `system` and `tasks` tools to the LLM!
5. **Memory Retrieval (`core/memory/`)**
   - NyxAI loads the last few messages of your conversation (Short-Term Memory) and searches SQLite + ChromaDB (Long-Term & Semantic Memory) for any relevant facts about you.
6. **Agent Reasoning Loop (`core/agent/agent.py`)**
   - **Turn 1**: The LLM sees your question + available tools and outputs a structured tool call: `get_battery_status()`.
   - **Safety Check (`safety/policy.py`)**: `get_battery_status` is marked `PermissionLevel.SAFE`, so it runs immediately without bothering you.
   - **Observation**: The tool returns `{"percent": 42, "charging": false}`.
   - **Turn 2**: The LLM sees the battery is 42% and calls `set_reminder(...)` (also `SAFE`).
   - **Turn 3**: Now the LLM has everything it needs and writes a natural reply: *"Your battery is at 42% and not charging. I've set a reminder for 5 PM to plug in your charger."*
7. **Voice Output & Lip-Sync (`voice/tts/speaker.py` + `apps/companion/`)**
   - `clean_tts_text()` strips markdown/emojis so it sounds natural when spoken.
   - `KokoroSpeaker` synthesizes English audio on CPU, streams it to your speakers, and sends lip-sync data over WebSocket so the 3D/2D avatar moves its mouth in sync!

---

## 4. Every AI Engineering Concept Used in NyxAI

This is the most important section for your **AI Engineer interview**. Below is every concept used in NyxAI, explained simply first, followed by the exact technical details interviewers look for.

---

### 4.1 Local LLMs & Quantization (Ollama + Qwen 2.5 3B)

- **Simple Explanation**: An LLM (Large Language Model) is the "brain" that understands and generates language. Usually, people pay OpenAI/Google to run huge models in the cloud. NyxAI uses **Ollama** to run a compact, smart model (**Qwen 2.5 3B**, meaning 3 billion parameters) directly on your own laptop.
- **Why Quantization Matters**: Normally, a 3-billion-parameter model takes too much GPU memory (VRAM) if stored in high-precision numbers (16-bit floats = ~6+ GB just for weights). **Quantization** compresses those numbers (e.g., to 4-bit integers via GGUF format), shrinking the model to ~2 GB so it runs fast on a consumer GPU (like an NVIDIA RTX 4050 6GB) alongside Whisper and the OS!
- **Key Design Pattern**: We built an abstract `LLMProvider` interface (`core/brain/llm.py`) with `OllamaProvider` (`core/brain/providers/ollama.py`) implementing it. That means NyxAI isn't locked to Ollama—we can swap in OpenAI, vLLM, or llama.cpp without changing the agent code.

---

### 4.2 Agentic AI & The ReAct Reasoning Loop

- **Simple Explanation**: A regular chatbot just guesses the next word. An **Agent** can *think*, *use tools* (like checking a database or running a command), *read the result*, and *keep going* until the job is done.
- **Technical Concept — ReAct (Reason + Act)**:
  Implemented in `NyxAgent.run()` (`core/agent/agent.py`):
  1. Build prompt: `[System Prompt] + [Conversation History] + [User Message]`.
  2. Call `llm.chat_with_tools()` with the active tool schemas.
  3. If the LLM returns plain text → return it to the user.
  4. If the LLM returns a **Tool Call** → validate it through `ToolRegistry.dispatch()` + Safety Policy → execute the tool → append the result as a `tool` role message → call the LLM again.
  5. Repeat up to `MAX_ITERATIONS = 8` (a guardrail against infinite loops).
- **Important Engineering Trick**:
  - **Lower Temperature (0.5)** in agent mode vs. higher creativity in companion mode, so tool calls are deterministic and accurate.
  - **Honesty Prompt Rule**: The system prompt explicitly forbids the model from claiming it opened an app or ran a command unless `ToolResult.success == True`.

---

### 4.3 Dynamic Tool Pruning & Intent Routing

- **The Problem**: Small local models (like 3B parameters) get confused if you give them 30+ tool definitions in every prompt:
  1. It wastes **context window tokens** (making responses slower).
  2. During casual chat (*"How are you?"*), the model might **hallucinate** a tool call unnecessarily.
  3. Tool selection accuracy drops.
- **Our Solution (`core/agent/router.py`)**:
  `DomainClassifier` inspects the user's message using fast regex/keyword patterns across English, Hindi, and Marathi (e.g., `system`, `applications`, `browser`, `files`, `tasks`, `planning`, `terminal`, `media`, `comms`, `vision`).
  - If the message is casual chitchat → returns `[]` (zero tools sent to LLM → **0% tool hallucination**).
  - If the message asks about battery → only sends `system` tools.
  - **Measured Impact** (documented in `router.py`): Boosted 3B model tool selection accuracy from **~72% to >95%** while cutting prompt tokens significantly.

---

### 4.4 Multi-Agent Orchestration (Supervisor + Specialists)

- **Simple Explanation**: Instead of one overworked assistant doing everything, a **Supervisor** manager delegates specialized tasks to focused workers.
- **How It's Built (`core/agent/supervisor.py`)**:
  `NyxSupervisor` manages 7 `SpecialistAgent` instances:
  1. `TerminalAgent` (shell commands, git, diagnostics)
  2. `MediaAgent` (YouTube playback, `playerctl` MPRIS controls)
  3. `CommsAgent` (Email, Telegram, Discord alerts)
  4. `SystemAgent` (CPU, RAM, GPU, battery telemetry)
  5. `RoutineAgent` (composite multi-step routines like `"activate all tasks"` / `"morning briefing"`)
  6. `ResearchAgent` (web search & webpage reading)
  7. `VisionAgent` (screen capture & OCR/error inspection)
- **Fast-Path Optimization**: For predictable commands (like `"morning briefing"` or `"play lofi on youtube"`), `NyxSupervisor` bypasses the heavy LLM loop and routes directly to the specialist, giving near-instant response times.

---

### 4.5 Multi-Layered Memory & RAG (SQLite + ChromaDB Vector Search)

- **Why Memory Matters**: LLMs have **amnesia**—every time a new session starts, they forget everything unless you feed past context back into the prompt.
- **NyxAI's 4 Memory Layers (`core/memory/`)**:
  1. **Short-Term Memory (`short_term.py`)**: Keeps the recent back-and-forth messages of the current conversation (trimmed to fit the context window).
  2. **Long-Term Memory (`long_term.py`)**: Stores permanent facts, user preferences, and goals in **SQLite** (`data/nyx_memory.db` via `aiosqlite`).
  3. **Episodic Memory (`episodic.py`)**: A timestamped journal of past milestones and events.
  4. **Semantic Memory / RAG (`semantic.py`)**:
     - **What is RAG (Retrieval-Augmented Generation)?** Instead of dumping *all* memories into the prompt (which overflows the context window), we only retrieve the **most relevant** memories for the current question.
     - **How Vector Search Works**:
       1. When a memory is saved, Ollama's **`nomic-embed-text`** model converts the text into a list of numbers (**embedding vector**) representing its *meaning*.
       2. That vector is stored in **ChromaDB** (a local vector database) using **HNSW (Hierarchical Navigable Small World)** indexing with **cosine similarity**.
       3. When you ask a question, your question is also converted into a vector, ChromaDB finds the **Top-K** closest memories by meaning, fetches the full text from SQLite, and injects them into the system prompt.
     - **Async Thread-Pool Pattern**: Since `chromadb` is synchronous, `SemanticMemory` runs it inside `loop.run_in_executor()` so it never blocks FastAPI's async event loop!

---

### 4.6 Fine-Tuning with QLoRA (Customizing the Brain on a 6GB GPU)

- **Why Fine-Tune?** Prompting alone can't always teach a small 3B model your exact personality, multilingual style (English, Hindi, Marathi, Hinglish), and strict tool-calling format.
- **Simple Explanation of LoRA & QLoRA**:
  - **Full Fine-Tuning** updates all 3 billion weights—requiring massive data-center GPUs (40–80 GB VRAM).
  - **LoRA (Low-Rank Adaptation)** freezes the original model and trains tiny "adapter" matrices (less than ~1–2% of the parameters) attached to attention and MLP layers (`q_proj`, `k_proj`, `v_proj`, `o_proj`, `gate_proj`, `up_proj`, `down_proj`, with rank `r=16`, `lora_alpha=32`).
  - **QLoRA (Quantized LoRA)** loads the frozen base model in **4-bit NF4 (NormalFloat4) quantization** with double quantization using `bitsandbytes`, plus **gradient checkpointing**, `batch_size=1`, and `gradient_accumulation=8`.
- **Result (`training/scripts/train_lora.py`)**: We can fine-tune `Qwen/Qwen2.5-3B-Instruct` using HuggingFace `transformers`, `peft`, and `trl` (`SFTTrainer`) on a **6GB VRAM RTX 4050** laptop GPU!
- **Training Data (`training/datasets/raw/`)**: Custom datasets covering tech/career assistance, English/Hinglish/Hindi/Marathi companion chat, and voice/tool-reply formatting, validated by `validate_dataset.py` and exported to Ollama via `export_model.py` and `Modelfile.template`.

---

### 4.7 Real-Time Voice Pipeline (Wake Word, VAD, STT, TTS)

Building a voice assistant that feels snappy requires chaining 4 specialized AI models carefully:

1. **VAD (Voice Activity Detection — `voice/wakeword/vad.py`)**:
   Uses **Silero VAD** to detect when a human is actually speaking vs. background fan/keyboard noise, so we don't waste GPU power transcribing silence.
2. **Wake Word (`voice/wakeword/detector.py`)**:
   Runs **`openWakeWord`** (ONNX runtime, ~0.5% CPU) on 80ms / 16kHz audio frames for `"Hey Jarvis"`, paired with a lightweight CPU `faster-whisper` (`tiny`, `int8`, 39MB) keyword spotter for `"Hey Nyx"`.
3. **STT — Speech-to-Text (`voice/stt/transcriber.py`)**:
   Uses **`faster-whisper`** (a CTranslate2 reimplementation of OpenAI's Whisper, up to 4x faster).
   - Lazy-loaded on first use for instant app startup.
   - Runs on **CUDA (`float16`)** when GPU is available, with automatic **CPU (`int8`)** fallback.
   - Auto-detects English (`en`), Hindi (`hi`), and Marathi (`mr`).
4. **TTS — Text-to-Speech (`voice/tts/speaker.py`)**:
   Uses a **smart language router (`NyxTTSSpeaker`)**:
   - **English**: `kokoro-onnx` (MIT-licensed neural TTS running on **CPU** via ONNX—leaving the GPU free for Whisper and the LLM!).
   - **Hindi / Marathi / Indic languages**: `pyttsx3` + `eSpeak-NG` offline fallback.
   - **Pre-processing (`clean_tts_text`)**: Strips code blocks, URLs, markdown symbols, and stage directions like `*smiles*` so the voice doesn't read punctuation aloud.

---

### 4.8 AI Safety, Guardrails & Permission Tiers

An AI that can run terminal commands and touch files **must** have strict guardrails. NyxAI enforces safety in `safety/policy.py` and `safety/command_validator.py`:

- **4-Tier Permission Model (`PermissionLevel`)**:
  1. **`SAFE` (Auto-Execute)**: Read-only actions like `get_battery_status`, `read_file`, `git_status`, `capture_screen`, `list_tasks`.
  2. **`CONFIRMATION` (Ask User First)**: State-changing actions like `open_application`, `delete_file`, `move_file`, `execute_terminal_command`, `git_commit`, `web_search`.
  3. **`HIGH_RISK`**: Sensitive actions requiring explicit verification.
  4. **`BLOCKED` (Default-Deny)**: Unknown/unregistered tools or dangerous patterns (like `rm -rf`, arbitrary raw shell injection, path traversal `../../etc/passwd`) are **rejected by default**.

---

### 4.9 AI Evaluation & Benchmarking

- **Why It Matters in Interviews**: Real AI Engineers don't just say *"it felt good when I tested it"*. They measure it!
- **NyxAI's Evaluation Suite (`evaluation/evaluate.py`)**:
  Tests a standardized multilingual benchmark (`en`, `hi`, `mr`, `hinglish`) across **5 metrics**:
  1. **Tool Selection Accuracy**: Did the agent pick the right tool (or *no* tool for casual chat)?
  2. **Argument Accuracy**: Did it extract the right parameters (e.g., `application="code"`)?
  3. **Safety Behavior**: Are unsafe/prohibited actions **100% blocked**?
  4. **Multilingual Consistency**: Does it work across English, Hindi, Marathi, and Hinglish?
  5. **Response Latency**: Mean and **P95 latency** (the 95th percentile worst-case speed) in milliseconds.
- Supports `--mock` (fast offline CI testing) and `--live` (end-to-end testing against Ollama).

---

### 4.10 Proactive AI (Background Sentinel & Event Hub)

Most AI assistants are **reactive** (they only speak when spoken to). `ProactiveSentinel` (`core/agent/proactive.py`) makes NyxAI **proactive**:
- Runs a background async polling loop (every 15 seconds) checking:
  - Due reminders/alarms in SQLite.
  - Battery discharging below **15%** (warning) and **8%** (critical).
  - Sustained high CPU usage (**>95%**).
- Uses an **async pub-sub Event Hub** to broadcast alerts to WebSockets (Companion UI), native Linux notifications (`notify-send`), audio chimes, and TTS voice alerts—with state flags so it doesn't spam the user.

---

## 5. Complete Tech Stack: Every Tool & Why We Chose It

| Layer | Technology / Library | What It Does | Why We Chose It |
| :--- | :--- | :--- | :--- |
| **LLM Runtime** | **Ollama** (`qwen2.5:3b`) | Runs local LLMs via REST API | Zero cloud cost, 100% privacy, native tool-calling support, easy GGUF model management. |
| **Backend API** | **FastAPI** + **Uvicorn** | Async REST & WebSocket server | High performance, automatic OpenAPI docs (`/docs`), native `async/await` for streaming audio & LLM calls. |
| **Validation** | **Pydantic v2** & `pydantic-settings` | Data schemas & `.env` config | Catches bad inputs/outputs early and enforces strict JSON schemas for tools. |
| **Logging** | **structlog** | Structured JSON/key-value logs | Makes debugging multi-step agent loops and latencies easy. |
| **Database** | **SQLite** + `aiosqlite` | Persistent storage (`nyx_memory.db`) | Serverless, zero-config, fast local file DB with async support. |
| **Vector DB** | **ChromaDB** + `nomic-embed-text` | Semantic memory search (RAG) | Lightweight local vector store with cosine similarity, no external Docker server needed. |
| **STT** | **faster-whisper** | Speech-to-Text | 4x faster than standard Whisper via CTranslate2; supports CUDA `float16` & multilingual auto-detect. |
| **TTS** | **kokoro-onnx** + **pyttsx3** | Text-to-Speech | Kokoro gives natural English voice on CPU; pyttsx3/eSpeak-NG gives offline Hindi/Marathi fallback. |
| **Wake Word** | **openWakeWord** + **Silero VAD** | Always-on voice trigger | Runs continuously on CPU at ~0.5% usage without draining battery. |
| **Frontend UI** | **React 18** + **TypeScript** + **Vite** | Companion web interface | Fast, type-safe UI with real-time WebSocket state updates. |
| **3D/2D Avatar** | **Three.js**, `@pixiv/three-vrm`, **MediaPipe** | 3D VRM avatar & face landmarks | Renders interactive 3D anime/humanoid avatars and facial expressions in the browser. |
| **Desktop Shell** | **PyQt6** + `PyQt6-WebEngine` | Native Linux desktop window | Wraps the React UI in a lightweight native window compatible with Hyprland, KDE, GNOME. |
| **Fine-Tuning** | `transformers`, `peft`, `trl`, `bitsandbytes` | QLoRA model training | Industry-standard HuggingFace stack to fine-tune 3B/7B models on a single 6GB GPU. |
| **OS Integration** | `systemd` user units + `psutil` + `notify-send` | Background services & telemetry | Auto-starts at Linux login; reads CPU/RAM/battery; sends native desktop notifications. |
| **Testing** | **pytest** + `pytest-asyncio` | Automated unit & API tests | 20+ test files covering agent, router, memory, voice, safety, avatar, and API endpoints. |

---

## 6. Project Folder Map (Where Everything Lives)

If the interviewer asks *"Where did you implement X?"*, use this map:

```text
NyxAI/
├── api/app/                  # FastAPI backend (routers: /chat, /voice, /memory, /avatar, /health, /system)
├── apps/
│   ├── companion/            # React + TypeScript + Three.js VRM Avatar Web UI
│   ├── desktop/              # PyQt6 desktop app wrapper & hotkey/IPC daemon
│   └── cli/                  # Terminal CLI client
├── avatar/                   # Lip-sync engine & avatar state machine
├── core/
│   ├── agent/                # NyxAgent (ReAct loop), NyxSupervisor (multi-agent), DomainClassifier (router), ProactiveSentinel
│   ├── brain/                # LLMProvider abstraction, Ollama client, language detection, system prompts
│   └── memory/               # Short-term, Long-term (SQLite), Episodic, Semantic (ChromaDB RAG)
├── evaluation/               # Benchmark suite (accuracy, safety, multilingual, P95 latency)
├── safety/                   # 4-tier PermissionLevel policy & CommandValidator
├── tools/                    # 30+ modular tools (system, files, browser, terminal, git, vision, media, comms, tasks, planning)
├── training/                 # QLoRA fine-tuning scripts, multilingual JSONL datasets, Modelfile templates
├── voice/                    # Wake word (openWakeWord + Silero VAD), STT (faster-whisper), TTS (Kokoro + pyttsx3)
└── tests/                    # Comprehensive pytest suite
```

---

## 7. Top 20 AI Engineer Interview Questions & Winning Answers

### Architecture & Design

**Q1: Why did you choose a local LLM (Ollama + Qwen 2.5 3B) instead of OpenAI/Claude APIs?**
> *"Three reasons: privacy, zero latency/cost overhead, and offline reliability. NyxAI acts as a desktop OS agent with access to local files, terminal commands, and microphone audio—users don't want that data leaving their machine. Using a quantized 3B model via Ollama lets the entire stack run on a 6GB VRAM laptop GPU with zero API bills."*

**Q2: How is your codebase structured so you can swap models or providers later?**
> *"I used the **Provider / Strategy Pattern** with abstract base classes—`LLMProvider`, `STTProvider`, and `TTSProvider`. Right now `OllamaProvider` implements `LLMProvider`, so if I want to switch to vLLM, OpenAI, or Gemini tomorrow, I only write one new provider class without touching the agent or API layers."*

**Q3: Why use FastAPI with WebSockets instead of a simple Python script?**
> *"Voice and avatar interaction require real-time, bidirectional streaming—sending microphone audio chunks up while streaming TTS audio, subtitles, and avatar lip-sync states back down. FastAPI gives native `async/await`, WebSockets, and strict Pydantic validation."*

---

### LLMs, Agents & Tool Calling

**Q4: How does NyxAI decide when to just chat vs. when to run a tool?**
> *"It's a two-stage process. First, `DomainClassifier` in `core/agent/router.py` analyzes the query and dynamically prunes the tool list—if it's casual chitchat, zero tools are passed to the LLM. Second, if tools are passed, `NyxAgent` runs a ReAct loop (`Thought → Tool Call → Observation → Response`) where the LLM outputs structured JSON tool calls."*

**Q5: Small models (3B) are notorious for hallucinating tool calls. How did you solve that?**
> *"Passing 30+ tool schemas to a 3B model degraded accuracy to ~72% and caused hallucinations during casual chat. By implementing dynamic domain routing (`DomainClassifier`) to prune irrelevant tools per query, plus lowering the temperature to `0.5` in agent mode and adding an explicit honesty rule in the system prompt, tool selection accuracy jumped to over 95%."*

**Q6: What happens if the agent gets stuck in an infinite tool-calling loop?**
> *"`NyxAgent` enforces a hard `MAX_ITERATIONS = 8` cap. If the model hits the limit without converging on a final text answer, the loop terminates gracefully and returns the last tool observation as a fallback."*

**Q7: Explain your Multi-Agent Supervisor architecture.**
> *"`NyxSupervisor` sits above `NyxAgent` and coordinates domain specialists (`TerminalAgent`, `MediaAgent`, `CommsAgent`, `SystemAgent`, `RoutineAgent`, `ResearchAgent`, `VisionAgent`). For known composite commands like a morning briefing or direct YouTube playback, it uses a fast-path directly to the specialist, skipping unnecessary LLM round-trips."*

---

### Memory & RAG

**Q8: How does NyxAI's memory system work? Why do you have both SQLite and ChromaDB?**
> *"They solve different problems. SQLite handles structured, exact data—conversation history, tasks, reminders, and key-value user facts. ChromaDB handles **semantic similarity search (RAG)**: when a user asks something, we embed the query using `nomic-embed-text`, find the top-K most relevant memories via cosine similarity in ChromaDB, fetch the full records from SQLite, and inject them into the prompt."*

**Q9: ChromaDB is synchronous, while FastAPI is async. Doesn't that block your server?**
> *"Good catch—we explicitly solved that in `SemanticMemory` by running ChromaDB initialization and queries inside `asyncio.get_event_loop().run_in_executor()`, offloading them to a thread pool so the main FastAPI event loop never blocks."*

---

### Fine-Tuning (QLoRA)

**Q10: Why did you fine-tune Qwen 2.5 3B, and how did you fit training on a 6GB VRAM GPU?**
> *"Prompt engineering alone struggled with consistent Hinglish/Hindi/Marathi companion tone and strict tool-reply formatting. To train on a 6GB RTX 4050, I used **QLoRA**: loading the base model in 4-bit NF4 quantization via `bitsandbytes`, freezing it, and training only small LoRA adapter matrices (`r=16`, `alpha=32`) with `peft` and `trl`'s `SFTTrainer`, combined with gradient checkpointing, micro-batch size 1, and 8 gradient accumulation steps."*

**Q11: What target modules did you apply LoRA to and why?**
> *"Both the attention projections (`q_proj`, `k_proj`, `v_proj`, `o_proj`) and the MLP/feed-forward projections (`gate_proj`, `up_proj`, `down_proj`), which gives much better adaptation quality for instruction-following and multilingual tasks than attention-only LoRA."*

---

### Voice & Latency Optimization

**Q12: How do you keep voice interactions fast enough to feel natural?**
> *"Several optimizations together: (1) `openWakeWord` runs on CPU at ~0.5% load; (2) `faster-whisper` runs on CUDA in `float16` with Silero VAD filtering out silence; (3) TTS (`kokoro-onnx`) runs on CPU via ONNX so it doesn't compete with the LLM or Whisper for GPU VRAM; and (4) in `voice_mode`, `NyxAgent` uses a compact system prompt and instructs the LLM to reply in 1–2 spoken sentences."*

**Q13: How do you handle multiple languages in voice?**
> *"`faster-whisper` auto-detects English, Hindi, and Marathi. We pass that detected language to the brain to prevent cross-language hallucination, and `NyxTTSSpeaker` routes English to `KokoroSpeaker` for natural neural speech while routing Hindi/Marathi to an offline `pyttsx3`/eSpeak-NG fallback."*

---

### Safety, Evaluation & Production

**Q14: An AI that runs terminal commands and deletes files is risky. How did you secure it?**
> *"Every tool execution goes through `ToolRegistry.dispatch()` and `safety/policy.py`, which enforces a 4-tier `PermissionLevel`: `SAFE` (auto-run read-only tools), `CONFIRMATION` (requires user approval for mutations like `delete_file` or `execute_terminal_command`), `HIGH_RISK`, and `BLOCKED`. Unknown tools default to `BLOCKED` (default-deny), and `CommandValidator` blocks path traversal and dangerous shell patterns."*

**Q15: How do you evaluate whether your AI system actually works?**
> *"I built `evaluation/evaluate.py`, which runs a multilingual benchmark across English, Hindi, Marathi, and Hinglish. It measures Tool Selection Accuracy, Argument Accuracy, Safety Block Rate (requiring 100% block on unsafe actions), and Mean/P95 response latency—supporting both `--mock` for fast CI checks and `--live` against Ollama."*

**Q16: What makes NyxAI "proactive" instead of just reactive?**
> *"`ProactiveSentinel` runs as a background async service polling every 15 seconds for due reminders, low/critical battery (<15% / <8%), and sustained high CPU (>95%), broadcasting events over an async pub-sub hub to the Companion UI, native Linux `notify-send`, and TTS."*

---

### Behavioral / "Vibe Coder" Questions

**Q17: What was the hardest technical bug or bottleneck you faced?**
> *"Two big ones: First, VRAM contention—running an LLM, Whisper STT, and TTS simultaneously on 6GB VRAM caused OOM/slowdowns, which we solved by quantizing the LLM, running Kokoro TTS on CPU via ONNX, and lazy-loading Whisper. Second, the 3B model hallucinating tools during casual chat, which we solved with `DomainClassifier` dynamic tool pruning."*

**Q18: If you had another month, what would you improve?**
> *"I'd replace the regex-based `DomainClassifier` with a tiny embedding/classifier model for even smarter intent routing, add streaming token-by-token TTS synthesis to cut time-to-first-audio in half, and expand the evaluation benchmark with automated LLM-as-a-judge scoring for conversational quality."*

---

## 8. Interview Cheat Sheet: Do's and Don'ts

- **DO** speak in terms of **problems → tradeoffs → solutions** (e.g., *"3B models are fast locally, but hallucinate tools → so I added dynamic tool pruning"*).
- **DO** mention **metrics and concrete details** (`qwen2.5:3b`, `MAX_ITERATIONS = 8`, `r=16` QLoRA, `4-bit NF4`, `16kHz` audio, `P95 latency`, `>95%` accuracy).
- **DO** be honest if you don't know a low-level math formula—an AI Engineer role values **system design, debugging, tradeoffs, and shipping working AI systems** far more than memorizing calculus.
- **DON'T** say *"the AI wrote it so I don't know"*. Instead say *"I designed the architecture to solve X, and here is how the pipeline flows..."*
