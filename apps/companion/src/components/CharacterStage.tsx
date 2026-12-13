import React, { useEffect, useState } from 'react';
import { Captions, Mic, MicOff, Send, Square, Volume2, VolumeX } from 'lucide-react';
import {
  CHARACTER_POSTER_URL,
  preloadCharacterAssets,
} from '../assets/characters';
import { CharacterState, MouthFrame, VisemeShape } from '../types/events';
import { CharacterPlayerWebP } from './CharacterPlayerWebP';
import { ConnectionBadge } from './ConnectionBadge';
import { StatePreviewBar } from './StatePreviewBar';

interface CharacterStageProps {
  characterState: CharacterState;
  stateLabel: string;
  ariaStatus: string;
  connectionStatus: 'connecting' | 'open' | 'closed';
  mouth: number;
  mouthFrame: MouthFrame;
  visemeShape: VisemeShape;
  isRecording: boolean;
  voiceSessionActive: boolean;
  muted: boolean;
  captionsEnabled: boolean;
  keyboardOpen: boolean;
  devOverride: CharacterState | null;
  onToggleVoiceSession: () => void;
  onSendMicNow: () => void;
  onStop: () => void;
  onToggleMute: () => void;
  onToggleCaptions: () => void;
  onSelectDevOverride: (state: CharacterState | null) => void;
}

export const CharacterStage: React.FC<CharacterStageProps> = ({
  characterState,
  stateLabel,
  ariaStatus,
  connectionStatus,
  mouth,
  mouthFrame,
  visemeShape,
  isRecording,
  voiceSessionActive,
  muted,
  captionsEnabled,
  keyboardOpen,
  devOverride,
  onToggleVoiceSession,
  onSendMicNow,
  onStop,
  onToggleMute,
  onToggleCaptions,
  onSelectDevOverride,
}) => {
  const [reducedMotion, setReducedMotion] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setReducedMotion(mq.matches);
    setReducedMotion(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    preloadCharacterAssets(reducedMotion);
  }, [reducedMotion]);

  const canInterrupt =
    characterState === 'speaking' ||
    characterState === 'thinking' ||
    characterState === 'working';

  const circularMobile = characterState === 'speaking' || keyboardOpen;

  return (
    <aside
      className={`nyx-panel nyx-stage-col ${circularMobile ? 'is-circular-mobile' : ''}`}
      aria-label="Nyx Character Stage"
    >
      {/* Animated Character Stage (white surface blends cleanly with Figure 1) */}
      <div className="nyx-character-viewport">
        <CharacterPlayerWebP
          state={characterState}
          mouth={mouth}
          mouthFrame={mouthFrame}
          visemeShape={visemeShape}
          reducedMotion={reducedMotion}
          posterUrl={CHARACTER_POSTER_URL}
          stateLabel={stateLabel}
        />
      </div>

      {/* Identity, State Label, Accessibility Status & Stage Controls */}
      <div className="flex min-w-0 flex-1 flex-col gap-2.5 border-t border-[#E7DFD6] bg-white p-3.5 max-[1099px]:border-t-0 max-[1099px]:p-0">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <h1 className="text-base font-semibold tracking-tight text-[#1C1917]">
                Nyx
              </h1>
              <span className="rounded-full bg-[#FFF1F2] px-2 py-0.5 text-[11px] font-medium text-[#9F1239]">
                {stateLabel}
              </span>
              {voiceSessionActive && (
                <span className="rounded-full border border-[#FDE047] bg-[#FEFCE8] px-2 py-0.5 text-[10px] font-semibold text-[#854D0E]">
                  2-Way Voice
                </span>
              )}
            </div>
            <p className="sr-only" aria-live="polite" aria-atomic="true">
              {ariaStatus}
            </p>
          </div>
          <ConnectionBadge status={connectionStatus} />
        </div>

        {/* Stage Controls (keyboard reachable with visible text labels) */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={onToggleVoiceSession}
            aria-pressed={voiceSessionActive}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors ${
              voiceSessionActive
                ? 'border-[#F43F5E] bg-[#FB7185] text-white'
                : 'border-[#E7DFD6] bg-[#FAF7F4] text-[#1C1917] hover:border-[#FB7185] hover:bg-[#FFF1F2]'
            }`}
          >
            {voiceSessionActive ? (
              <>
                <MicOff className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Stop Voice</span>
              </>
            ) : (
              <>
                <Mic className="h-3.5 w-3.5 text-[#F43F5E]" aria-hidden="true" />
                <span>Start Voice</span>
              </>
            )}
          </button>

          {isRecording && (
            <button
              type="button"
              onClick={onSendMicNow}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#FDE047] bg-[#FEFCE8] px-2.5 py-1.5 text-xs font-semibold text-[#854D0E] hover:bg-[#FEF08A]"
            >
              <Send className="h-3 w-3" aria-hidden="true" />
              <span>Answer Now</span>
            </button>
          )}

          {canInterrupt && (
            <button
              type="button"
              onClick={onStop}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#FECDD3] bg-[#FFF1F2] px-3 py-1.5 text-xs font-semibold text-[#9F1239] hover:bg-[#FFE4E6]"
            >
              <Square className="h-3 w-3 fill-current" aria-hidden="true" />
              <span>Stop</span>
            </button>
          )}

          <button
            type="button"
            onClick={onToggleMute}
            aria-pressed={muted}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition-colors ${
              muted
                ? 'border-[#FDE047] bg-[#FEFCE8] text-[#854D0E]'
                : 'border-[#E7DFD6] bg-white text-[#57534E] hover:border-[#EAB308] hover:text-[#1C1917]'
            }`}
          >
            {muted ? (
              <>
                <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Muted</span>
              </>
            ) : (
              <>
                <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Sound On</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onToggleCaptions}
            aria-pressed={captionsEnabled}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition-colors ${
              captionsEnabled
                ? 'border-[#EAB308] bg-[#FEFCE8] text-[#854D0E]'
                : 'border-[#E7DFD6] bg-white text-[#57534E] hover:border-[#EAB308] hover:text-[#1C1917]'
            }`}
          >
            <Captions className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{captionsEnabled ? 'Captions On' : 'Captions Off'}</span>
          </button>
        </div>
      </div>

      {/* Dev-only 9-state preview bar */}
      <StatePreviewBar
        activeState={characterState}
        overrideState={devOverride}
        onSelectOverride={onSelectDevOverride}
      />
    </aside>
  );
};
