import React, { useState } from 'react';
import { Mic, MicOff, Send, Square } from 'lucide-react';
import { CharacterState } from '../types/events';

interface ChatInputProps {
  characterState: CharacterState;
  isRecording: boolean;
  voiceSessionActive: boolean;
  onSendText: (text: string) => void;
  onToggleVoiceSession: () => void;
  onStop: () => void;
  onInputFocusChange?: (focused: boolean) => void;
}

export const ChatInput: React.FC<ChatInputProps> = ({
  characterState,
  isRecording,
  voiceSessionActive,
  onSendText,
  onToggleVoiceSession,
  onStop,
  onInputFocusChange,
}) => {
  const [draft, setDraft] = useState('');
  const isBusy =
    characterState === 'speaking' ||
    characterState === 'thinking' ||
    characterState === 'working';

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed) return;
    setDraft('');
    onSendText(trimmed);
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="border-t border-[#E7DFD6] bg-white p-3"
    >
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor="nyx-chat-input" className="sr-only">
          Message Nyx
        </label>
        <input
          id="nyx-chat-input"
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onFocus={() => onInputFocusChange?.(true)}
          onBlur={() => onInputFocusChange?.(false)}
          placeholder="Message Nyx..."
          className="min-w-[140px] flex-1 rounded-xl border border-[#E7DFD6] bg-[#FAF7F4] px-3.5 py-2 text-sm text-[#1C1917] placeholder:text-[#57534E]/70"
        />

        <button
          type="button"
          onClick={onToggleVoiceSession}
          aria-pressed={voiceSessionActive}
          className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
            voiceSessionActive
              ? 'border-[#F43F5E] bg-[#FB7185] text-white'
              : 'border-[#E7DFD6] bg-[#FAF7F4] text-[#1C1917] hover:border-[#FB7185] hover:bg-[#FFF1F2]'
          }`}
        >
          {voiceSessionActive ? (
            <>
              <MicOff className="h-4 w-4" aria-hidden="true" />
              <span>{isRecording ? 'Stop Voice' : 'End Voice'}</span>
            </>
          ) : (
            <>
              <Mic className="h-4 w-4 text-[#F43F5E]" aria-hidden="true" />
              <span>Voice</span>
            </>
          )}
        </button>

        {isBusy && (
          <button
            type="button"
            onClick={onStop}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#FECDD3] bg-[#FFF1F2] px-3 py-2 text-xs font-semibold text-[#9F1239] hover:bg-[#FFE4E6]"
          >
            <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
            <span>Stop</span>
          </button>
        )}

        <button
          type="submit"
          disabled={!draft.trim()}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#FB7185] px-4 py-2 text-xs font-semibold text-white hover:bg-[#F43F5E] disabled:opacity-45"
        >
          <Send className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Send</span>
        </button>
      </div>
    </form>
  );
};
