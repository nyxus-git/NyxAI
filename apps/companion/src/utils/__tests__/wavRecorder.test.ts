import { describe, expect, it } from 'vitest';
import { downsampleTo16k, encodeWav16kBase64 } from '../wavRecorder';

describe('wavRecorder downsampling & encoding', () => {
  it('downsamples integer 48kHz AudioWorklet 128-sample chunks cleanly to 16kHz', () => {
    const chunks: Float32Array[] = [];
    // 0.5s at 48kHz = 24000 samples across 128-sample AudioWorklet frames
    let idx = 0;
    while (idx < 24000) {
      const len = Math.min(128, 24000 - idx);
      const frame = new Float32Array(len);
      for (let i = 0; i < len; i++) {
        frame[i] = 0.25 * Math.sin((2 * Math.PI * 300 * (idx + i)) / 48000);
      }
      chunks.push(frame);
      idx += len;
    }

    const down = downsampleTo16k(chunks, 48000);
    expect(down.length).toBe(8000);
    expect(Math.max(...Array.from(down, (v) => Math.abs(v)))).toBeGreaterThan(0.2);
  });

  it('downsamples fractional 44.1kHz audio smoothly to 16kHz without dropping level', () => {
    const chunk = new Float32Array(44100);
    for (let i = 0; i < chunk.length; i++) {
      chunk[i] = 0.4 * Math.sin((2 * Math.PI * 250 * i) / 44100);
    }
    const down = downsampleTo16k([chunk], 44100);
    expect(down.length).toBe(16000);
    const maxAmp = Math.max(...Array.from(down, (v) => Math.abs(v)));
    expect(maxAmp).toBeGreaterThan(0.35);
    expect(maxAmp).toBeLessThanOrEqual(0.42);
  });

  it('encodes valid 16kHz mono PCM RIFF WAV base64 with duration and peak', () => {
    const frame = new Float32Array(24000);
    for (let i = 0; i < frame.length; i++) {
      frame[i] = 0.5 * Math.sin((2 * Math.PI * 220 * i) / 48000);
    }
    const { base64, durationSec, peak } = encodeWav16kBase64([frame], 48000);
    expect(durationSec).toBeCloseTo(0.5, 2);
    expect(peak).toBeGreaterThan(0.45);

    const bin = globalThis.atob(base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    const view = new DataView(bytes.buffer);
    expect(String.fromCharCode(...bytes.subarray(0, 4))).toBe('RIFF');
    expect(String.fromCharCode(...bytes.subarray(8, 12))).toBe('WAVE');
    expect(view.getUint16(22, true)).toBe(1);
    expect(view.getUint32(24, true)).toBe(16000);
  });
});
