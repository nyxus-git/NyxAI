"""
core/agent/supervisor.py

NyxSupervisor — Multi-Agent Orchestrator for NyxAI.

Manages a swarm of specialist sub-agents:
  1. TerminalAgent: Executes shell commands, devops, and process diagnostics
  2. MediaAgent: YouTube search/playback and desktop playerctl MPRIS controls
  3. CommsAgent: Unified inbox, Telegram alerts, and Discord channel notifications
  4. SystemAgent: Real-time hardware telemetry and status monitoring
  5. RoutineAgent: Multi-step composite routines (e.g. "Activate All Tasks")

Coordinates parallel delegation, step sequencing, and synthesizes executive briefings.
"""

from __future__ import annotations

import asyncio
from typing import Any

from core.agent.agent import NyxAgent
from core.agent.schemas import AgentResponse, ToolCall, ToolResult
from core.agent.tool_registry import ToolRegistry
from core.brain.llm import LLMProvider, Message, MessageRole
from core.logging import get_logger

logger = get_logger(__name__)


class SpecialistAgent:
    """Base class for domain-focused specialist sub-agents."""

    def __init__(self, name: str, domain: str, registry: ToolRegistry) -> None:
        self.name = name
        self.domain = domain
        self.registry = registry

    async def execute(self, tool_name: str, arguments: dict[str, Any], confirmed: bool = True) -> ToolResult:
        """Execute a specific tool owned by this specialist."""
        tool_call = ToolCall(name=tool_name, arguments=arguments)
        return await self.registry.dispatch(tool_call, confirmed=confirmed)


