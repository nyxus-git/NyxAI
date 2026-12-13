import { useCallback, useEffect, useRef } from 'react';
import { VisemeTiming } from '../types/events';
import { LipSyncResult } from './useLipSync';

export interface QueuedAudioItem {
  url: string;
  text: string;
  isBase64Wav?: boolean;
  visemes?: VisemeTiming[];
  onStart?: () => void;
}

interface UseAudioQueueOptions {
  muted: boolean;
  lipSync: LipSyncResult;
  onSpeakingStart: (text: string) => void;
  onQueueEmpty: () => void;
}

function base64ToArrayBuffer(b64: string): ArrayBuffer {
  const clean = b64.includes(',') ? b64.split(',')[1] : b64;
  const binary = window.atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

/**
 * Queues and plays reply audio via Web Audio API, feeding AnalyserNode to useLipSync.
 * Calling stopImmediately() halts playback and clears queued audio within < 150ms.
 */
export function useAudioQueue({
  muted,
  lipSync,
  onSpeakingStart,
  onQueueEmpty,
}: UseAudioQueueOptions) {
  const ctxRef = useRef<AudioContext | null>(null);
  const sourceRef = useRef<AudioBufferSourceNode | null>(null);
  const queueRef = useRef<QueuedAudioItem[]>([]);
  const isPlayingRef = useRef(false);
  const sessionRef = useRef(0);
  const mutedRef = useRef(muted);
  const lipSyncRef = useRef(lipSync);
  const onStartRef = useRef(onSpeakingStart);
  const onEmptyRef = useRef(onQueueEmpty);

  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);
  useEffect(() => {
    lipSyncRef.current = lipSync;
  }, [lipSync]);
  useEffect(() => {
    onStartRef.current = onSpeakingStart;
  }, [onSpeakingStart]);
  useEffect(() => {
    onEmptyRef.current = onQueueEmpty;
  }, [onQueueEmpty]);

  const stopSourceOnly = useCallback(() => {
    if (sourceRef.current) {
      try {
        sourceRef.current.onended = null;
        sourceRef.current.stop();
        sourceRef.current.disconnect();
      } catch {
        // already stopped
      }
      sourceRef.current = null;
    }
    lipSyncRef.current.resetLipSync();
    isPlayingRef.current = false;
  }, []);

  const stopImmediately = useCallback(() => {
    sessionRef.current += 1;
    queueRef.current = [];
    stopSourceOnly();
  }, [stopSourceOnly]);

  const playNext = useCallback(async () => {
    if (isPlayingRef.current) return;

    const next = queueRef.current.shift();
    if (!next) {
      onEmptyRef.current();
      return;
    }

    if (mutedRef.current || !next.url) {
      void playNext();
      return;
    }

    const sessionId = sessionRef.current;
    isPlayingRef.current = true;

    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!ctxRef.current || ctxRef.current.state === 'closed') {
        ctxRef.current = new AudioCtx();
      }
      const ctx = ctxRef.current;
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }

      const arrayBuf = next.isBase64Wav
        ? base64ToArrayBuffer(next.url)
        : await (await fetch(next.url)).arrayBuffer();

      if (sessionRef.current !== sessionId) return;

      const audioBuffer = await ctx.decodeAudioData(arrayBuf);
      if (sessionRef.current !== sessionId) return;

      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      analyser.smoothingTimeConstant = 0.45;

      const source = ctx.createBufferSource();
      source.buffer = audioBuffer;
      source.connect(analyser);
      analyser.connect(ctx.destination);
      sourceRef.current = source;

      source.onended = () => {
        if (sessionRef.current !== sessionId) return;
        sourceRef.current = null;
        isPlayingRef.current = false;
        lipSyncRef.current.resetLipSync();
        if (queueRef.current.length > 0) {
          void playNext();
        } else {
          onEmptyRef.current();
        }
      };

      next.onStart?.();
      onStartRef.current(next.text);
      lipSyncRef.current.attachAnalyser(analyser, next.visemes ?? [], ctx.currentTime, ctx);
      source.start(0);
    } catch (err) {
      console.error('Audio playback failed:', err);
      if (sessionRef.current === sessionId) {
        stopSourceOnly();
        if (queueRef.current.length > 0) {
          void playNext();
        } else {
          onEmptyRef.current();
        }
      }
    }
  }, [stopSourceOnly]);

  const enqueue = useCallback(
    (item: QueuedAudioItem) => {
      if (mutedRef.current || !item.url) {
        onEmptyRef.current();
        return;
      }
      queueRef.current.push(item);
      if (!isPlayingRef.current) {
        void playNext();
      }
    },
    [playNext]
  );

  useEffect(() => {
    if (muted && isPlayingRef.current) {
      stopImmediately();
      onEmptyRef.current();
    }
  }, [muted, stopImmediately]);

  useEffect(() => {
    return () => {
      stopImmediately();
      if (ctxRef.current && ctxRef.current.state !== 'closed') {
        ctxRef.current.close().catch(() => undefined);
      }
    };
  }, [stopImmediately]);

  return {
    enqueue,
    stopImmediately,
    isPlayingRef,
  };
}

