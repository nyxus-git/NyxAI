.PHONY: help setup install dev stop app test test-all test-cov evaluate lint clean pull-model voice service-install service-start service-stop service-status service-logs toggle-ui ptt

PYTHON := .venv/bin/python
PIP    := .venv/bin/python -m pip

# ─── Default target ────────────────────────────────────────────────────────────
help:
	@echo ""
	@echo "NyxAI — Developer Commands"
	@echo "────────────────────────────────────────"
	@echo "  make install         Install Python dependencies"
	@echo "  make app             Launch dedicated NyxAI Desktop App"
	@echo "  make dev             Start FastAPI dev server (auto-reload)"
	@echo "  make stop            Stop all running NyxAI processes & free ports"
	@echo "  make voice           Start push-to-talk voice chat CLI (agent mode)"
	@echo "  make test            Run full test suite"
	@echo "  make test-cov        Run tests with coverage report"
	@echo "  make evaluate        Run system benchmark suite"
	@echo "  make pull-model      Pull the default Ollama model"
	@echo "  make service-install Install systemd user services & build UI"
	@echo "  make service-start   Start all NyxAI systemd user services"
	@echo "  make service-stop    Stop all NyxAI systemd user services"
	@echo "  make service-status  Check persistent service status"
	@echo "  make service-logs    Follow systemd user journal logs"
	@echo "  make toggle-ui       Toggle Companion UI (SUPER+J)"
	@echo "  make ptt             Push-To-Talk voice trigger (SUPER+SPACE)"
	@echo "  make lint            Run ruff linter"
	@echo "  make clean           Remove __pycache__ and .pyc files"
	@echo ""

# ─── Create venv + install dependencies ──────────────────────────────────────
setup:
	python -m venv .venv
	$(PIP) install --upgrade pip
	$(PIP) install -r requirements.txt
	@echo "\nDone. Run 'make dev' to start NyxAI."

# ─── Install dependencies (assumes venv already exists) ───────────────────────
install:
	$(PIP) install -r requirements.txt

# ─── Stop running NyxAI processes & free ports ────────────────────────────────
stop:
	@echo "Stopping any running NyxAI services & processes on ports 19420 & 19421..."
	@systemctl --user stop nyxai-voice nyxai-ui nyxai-core 2>/dev/null || true
	@pkill -f "[d]esktop_app.py" 2>/dev/null || true
	@fuser -k 19420/tcp 2>/dev/null || true
	@fuser -k 19421/tcp 2>/dev/null || true
	@sleep 1
	@echo "All NyxAI processes stopped and ports freed."

# ─── Start development server ──────────────────────────────────────────────────
dev:
	@systemctl --user stop nyxai-core 2>/dev/null || true
	@pkill -f "[d]esktop_app.py" 2>/dev/null || true
	@fuser -k 19420/tcp 2>/dev/null || true
	@sleep 1
	.venv/bin/python -m uvicorn api.app.main:app --reload --reload-dir api --reload-dir core --reload-dir tools --reload-dir safety --reload-dir voice --host 127.0.0.1 --port 19420

# ─── Launch Dedicated Desktop App ──────────────────────────────────────────────
app:
	$(PYTHON) apps/desktop/desktop_app.py --action show --detach

# ─── Run tests ─────────────────────────────────────────────────────────────────
test:
	.venv/bin/pytest api/tests/ tests/ -v --tb=short

test-all: test

# ─── Run tests with coverage ───────────────────────────────────────────────────
test-cov:
	.venv/bin/pytest api/tests/ tests/ -v --tb=short --cov=api --cov=core --cov=voice --cov=tools --cov=safety --cov-report=term-missing

# ─── Evaluation benchmark suite ───────────────────────────────────────────────
evaluate:
	$(PYTHON) evaluation/evaluate.py --mock

# ─── Push-to-talk voice chat CLI ──────────────────────────────────────────────
voice:
	$(PYTHON) scripts/voice_chat.py --mode agent

# ─── Hands-free voice assistant CLI (Hey Nyx / Hey Jarvis) ─────────────────────
voice-hands-free:
	$(PYTHON) scripts/voice_chat.py --mode agent --hands-free

# ─── Voice CLI (companion mode) ───────────────────────────────────────────────
voice-companion:
	$(PYTHON) scripts/voice_chat.py --mode companion

# ─── Companion Web UI ──────────────────────────────────────────────────────────
ui:
	cd apps/companion && npm install && npm run dev

companion-ui: ui

# ─── Persistent Deployment ─────────────────────────────────────────────────────
service-install:
	./scripts/install.sh

service-start:
	./scripts/run.sh start

service-stop:
	./scripts/run.sh stop

service-status:
	./scripts/run.sh status

service-logs:
	./scripts/run.sh logs

toggle-ui:
	./scripts/run.sh toggle

ptt:
	./scripts/run.sh ptt

# ─── Pull recommended Ollama model ────────────────────────────────────────────
pull-model:
	@echo "Pulling qwen2.5:3b — this may take a few minutes..."
	ollama pull qwen2.5:3b
	@echo "Done. Run 'make dev' to start NyxAI."

# ─── Lint ──────────────────────────────────────────────────────────────────────
lint:
	.venv/bin/ruff check . --fix

# ─── Clean compiled files ──────────────────────────────────────────────────────
clean:
	find . -type d -name "__pycache__" -exec rm -rf {} + 2>/dev/null || true
	find . -name "*.pyc" -delete
	find . -name "*.pyo" -delete
	find . -name ".pytest_cache" -exec rm -rf {} + 2>/dev/null || true
	@echo "Cleaned."
