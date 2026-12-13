import { useCallback, useEffect, useRef, useState } from 'react';
import { MouthFrame, VisemeShape, VisemeTiming } from '../types/events';

const SILENCE_THRESHOLD = 0.06;
const SILENCE_CLOSE_MS = 120;
const RMS_GAIN = 3.2;
const SMOOTH_ALPHA = 0.35;

export function mapMouthToFrame(mouth: number): MouthFrame {
  if (mouth < 0.14) return 'closed';
  if (mouth < 0.48) return 'half';
  return 'open';
}

function normalizeVisemeShape(raw?: string): VisemeShape {
  if (!raw) return 'Rest';
  const v = raw.toLowerCase();
  if (v === 'closed' || v === 'm' || v === 'b' || v === 'p') return 'Closed';
  if (v === 'slight' || v === 'e') return 'E';
  if (v === 'i') return 'I';
  if (v === 'o') return 'O';
  if (v === 'u') return 'U';
  if (v === 'open' || v === 'wide' || v === 'a') return 'A';
  return 'Rest';
}

export interface LipSyncResult {
  mouth: number;
  mouthFrame: MouthFrame;
  visemeShape: VisemeShape;
  attachAnalyser: (
    analyser: AnalyserNode | null,
    visemes?: VisemeTiming[],
    startTimeSec?: number,
    audioCtx?: AudioContext | null
  ) => void;
  resetLipSync: () => void;
}

/**
 * Renderer-agnostic lip-sync hook (V2.0 Section 7):
 * - Method 1 (required): Web Audio AnalyserNode RMS volume -> mouth = clamp(RMS * 3.2, 0, 1)
 * - Method 2 (optional): blends viseme timing data when supplied, never blocks on it
 * - Closes mouth after 120ms of silence and pauses rAF when the tab is hidden
 */
export function useLipSync(audio?: HTMLAudioElement | null): LipSyncResult {
  const [mouth, setMouth] = useState(0);
  const [visemeShape, setVisemeShape] = useState<VisemeShape>('Rest');

  const analyserRef = useRef<AnalyserNode | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const visemesRef = useRef<VisemeTiming[]>([]);
  const startTimeRef = useRef<number>(0);
  const rafRef = useRef<number | null>(null);
  const smoothRef = useRef<number>(0);
  const silenceSinceRef = useRef<number | null>(null);

  const resetLipSync = useCallback(() => {
    analyserRef.current = null;
    audioCtxRef.current = null;
    visemesRef.current = [];
    smoothRef.current = 0;
    silenceSinceRef.current = null;
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    setMouth(0);
    setVisemeShape('Rest');
  }, []);

  const startLoop = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    const analyser = analyserRef.current;
    if (!analyser) return;

    const data = new Uint8Array(analyser.frequencyBinCount);
    let visemeIdx = 0;

    const tick = () => {
      const currentAnalyser = analyserRef.current;
      if (!currentAnalyser) return;

      if (typeof document !== 'undefined' && document.hidden) {
        rafRef.current = requestAnimationFrame(tick);
        return;
      }

      currentAnalyser.getByteTimeDomainData(data);
      let sum = 0;
      for (let i = 0; i < data.length; i++) {
        const d = (data[i] - 128) / 128;
        sum += d * d;
      }
      const rms = Math.sqrt(sum / data.length);
      let target = Math.min(1, Math.max(0, rms * RMS_GAIN));

      let nextShape: VisemeShape = target < SILENCE_THRESHOLD ? 'Closed' : 'A';
      const visemes = visemesRef.current;
      if (visemes.length > 0 && audioCtxRef.current) {
        const elapsed = Math.max(0, audioCtxRef.current.currentTime - startTimeRef.current);
        while (
          visemeIdx + 1 < visemes.length &&
          visemes[visemeIdx + 1].time_seconds <= elapsed
        ) {
          visemeIdx += 1;
        }
        const frame = visemes[visemeIdx];
        target = Math.min(1, Math.max(0, frame.mouth_open * 0.55 + target * 0.55));
        nextShape = frame.shape
          ? frame.shape
          : normalizeVisemeShape(frame.viseme);
      }

      const now = performance.now();
      if (target < SILENCE_THRESHOLD) {
        if (silenceSinceRef.current === null) {
          silenceSinceRef.current = now;
        }
        if (now - silenceSinceRef.current >= SILENCE_CLOSE_MS) {
          smoothRef.current = 0;
          setMouth(0);
          setVisemeShape('Closed');
          rafRef.current = requestAnimationFrame(tick);
          return;
        }
      } else {
        silenceSinceRef.current = null;
      }

      smoothRef.current += (target - smoothRef.current) * SMOOTH_ALPHA;
      setMouth(smoothRef.current);
      setVisemeShape(smoothRef.current < SILENCE_THRESHOLD ? 'Closed' : nextShape);
      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
  }, []);

  const attachAnalyser = useCallback(
    (
      analyser: AnalyserNode | null,
      visemes: VisemeTiming[] = [],
      startTimeSec = 0,
      audioCtx: AudioContext | null = null
    ) => {
      if (!analyser) {
        resetLipSync();
        return;
      }
      analyserRef.current = analyser;
      audioCtxRef.current = audioCtx;
      visemesRef.current = visemes;
      startTimeRef.current = startTimeSec;
      silenceSinceRef.current = null;
      startLoop();
    },
    [resetLipSync, startLoop]
  );

  // Support direct HTMLAudioElement attachment per V2.0 Section 7 contract
  useEffect(() => {
    if (!audio) return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    const src = ctx.createMediaElementSource(audio);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    src.connect(analyser);
    analyser.connect(ctx.destination);
    attachAnalyser(analyser, [], ctx.currentTime, ctx);

    return () => {
      resetLipSync();
      try {
        src.disconnect();
        analyser.disconnect();
      } catch {
        // ignore cleanup errors
      }
      ctx.close().catch(() => undefined);
    };
  }, [audio, attachAnalyser, resetLipSync]);

  useEffect(() => resetLipSync, [resetLipSync]);

  return {
    mouth,
    mouthFrame: mapMouthToFrame(mouth),
    visemeShape,
    attachAnalyser,
    resetLipSync,
  };
}

