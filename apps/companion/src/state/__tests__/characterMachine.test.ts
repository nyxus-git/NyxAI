import { describe, expect, it } from 'vitest';
import {
  CELEBRATING_DURATION_MS,
  ERROR_DURATION_MS,
  createInitialMachineSnapshot,
  reduceCharacterMachine,
} from '../characterMachine';

describe('characterMachine', () => {
  it('starts in waking while connecting and transitions to idle on open', () => {
    const t0 = 10_000;
    const init = createInitialMachineSnapshot(t0);
    expect(init.characterState).toBe('waking');
    expect(init.stateLabel).toBe('Waking up...');

    const connected = reduceCharacterMachine(init, {
      type: 'ui.event',
      event: { type: 'connection', status: 'open' },
      now: t0 + 50,
    });
    expect(connected.characterState).toBe('idle');
    expect(connected.stateLabel).toBe('Ready');
  });

  it('transitions idle -> listening -> thinking -> speaking -> celebrating (1.2s) -> idle', () => {
    const t0 = 20_000;
    let s = reduceCharacterMachine(createInitialMachineSnapshot(t0), {
      type: 'ui.event',
      event: { type: 'connection', status: 'open' },
      now: t0,
    });

    s = reduceCharacterMachine(s, { type: 'mic.set', open: true, now: t0 + 10 });
    expect(s.characterState).toBe('listening');

    s = reduceCharacterMachine(s, { type: 'input.sent', now: t0 + 20 });
    expect(s.characterState).toBe('thinking');

    s = reduceCharacterMachine(s, { type: 'audio.started', now: t0 + 30 });
    expect(s.characterState).toBe('speaking');

    s = reduceCharacterMachine(s, { type: 'audio.ended', celebrate: true, now: t0 + 40 });
    expect(s.characterState).toBe('celebrating');

    s = reduceCharacterMachine(s, {
      type: 'timer.tick',
      now: t0 + 40 + CELEBRATING_DURATION_MS,
    });
    expect(s.characterState).toBe('idle');
  });

  it('enforces priority order error > waiting > speaking > working > thinking > listening > idle and waking while connecting', () => {
    const t0 = 30_000;
    let s = reduceCharacterMachine(createInitialMachineSnapshot(t0), {
      type: 'ui.event',
      event: { type: 'connection', status: 'open' },
      now: t0,
    });

    // listening < thinking < working < speaking < waiting < error
    s = reduceCharacterMachine(s, { type: 'mic.set', open: true, now: t0 + 1 });
    expect(s.characterState).toBe('listening');

    s = reduceCharacterMachine(s, {
      type: 'ui.event',
      event: { type: 'chat.token', text: 'hi', final: false },
      now: t0 + 2,
    });
    expect(s.characterState).toBe('thinking');

    s = reduceCharacterMachine(s, {
      type: 'ui.event',
      event: { type: 'task.update', id: 't1', title: 'Run git status', status: 'running' },
      now: t0 + 3,
    });
    expect(s.characterState).toBe('working');

    s = reduceCharacterMachine(s, { type: 'audio.started', now: t0 + 4 });
    expect(s.characterState).toBe('speaking');

    // Task running while audio paused -> working -> audio resumes -> speaking
    s = reduceCharacterMachine(s, { type: 'audio.paused_for_task', paused: true, now: t0 + 5 });
    expect(s.characterState).toBe('working');

    s = reduceCharacterMachine(s, { type: 'audio.paused_for_task', paused: false, now: t0 + 6 });
    expect(s.characterState).toBe('speaking');

    // Approval needed overrides speaking & working -> waiting
    s = reduceCharacterMachine(s, {
      type: 'ui.event',
      event: { type: 'approval.request', id: 'ap1', summary: 'Open terminal?' },
      now: t0 + 7,
    });
    expect(s.characterState).toBe('waiting');

    // User approves -> returns to working
    s = reduceCharacterMachine(s, { type: 'approval.resolved', approved: true, now: t0 + 8 });
    expect(s.characterState).toBe('working');

    // Error overrides active working and expires after 2s back to idle
    s = reduceCharacterMachine(s, {
      type: 'ui.event',
      event: { type: 'turn.error', message: 'Boom' },
      now: t0 + 9,
    });
    expect(s.characterState).toBe('error');

    s = reduceCharacterMachine(s, {
      type: 'timer.tick',
      now: t0 + 9 + ERROR_DURATION_MS,
    });
    expect(s.characterState).toBe('idle');
  });

  it('handles connection lost -> error (2s) -> waking -> reconnected -> idle', () => {
    const t0 = 40_000;
    let s = reduceCharacterMachine(createInitialMachineSnapshot(t0), {
      type: 'ui.event',
      event: { type: 'connection', status: 'open' },
      now: t0,
    });
    expect(s.characterState).toBe('idle');

    s = reduceCharacterMachine(s, {
      type: 'ui.event',
      event: { type: 'connection', status: 'closed' },
      now: t0 + 10,
    });
    expect(s.characterState).toBe('error');

    s = reduceCharacterMachine(s, {
      type: 'timer.tick',
      now: t0 + 10 + ERROR_DURATION_MS,
    });
    expect(s.characterState).toBe('waking');

    s = reduceCharacterMachine(s, {
      type: 'ui.event',
      event: { type: 'connection', status: 'open' },
      now: t0 + 3000,
    });
    expect(s.characterState).toBe('idle');
  });

  it('interrupts speaking immediately on Stop or mic activation', () => {
    const t0 = 50_000;
    let s = reduceCharacterMachine(createInitialMachineSnapshot(t0), {
      type: 'ui.event',
      event: { type: 'connection', status: 'open' },
      now: t0,
    });
    s = reduceCharacterMachine(s, { type: 'audio.started', now: t0 + 1 });
    expect(s.characterState).toBe('speaking');

    const interruptedToMic = reduceCharacterMachine(s, {
      type: 'interrupt',
      activateMic: true,
      now: t0 + 2,
    });
    expect(interruptedToMic.characterState).toBe('listening');
    expect(interruptedToMic.audioPlaying).toBe(false);

    const interruptedToIdle = reduceCharacterMachine(s, {
      type: 'interrupt',
      activateMic: false,
      now: t0 + 2,
    });
    expect(interruptedToIdle.characterState).toBe('idle');
    expect(interruptedToIdle.audioPlaying).toBe(false);
  });
});

