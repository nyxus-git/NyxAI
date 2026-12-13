import React, { useEffect, useRef } from 'react';
import { ChatMessage, PendingApproval } from '../types/events';
import { ApprovalCard } from './ApprovalCard';

interface MessageListProps {
  messages: ChatMessage[];
  approvals: PendingApproval[];
  captionsEnabled: boolean;
  isSpeaking: boolean;
  speakingMessageId: string | null;
  onDecideApproval: (approval: PendingApproval, approved: boolean) => void;
}

export const MessageList: React.FC<MessageListProps> = ({
  messages,
  approvals,
  captionsEnabled,
  isSpeaking,
  speakingMessageId,
  onDecideApproval,
}) => {
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, approvals]);

  return (
    <div
      className="flex-1 overflow-y-auto px-4 py-4 space-y-3"
      role="log"
      aria-label="Conversation messages"
    >
      {messages.length === 0 && approvals.length === 0 ? (
        <div className="flex h-full flex-col items-center justify-center text-center px-6 py-10">
          <div className="rounded-full bg-[#FFF1F2] px-3 py-1 text-xs font-semibold text-[#9F1239]">
            NyxAI Companion
          </div>
          <h2 className="mt-3 text-base font-semibold text-[#1C1917]">
            Say hi or ask Nyx to help with a task
          </h2>
          <p className="mt-1 max-w-sm text-xs leading-relaxed text-[#57534E]">
            Supports English, Hindi, Marathi, and Hinglish. Type below or press Mic to
            talk.
          </p>
        </div>
      ) : (
        <>
          {messages.map((msg) => {
            const isUser = msg.sender === 'user';
            const isActiveCaption =
              captionsEnabled &&
              isSpeaking &&
              !isUser &&
              speakingMessageId === msg.id;

            return (
              <div
                key={msg.id}
                className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap break-words transition-all ${
                    isUser
                      ? 'bg-[#FB7185] text-white shadow-xs'
                      : isActiveCaption
                        ? 'border-2 border-[#EAB308] bg-[#FEFCE8] text-[#1C1917] shadow-sm'
                        : 'border border-[#E7DFD6] bg-[#FAF7F4] text-[#1C1917]'
                  }`}
                >
                  {isActiveCaption && (
                    <span className="mb-1 inline-block rounded bg-[#EAB308] px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[#1C1917]">
                      Speaking Caption
                    </span>
                  )}
                  <div>{msg.text}</div>
                  {msg.streaming && (
                    <span
                      className="ml-1 inline-block h-3 w-1.5 animate-pulse rounded-xs bg-[#FB7185] align-middle"
                      aria-hidden="true"
                    />
                  )}
                </div>
                <span className="mt-1 px-1 text-[11px] text-[#57534E]">
                  {isUser ? 'You' : 'Nyx'} · {msg.timestamp}
                </span>
              </div>
            );
          })}

          {approvals.map((approval) => (
            <ApprovalCard
              key={approval.id}
              approval={approval}
              onDecide={onDecideApproval}
            />
          ))}
        </>
      )}
      <div ref={bottomRef} />
    </div>
  );
};

