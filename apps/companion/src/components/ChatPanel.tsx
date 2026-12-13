import React from 'react';
import { MessageSquare, X } from 'lucide-react';
import {
  CharacterState,
  ChatMessage,
  PendingApproval,
} from '../types/events';
import { ChatInput } from './ChatInput';
import { MessageList } from './MessageList';

interface ChatPanelProps {
  messages: ChatMessage[];
  approvals: PendingApproval[];
  characterState: CharacterState;
  captionsEnabled: boolean;
  speakingMessageId: string | null;
  mode: 'agent' | 'companion';
  errorBanner: string | null;
  isRecording: boolean;
  voiceSessionActive: boolean;
  showUpdatesToggle: boolean;
  updatesOpenMobile: boolean;
  onToggleUpdatesMobile: () => void;
  onSetMode: (mode: 'agent' | 'companion') => void;
  onClearError: () => void;
  onSendText: (text: string) => void;
  onToggleVoiceSession: () => void;
  onStop: () => void;
  onDecideApproval: (approval: PendingApproval, approved: boolean) => void;
  onInputFocusChange?: (focused: boolean) => void;
}

export const ChatPanel: React.FC<ChatPanelProps> = ({
  messages,
  approvals,
  characterState,
  captionsEnabled,
  speakingMessageId,
  mode,
  errorBanner,
  isRecording,
  voiceSessionActive,
  updatesOpenMobile,
  onToggleUpdatesMobile,
  onSetMode,
  onClearError,
  onSendText,
  onToggleVoiceSession,
  onStop,
  onDecideApproval,
  onInputFocusChange,
}) => {
  return (
    <section
      className="nyx-panel nyx-chat-col"
      aria-label="Chat with Nyx"
    >
      {/* Top Chat Header */}
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E7DFD6] px-4 py-3">
        <div className="flex items-center gap-2">
          <MessageSquare className="h-4 w-4 text-[#FB7185]" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-[#1C1917]">Conversation</h2>
        </div>

        <div className="flex items-center gap-2">
          <div
            className="inline-flex rounded-xl border border-[#E7DFD6] bg-[#FAF7F4] p-0.5"
            role="group"
            aria-label="Assistant mode"
          >
            <button
              type="button"
              onClick={() => onSetMode('agent')}
              aria-pressed={mode === 'agent'}
              className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
                mode === 'agent'
                  ? 'bg-white text-[#1C1917] shadow-2xs'
                  : 'text-[#57534E] hover:text-[#1C1917]'
              }`}
            >
              Agent
            </button>
            <button
              type="button"
              onClick={() => onSetMode('companion')}
              aria-pressed={mode === 'companion'}
              className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
                mode === 'companion'
                  ? 'bg-white text-[#1C1917] shadow-2xs'
                  : 'text-[#57534E] hover:text-[#1C1917]'
              }`}
            >
              Companion
            </button>
          </div>

          <button
            type="button"
            onClick={onToggleUpdatesMobile}
            aria-expanded={updatesOpenMobile}
            className="nyx-updates-mobile-toggle items-center gap-1 rounded-xl border border-[#E7DFD6] bg-[#FAF7F4] px-2.5 py-1 text-xs font-semibold text-[#1C1917] hover:border-[#FB7185]"
          >
            <span>{updatesOpenMobile ? 'Hide Updates' : 'Live Updates'}</span>
          </button>
        </div>
      </header>

      {/* Non-intrusive Error Banner */}
      {errorBanner && (
        <div
          className="flex items-center justify-between gap-2 border-b border-[#FECDD3] bg-[#FFF1F2] px-4 py-2 text-xs text-[#9F1239]"
          role="alert"
        >
          <span className="min-w-0 truncate">{errorBanner}</span>
          <button
            type="button"
            onClick={onClearError}
            aria-label="Dismiss error"
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-medium hover:bg-[#FFE4E6]"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Dismiss</span>
          </button>
        </div>
      )}

      <MessageList
        messages={messages}
        approvals={approvals}
        captionsEnabled={captionsEnabled}
        isSpeaking={characterState === 'speaking'}
        speakingMessageId={speakingMessageId}
        onDecideApproval={onDecideApproval}
      />

      <ChatInput
        characterState={characterState}
        isRecording={isRecording}
        voiceSessionActive={voiceSessionActive}
        onSendText={onSendText}
        onToggleVoiceSession={onToggleVoiceSession}
        onStop={onStop}
        onInputFocusChange={onInputFocusChange}
      />
    </section>
  );
};