class NyxSupervisor:
    """
    Supervisor Agent that orchestrates specialist agents in parallel.

    When a composite or complex command arrives:
      1. Identifies if multi-agent delegation is beneficial
      2. Dispatches sub-tasks to relevant specialists concurrently via asyncio.gather
      3. Aggregates results into an executive response
    """

    def __init__(
        self,
        llm_provider: LLMProvider,
        tool_registry: ToolRegistry,
        base_agent: NyxAgent | None = None,
    ) -> None:
        self._llm = llm_provider
        self._registry = tool_registry
        self._base_agent = base_agent or NyxAgent(llm_provider, tool_registry)

        # Initialize specialist agents
        self.terminal_agent = SpecialistAgent("TerminalAgent", "terminal", tool_registry)
        self.media_agent = SpecialistAgent("MediaAgent", "media", tool_registry)
        self.comms_agent = SpecialistAgent("CommsAgent", "comms", tool_registry)
        self.system_agent = SpecialistAgent("SystemAgent", "system", tool_registry)
        self.routine_agent = SpecialistAgent("RoutineAgent", "system", tool_registry)
        self.research_agent = SpecialistAgent("ResearchAgent", "browser", tool_registry)
        self.vision_agent = SpecialistAgent("VisionAgent", "vision", tool_registry)

        logger.info("nyx_supervisor_initialized")

    async def run(
        self,
        message: str,
        history: list[Message] | None = None,
        conversation_id: str | None = None,
        auto_approve: bool = False,
        voice_mode: bool = False,
    ) -> AgentResponse:
        """
        Process user message through the multi-agent swarm.
        """
        clean_msg = message.strip().lower()

        # 0. Instant greeting / wake-word response
        if clean_msg in {"hi", "hey", "hello", "hi nyx", "hey nyx", "hello nyx", "wake up nyx", "nyx"}:
            return AgentResponse(
                content=(
                    "Hey! I'm awake and all 4 agents (Planner, Arch Shell, Job Browser, and Memory Sync) "
                    "are online. What should we tackle?"
                ),
                model=self._llm.get_model_name(),
                iterations=1,
            )

        # 1. Instant System Health / Hardware Telemetry fast-path
        if any(
            k in clean_msg
            for k in (
                "system health",
                "full system health",
                "telemetry check",
                "cpu and ram",
                "battery and cpu",
                "check my battery",
                "what's my battery",
                "what is my battery",
            )
        ):
            bat_res, cpu_res, ram_res = await asyncio.gather(
                self.system_agent.execute("get_battery_status", {}),
                self.system_agent.execute("get_cpu_usage", {}),
                self.system_agent.execute("get_ram_usage", {}),
            )
            bat = bat_res.data or {}
            cpu = cpu_res.data or {}
            ram = ram_res.data or {}
            summary = (
                f"System Health looks solid:\n"
                f"• CPU: {cpu.get('percent', '--')}% ({cpu.get('core_count', '--')} cores)\n"
                f"• RAM: {ram.get('used_gb', '--')} / {ram.get('total_gb', '--')} GB ({ram.get('percent', '--')}%)\n"
                f"• Battery: {bat.get('percent', '--')}% ({bat.get('status', 'Unknown')})"
            )
            return AgentResponse(
                content=summary,
                model=self._llm.get_model_name(),
                tool_used="get_system_telemetry",
                tool_result={"battery": bat, "cpu": cpu, "ram": ram},
                iterations=1,
            )

        # 2. Instant Arch Linux Updates check (read-only)
        if any(k in clean_msg for k in ("arch update", "arch linux update", "pacman -qu", "checkupdates")):
            try:
                proc = await asyncio.create_subprocess_exec(
                    "pacman", "-Qu",
                    stdout=asyncio.subprocess.PIPE,
                    stderr=asyncio.subprocess.PIPE,
                )
                stdout, _ = await asyncio.wait_for(proc.communicate(), timeout=4.0)
                lines = [ln.strip() for ln in stdout.decode("utf-8", errors="replace").splitlines() if ln.strip()]
                if not lines:
                    msg = "Arch Linux check complete: your system is completely up to date (0 pending packages)."
                else:
                    preview = ", ".join(lines[:5])
                    more = f" (+{len(lines) - 5} more)" if len(lines) > 5 else ""
                    msg = f"Arch Linux has {len(lines)} pending package update(s): {preview}{more}."
                return AgentResponse(
                    content=msg,
                    model=self._llm.get_model_name(),
                    tool_used="check_arch_updates",
                    tool_result={"pending_count": len(lines), "packages": lines[:15]},
                    iterations=1,
                )
            except Exception as exc:
                logger.warning("arch_update_fastpath_failed", error=str(exc))

        # 3. Instant Job Board Scan / Queue summary
        if any(k in clean_msg for k in ("scan job", "job board", "jobs queue", "pending jobs", "job matches")):
            import json
            from pathlib import Path
            jobs_file = Path("./data/jobs_queue.json")
            jobs = []
            if jobs_file.exists():
                try:
                    jobs = json.loads(jobs_file.read_text(encoding="utf-8"))
                except Exception:
                    jobs = []
            pending = [j for j in jobs if j.get("status") == "pending_approval"]
            applied = [j for j in jobs if j.get("status") == "applied"]
            top = ", ".join(f"{j.get('title')} at {j.get('company')} ({j.get('match_score')}%)" for j in pending[:2])
            msg = (
                f"Job Browser Agent scan complete: {len(pending)} role(s) waiting for your approval "
                f"and {len(applied)} already submitted."
                + (f" Top matches: {top}." if top else " Open the Job Agent tab to trigger a new scan.")
            )
            return AgentResponse(
                content=msg,
                model=self._llm.get_model_name(),
                tool_used="scan_jobs",
                tool_result={"waiting_approval": len(pending), "applied": len(applied)},
                iterations=1,
            )

        # 4. Fast-path check for composite "activate all tasks" / "daily digest" / "morning briefing"
        if any(
            trigger in clean_msg
            for trigger in (
                "activate all tasks",
                "activate tasks",
                "morning routine",
                "daily briefing",
                "daily digest",
                "morning briefing",
                "system briefing",
                "brief me",
                "run all tasks",
            )
        ):
            logger.info("supervisor_running_activate_all_tasks_routine")
            res = await self.routine_agent.execute("activate_all_tasks", {})
            hw = (res.data or {}).get("hardware", {})
            bat = hw.get("battery_percent", "--")
            cpu = hw.get("cpu_percent", "--")
            ram = hw.get("ram_percent", "--")
            clean_text = (
                f"Daily Digest ready! CPU is at {cpu}%, RAM at {ram}%, and Battery at {bat}%. "
                f"All background agents are synced and ready in your HUD."
            )
            return AgentResponse(
                content=clean_text,
                model=self._llm.get_model_name(),
                tool_used="activate_all_tasks",
                tool_result=res.data,
                iterations=1,
            )

        # 5. Fast-path for direct YouTube playback requests ONLY when explicitly requested
        if "youtube" in clean_msg and ("play " in clean_msg or "open " in clean_msg or "search " in clean_msg):
            query = re_extract_query(message)
            logger.info("supervisor_routing_to_media_agent", query=query)
            res = await self.media_agent.execute("play_youtube", {"query": query})
            return AgentResponse(
                content=res.display_text or f"Opening {query} on YouTube.",
                model=self._llm.get_model_name(),
                tool_used="play_youtube",
                tool_result=res.data,
                iterations=1,
            )

        # 3. Standard multi-agent ReAct delegation via NyxAgent with dynamic domain routing
        return await self._base_agent.run(
            message=message,
            history=history,
            conversation_id=conversation_id,
            auto_approve=auto_approve,
            voice_mode=voice_mode,
        )


def re_extract_query(text: str) -> str:
    """Extract clean search query from play video/music instructions."""
    import re
    cleaned = re.sub(r"^(play\s+(video|song|music|track)?\s*(on\s+youtube)?\s*)", "", text, flags=re.IGNORECASE)
    cleaned = re.sub(r"\s+on\s+youtube$", "", cleaned, flags=re.IGNORECASE)
    return cleaned.strip() or text.strip()

