import { CharacterState, MouthFrame } from '../../types/events';

import posterUrl from './nyx-poster.jpg';
import idleUrl from './nyx-idle.webp';
import listeningUrl from './nyx-listening.webp';
import thinkingUrl from './nyx-thinking.webp';
import speakingUrl from './nyx-speaking.webp';
import speakingClosedUrl from './nyx-speaking-closed.webp';
import speakingHalfUrl from './nyx-speaking-half.webp';
import speakingOpenUrl from './nyx-speaking-open.webp';
import workingUrl from './nyx-working.webp';
import waitingUrl from './nyx-waiting.webp';
import wakingUrl from './nyx-waking.webp';
import celebratingUrl from './nyx-celebrating.webp';
import errorUrl from './nyx-error.webp';

export const CHARACTER_POSTER_URL = posterUrl;

export const CHARACTER_STATE_CLIPS: Record<CharacterState, string> = {
  idle: idleUrl,
  listening: listeningUrl,
  thinking: thinkingUrl,
  speaking: speakingUrl,
  working: workingUrl,
  waiting: waitingUrl,
  waking: wakingUrl,
  celebrating: celebratingUrl,
  error: errorUrl,
};

export const SPEAKING_MOUTH_FRAMES: Record<MouthFrame, string> = {
  closed: speakingClosedUrl,
  half: speakingHalfUrl,
  open: speakingOpenUrl,
};

let preloadStarted = false;

function preloadImage(url: string): Promise<void> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve();
    img.onerror = () => resolve();
    img.src = url;
  });
}

/**
 * Lazy-load character clips in priority order per V2.0 spec:
 * 1) idle + speaking (+ mouth variants) first
 * 2) celebrating + error preloaded before needed
 * 3) remaining clips in background
 */
export function preloadCharacterAssets(reducedMotion: boolean): void {
  if (preloadStarted || reducedMotion || typeof window === 'undefined') return;
  preloadStarted = true;

  const tier1 = [
    CHARACTER_STATE_CLIPS.idle,
    CHARACTER_STATE_CLIPS.speaking,
    SPEAKING_MOUTH_FRAMES.closed,
    SPEAKING_MOUTH_FRAMES.half,
    SPEAKING_MOUTH_FRAMES.open,
  ];
  const tier2 = [CHARACTER_STATE_CLIPS.celebrating, CHARACTER_STATE_CLIPS.error];
  const tier3 = [
    CHARACTER_STATE_CLIPS.listening,
    CHARACTER_STATE_CLIPS.thinking,
    CHARACTER_STATE_CLIPS.working,
    CHARACTER_STATE_CLIPS.waiting,
    CHARACTER_STATE_CLIPS.waking,
  ];

  void Promise.all(tier1.map(preloadImage)).then(() => {
    const scheduleBg = () => {
      void Promise.all(tier2.map(preloadImage)).then(() => {
        void Promise.all(tier3.map(preloadImage));
      });
    };
    if (typeof window.requestIdleCallback === 'function') {
      window.requestIdleCallback(scheduleBg, { timeout: 1500 });
    } else {
      globalThis.setTimeout(scheduleBg, 250);
    }
  });
}
