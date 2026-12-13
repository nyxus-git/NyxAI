import React, { useEffect, useRef, useState } from 'react';
import {
  CHARACTER_STATE_CLIPS,
  SPEAKING_MOUTH_FRAMES,
} from '../assets/characters';
import { CharacterRendererProps, CharacterState, MouthFrame } from '../types/events';

const ONE_SHOT_STATES = new Set<CharacterState>(['waking', 'celebrating', 'error']);
const MOUTH_KEYS: MouthFrame[] = ['closed', 'half', 'open'];

interface LayerState {
  currentSrc: string;
  prevSrc: string | null;
  currentVisible: boolean;
}

/**
 * V1 animated WebP renderer:
 * - Instant poster fallback on load and for prefers-reduced-motion
 * - 150ms cross-fade on state changes without self-canceling effect cleanups
 * - Pre-mounted 3-frame mouth layers (closed / half / open) during speaking for zero-flicker lip-sync
 */
export const CharacterPlayerWebP: React.FC<CharacterRendererProps> = ({
  state,
  mouthFrame,
  reducedMotion,
  posterUrl,
  stateLabel,
}) => {
  const isSpeakingLive = state === 'speaking' && !reducedMotion;

  const targetSrc = reducedMotion
    ? posterUrl
    : isSpeakingLive
      ? SPEAKING_MOUTH_FRAMES.closed
      : CHARACTER_STATE_CLIPS[state] || posterUrl;

  const [layer, setLayer] = useState<LayerState>(() => ({
    currentSrc: targetSrc || posterUrl,
    prevSrc: null,
    currentVisible: true,
  }));
  const currentSrcRef = useRef<string>(layer.currentSrc);
  const [oneShotKey, setOneShotKey] = useState(0);

  useEffect(() => {
    if (ONE_SHOT_STATES.has(state)) {
      setOneShotKey((k) => k + 1);
    }
  }, [state]);

  useEffect(() => {
    const previous = currentSrcRef.current;
    if (targetSrc === previous) return;

    currentSrcRef.current = targetSrc;

    if (reducedMotion || isSpeakingLive) {
      setLayer({
        currentSrc: targetSrc,
        prevSrc: null,
        currentVisible: true,
      });
      return;
    }

    setLayer({
      currentSrc: targetSrc,
      prevSrc: previous,
      currentVisible: false,
    });

    const raf = requestAnimationFrame(() => {
      setLayer((curr) =>
        curr.currentSrc === targetSrc ? { ...curr, currentVisible: true } : curr
      );
    });
    const timer = globalThis.setTimeout(() => {
      setLayer((curr) =>
        curr.currentSrc === targetSrc ? { ...curr, prevSrc: null, currentVisible: true } : curr
      );
    }, 170);

    return () => {
      cancelAnimationFrame(raf);
      globalThis.clearTimeout(timer);
    };
  }, [targetSrc, isSpeakingLive, reducedMotion]);

  const handleImgError = (e: React.SyntheticEvent<HTMLImageElement>) => {
    const img = e.currentTarget;
    if (img.dataset.fallbackApplied) return;
    img.dataset.fallbackApplied = '1';
    img.src = posterUrl;
  };

  const activeKey = ONE_SHOT_STATES.has(state) ? `${state}-${oneShotKey}` : 'active-layer';

  return (
    <>
      <img
        src={posterUrl}
        alt=""
        aria-hidden="true"
        className="nyx-character-layer"
        style={{ opacity: 1, transition: 'none' }}
      />

      {isSpeakingLive ? (
        MOUTH_KEYS.map((frameKey) => (
          <img
            key={`mouth-${frameKey}`}
            src={SPEAKING_MOUTH_FRAMES[frameKey]}
            alt={frameKey === mouthFrame ? `Nyx character (${stateLabel})` : ''}
            aria-hidden={frameKey !== mouthFrame}
            onError={handleImgError}
            className="nyx-character-layer"
            style={{
              opacity: mouthFrame === frameKey ? 1 : 0,
              transition: 'none',
            }}
          />
        ))
      ) : (
        <>
          {layer.prevSrc && (
            <img
              src={layer.prevSrc}
              alt=""
              aria-hidden="true"
              onError={handleImgError}
              className="nyx-character-layer"
              style={{ opacity: layer.currentVisible ? 0 : 1 }}
            />
          )}
          <img
            key={activeKey}
            src={layer.currentSrc}
            alt={`Nyx character (${stateLabel})`}
            onError={handleImgError}
            className="nyx-character-layer"
            style={{ opacity: layer.currentVisible ? 1 : 0 }}
          />
        </>
      )}
    </>
  );
};
