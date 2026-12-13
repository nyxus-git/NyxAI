import React from 'react';
import { CharacterState } from '../types/events';

const ALL_STATES: CharacterState[] = [
  'idle',
  'listening',
  'thinking',
  'speaking',
  'working',
  'waiting',
  'waking',
  'celebrating',
  'error',
];

interface StatePreviewBarProps {
  activeState: CharacterState;
  overrideState: CharacterState | null;
  onSelectOverride: (state: CharacterState | null) => void;
}

/**
 * Dev-only bar (hidden in production builds) allowing manual preview of all 9 character states.
 */
export const StatePreviewBar: React.FC<StatePreviewBarProps> = ({
  activeState,
  overrideState,
  onSelectOverride,
}) => {
  if (!import.meta.env.DEV) {
    return null;
  }

  return (
    <div
      className="border-t border-[#E7DFD6] bg-[#FAF7F4] px-3 py-2"
      aria-label="Dev State Preview Bar"
    >
      <div className="mb-1.5 flex items-center justify-between">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-[#57534E]">
          State Preview (Dev)
        </span>
        {overrideState && (
          <button
            type="button"
            onClick={() => onSelectOverride(null)}
            className="rounded px-1.5 py-0.5 text-[11px] font-medium text-[#92400E] hover:bg-[#FEFCE8]"
          >
            Auto
          </button>
        )}
      </div>
      <div className="flex flex-wrap gap-1">
        {ALL_STATES.map((st) => {
          const isForced = overrideState === st;
          const isLive = overrideState === null && activeState === st;
          return (
            <button
              key={st}
              type="button"
              onClick={() => onSelectOverride(isForced ? null : st)}
              className={`rounded-md border px-2 py-0.5 text-[11px] font-medium capitalize transition-colors ${
                isForced
                  ? 'border-[#F43F5E] bg-[#FB7185] text-white'
                  : isLive
                    ? 'border-[#EAB308] bg-[#FEFCE8] text-[#854D0E]'
                    : 'border-[#E7DFD6] bg-white text-[#57534E] hover:border-[#FB7185] hover:text-[#1C1917]'
              }`}
            >
              {st}
            </button>
          );
        })}
      </div>
    </div>
  );
};

