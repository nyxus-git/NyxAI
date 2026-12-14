import { useCallback, useEffect, useRef, useState } from 'react';
import { encodeWav16kBase64 } from '../utils/wavRecorder';

const WORKLET_CODE = `
class NyxMicCaptureProcessor extends AudioWorkletProcessor {
  process(inputs) {
    const input = inputs[0];
    if (input && input[0] && input[0].length > 0) {
      this.port.postMessage(new Float32Array(input[0]));
    }
    return true;
  }
}
registerProcessor('nyx-mic-capture', NyxMicCaptureProcessor);
`;

interface UseMicOptions {
  onBeforeStart?: () => void;
  onAudioCaptured: (base64Wav: string) => void;
  onListeningChange: (open: boolean) => void;
  onMicError: (message: string) => void;
  onEmptyCapture?: () => void;
}

export function useMic({
  onBeforeStart,
  onAudioCaptured,
  onListeningChange,
  onMicError,
  onEmptyCapture,
}: UseMicOptions) {
  const [isRecording, setIsRecording] = useState(false);

  const isRecordingRef = useRef(false);
  const streamRef = useRef<MediaStream | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const workletRef = useRef<AudioWorkletNode | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const gainRef = useRef<GainNode | null>(null);
  const chunksRef = useRef<Float32Array[]>([]);
  const sampleRateRef = useRef(48000);
  const maxSpeechRmsRef = useRef(0);
  const speechFramesRef = useRef(0);

  const onAudioCapturedRef = useRef(onAudioCaptured);
  const onListeningChangeRef = useRef(onListeningChange);
  const onMicErrorRef = useRef(onMicError);
  const onEmptyCaptureRef = useRef(onEmptyCapture);

  useEffect(() => {
    onAudioCapturedRef.current = onAudioCaptured;
  }, [onAudioCaptured]);
  useEffect(() => {
    onListeningChangeRef.current = onListeningChange;
  }, [onListeningChange]);
  useEffect(() => {
    onMicErrorRef.current = onMicError;
  }, [onMicError]);
  useEffect(() => {
    onEmptyCaptureRef.current = onEmptyCapture;
  }, [onEmptyCapture]);

  const teardown = useCallback(() => {
    if (workletRef.current) {
      try {
        workletRef.current.disconnect();
      } catch {
        // ignore
      }
      workletRef.current = null;
    }
    if (processorRef.current) {
      try {
        processorRef.current.disconnect();
      } catch {
        // ignore
      }
      processorRef.current = null;
    }
    if (sourceRef.current) {
      try {
        sourceRef.current.disconnect();
      } catch {
        // ignore
      }
      sourceRef.current = null;
    }
    if (gainRef.current) {
      try {
        gainRef.current.disconnect();
      } catch {
        // ignore
      }
      gainRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (ctxRef.current && ctxRef.current.state !== 'closed') {
      ctxRef.current.close().catch(() => undefined);
    }
    ctxRef.current = null;
  }, []);

  const cancelMic = useCallback(() => {
    isRecordingRef.current = false;
    setIsRecording(false);
    chunksRef.current = [];
    teardown();
    onListeningChangeRef.current(false);
  }, [teardown]);

  const stopAndSend = useCallback(() => {
    if (!isRecordingRef.current) return;
    isRecordingRef.current = false;
    setIsRecording(false);

    const chunks = chunksRef.current;
    chunksRef.current = [];
    const rate = sampleRateRef.current;
    const maxSpeechRms = maxSpeechRmsRef.current;
    const speechFrames = speechFramesRef.current;
    maxSpeechRmsRef.current = 0;
    speechFramesRef.current = 0;
    teardown();
    onListeningChangeRef.current(false);

    if (chunks.length === 0) {
      onEmptyCaptureRef.current?.();
      return;
    }
    const encoded = encodeWav16kBase64(chunks, rate);
    if (
      encoded.durationSec < 0.25 ||
      encoded.peak < 0.012 ||
      (speechFrames > 0 && maxSpeechRms < 0.008)
    ) {
      if (onEmptyCaptureRef.current) {
        onEmptyCaptureRef.current();
      } else {
        onMicErrorRef.current('No speech detected. Hold or speak clearly into the mic.');
      }
      return;
    }
    onAudioCapturedRef.current(encoded.base64);
  }, [teardown]);

  const startMic = useCallback(async () => {
    if (isRecordingRef.current) return;

    onBeforeStart?.();

    if (!navigator.mediaDevices?.getUserMedia) {
      onMicErrorRef.current('Microphone capture is not supported in this browser.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      streamRef.current = stream;

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }
      ctxRef.current = ctx;
      sampleRateRef.current = ctx.sampleRate;
      chunksRef.current = [];
      maxSpeechRmsRef.current = 0;
      speechFramesRef.current = 0;

      const source = ctx.createMediaStreamSource(stream);
      sourceRef.current = source;

      const muteGain = ctx.createGain();
      muteGain.gain.value = 0;
      gainRef.current = muteGain;

      // Adaptive VAD state: requires sustained RMS energy to avoid triggering on clicks/fan noise
      let noiseFloor = 0.004;
      let speechStreakAt: number | null = null;
      let hadSpeech = false;
      let speechStartedAt = 0;
      let silenceStartedAt: number | null = null;
      const startedAt = performance.now();

      const handleChunk = (samples: Float32Array) => {
        if (!isRecordingRef.current) return;
        chunksRef.current.push(samples);
        if (!hadSpeech && chunksRef.current.length > 10) {
          chunksRef.current.shift();
        }

        let sumSq = 0;
        let peak = 0;
        for (let i = 0; i < samples.length; i++) {
          const v = samples[i];
          sumSq += v * v;
          const abs = Math.abs(v);
          if (abs > peak) peak = abs;
        }
        const rms = Math.sqrt(sumSq / Math.max(samples.length, 1));

        const now = performance.now();
        if (now - startedAt < 120) return;

        if (!hadSpeech && rms < noiseFloor * 1.6) {
          noiseFloor = noiseFloor * 0.94 + rms * 0.06;
        } else if (!hadSpeech && rms < noiseFloor) {
          noiseFloor = rms;
        }

        const speechThresh = Math.max(0.01, Math.min(0.036, noiseFloor * 2.5));
        const silenceThresh = Math.max(0.0055, Math.min(0.022, noiseFloor * 1.6));
        const isActiveSpeech = rms > speechThresh || (rms > speechThresh * 0.8 && peak > 0.045);

        if (isActiveSpeech) {
          silenceStartedAt = null;
          if (rms > maxSpeechRmsRef.current) {
            maxSpeechRmsRef.current = rms;
          }
          speechFramesRef.current += 1;
          if (speechStreakAt === null) {
            speechStreakAt = now;
          } else if (!hadSpeech && now - speechStreakAt >= 90) {
            hadSpeech = true;
            speechStartedAt = now;
          }
          if (hadSpeech && now - speechStartedAt > 12_000) {
            stopAndSend();
          }
        } else if (hadSpeech && rms > silenceThresh) {
          silenceStartedAt = null;
          if (now - speechStartedAt > 12_000) {
            stopAndSend();
          }
        } else {
          speechStreakAt = null;
          if (hadSpeech && now - speechStartedAt > 420) {
            if (silenceStartedAt === null) {
              silenceStartedAt = now;
            } else if (now - silenceStartedAt > 780) {
              stopAndSend();
            }
          }
        }
      };

      // Prefer AudioWorkletNode where supported; fall back cleanly to ScriptProcessorNode (e.g. Qt WebEngine)
      let workletAttached = false;
      if (ctx.audioWorklet && typeof Blob !== 'undefined') {
        const blobUrl = URL.createObjectURL(
          new Blob([WORKLET_CODE], { type: 'application/javascript' })
        );
        try {
          await ctx.audioWorklet.addModule(blobUrl);
          const worklet = new AudioWorkletNode(ctx, 'nyx-mic-capture');
          worklet.port.onmessage = (e) => {
            if (e.data instanceof Float32Array) {
              handleChunk(e.data);
            }
          };
          source.connect(worklet);
          worklet.connect(muteGain);
          muteGain.connect(ctx.destination);
          workletRef.current = worklet;
          workletAttached = true;
        } catch {
          workletAttached = false;
        } finally {
          URL.revokeObjectURL(blobUrl);
        }
      }

      if (!workletAttached) {
        const processor = ctx.createScriptProcessor(4096, 1, 1);
        processor.onaudioprocess = (e) => {
          handleChunk(new Float32Array(e.inputBuffer.getChannelData(0)));
        };
        source.connect(processor);
        processor.connect(muteGain);
        muteGain.connect(ctx.destination);
        processorRef.current = processor;
      }

      isRecordingRef.current = true;
      setIsRecording(true);
      onListeningChangeRef.current(true);
    } catch (err) {
      teardown();
      isRecordingRef.current = false;
      setIsRecording(false);
      onListeningChangeRef.current(false);
      onMicErrorRef.current(
        err instanceof Error ? `Microphone error: ${err.message}` : 'Could not access microphone.'
      );
    }
  }, [onBeforeStart, stopAndSend, teardown]);

  const toggleMic = useCallback(() => {
    if (isRecordingRef.current) {
      stopAndSend();
    } else {
      void startMic();
    }
  }, [startMic, stopAndSend]);

  useEffect(() => cancelMic, [cancelMic]);

  return {
    isRecording,
    startMic,
    stopAndSend,
    cancelMic,
    toggleMic,
  };
}
