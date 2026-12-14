import React, { useEffect, useRef } from 'react';
import { TerminalLineEntry } from '../types/events';

interface TerminalViewProps {
  lines: TerminalLineEntry[];
  mode?: 'agent' | 'companion';
}

/**
 * Display-only terminal output panel (sole dark warm-grey surface in the UI).
 * Renders received stdout/stderr lines as plain text; capped at 2,000 lines in store.
 */
export const TerminalView: React.FC<TerminalViewProps> = ({ lines, mode = 'agent' }) => {
  const scrollRef = useRef<HTMLPreElement | null>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [lines]);

  return (
    <div className="nyx-terminal-surface flex h-full min-h-[260px] flex-col">
      <div className="flex items-center justify-between border-b border-white/10 bg-[#1C1917] px-3 py-2 text-[11px] text-[#D6D3D1]">
        <span>Read-only Output Stream</span>
        <span>{lines.length} / 2000 lines</span>
      </div>

      <pre
        ref={scrollRef}
        className="m-0 flex-1 overflow-auto p-3 text-xs leading-relaxed whitespace-pre-wrap break-words"
        aria-label="Terminal output"
      >
        {lines.length === 0 ? (
          <span className="text-[#A8A29E]">
            {mode === 'companion'
              ? 'Switch chat mode to Agent to run commands and record terminal history.'
              : 'Waiting for command output events from NyxAI (history is saved automatically)...'}
          </span>
        ) : (
          lines.map((line) => (
            <span
              key={line.id}
              className={`block ${
                line.stream === 'stderr' ? 'text-[#FDA4AF]' : 'text-[#F5F5F4]'
              }`}
            >
              {line.text}
            </span>
          ))
        )}
      </pre>
    </div>
  );
};

