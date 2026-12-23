"""
core/memory/commands.py

Deterministic "remember / what do you know / forget" commands.

Handled without the LLM so the assistant can never claim to have saved
something it did not save, or recall something that was never stored.
"""

from __future__ import annotations

import re
from typing import Any

_PREFIX = r"^(?:hey |hi )?(?:nyx[, ]+)?(?:please )?(?:can you )?"
_REMEMBER = re.compile(_PREFIX + r"remember(?: that|:)? +(?!when\b|the time\b|me\?)(.{3,}?)[.!]*$", re.I)
_RECALL = re.compile(_PREFIX + r"what do you (?:know|remember) about me[?.! ]*$", re.I)
_FORGET = re.compile(_PREFIX + r"forget (?:that |about )?(.{3,}?)[.!]*$", re.I)


async def handle_memory_command(message: str, memory: Any) -> str | None:
    """Run a memory command and return the reply, or None if it is not one."""
    text = message.strip()

    if _RECALL.match(text):
        items = await memory.long_term.get_all()
        if not items:
            return "You haven't asked me to remember anything yet. Say \"remember that ...\"."
        return "Here's what you've asked me to remember:\n" + "\n".join(f"- {m['content']}" for m in items)

    match = _REMEMBER.match(text)
    if match and not text.endswith("?"):
        fact = match.group(1)
        await memory.add_long_term_memory(fact, source="conversation")
        return f"Got it, I'll remember: {fact}"

    match = _FORGET.match(text)
    if match:
        needle = match.group(1).lower()
        hits = [m for m in await memory.long_term.get_all() if needle in m["content"].lower()]
        if not hits:
            return None  # e.g. "forget about it" — ordinary conversation
        if len(hits) > 1:
            return "More than one memory matches. Which one?\n" + "\n".join(f"- {m['content']}" for m in hits)
        await memory.delete_long_term_memory(hits[0]["id"])
        return f"Forgotten: {hits[0]['content']}"

    return None
