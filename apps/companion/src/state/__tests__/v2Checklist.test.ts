import { describe, expect, it } from 'vitest';
import {
  CHARACTER_POSTER_URL,
  CHARACTER_STATE_CLIPS,
  SPEAKING_MOUTH_FRAMES,
} from '../../assets/characters';
import { mapMouthToFrame } from '../../hooks/useLipSync';
import { STATE_ARIA_LABELS, STATE_LABELS } from '../characterMachine';
import { createInitialStoreState, reduceStore } from '../store';
import { CharacterState } from '../../types/events';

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

describe('V2.0 store, lip-sync mapping, and character assets manifest', () => {
  it('provides non-empty visible and aria-live labels for all 9 states', () => {
    for (const st of ALL_STATES) {
      expect(STATE_LABELS[st].trim().length).toBeGreaterThan(0);
      expect(STATE_ARIA_LABELS[st].trim().length).toBeGreaterThan(0);
    }
  });

  it('registers poster, all 9 state clips, and all 3 speaking mouth frames', () => {
    expect(CHARACTER_POSTER_URL).toContain('nyx-poster');
    for (const st of ALL_STATES) {
      expect(CHARACTER_STATE_CLIPS[st]).toContain(`nyx-${st}`);
    }
    expect(SPEAKING_MOUTH_FRAMES.closed).toContain('nyx-speaking-closed');
    expect(SPEAKING_MOUTH_FRAMES.half).toContain('nyx-speaking-half');
    expect(SPEAKING_MOUTH_FRAMES.open).toContain('nyx-speaking-open');
  });

  it('maps lip-sync RMS mouth values to closed / half / open frames', () => {
    expect(mapMouthToFrame(0)).toBe('closed');
    expect(mapMouthToFrame(0.1)).toBe('closed');
    expect(mapMouthToFrame(0.25)).toBe('half');
    expect(mapMouthToFrame(0.65)).toBe('open');
    expect(mapMouthToFrame(1)).toBe('open');
  });

  it('streams chat tokens into a single assistant bubble and finalizes cleanly', () => {
    let store = createInitialStoreState(1000);
    store = reduceStore(store, {
      type: 'ui.event',
      event: { type: 'connection', status: 'open' },
      now: 1001,
    });
    store = reduceStore(store, {
      type: 'ui.event',
      event: { type: 'chat.user', text: 'Hello Nyx' },
      now: 1002,
    });
    expect(store.machine.characterState).toBe('thinking');

    store = reduceStore(store, {
      type: 'ui.event',
      event: { type: 'chat.token', text: 'Hi ', final: false },
      now: 1003,
    });
    store = reduceStore(store, {
      type: 'ui.event',
      event: { type: 'chat.token', text: 'there!', final: false },
      now: 1004,
    });
    expect(store.messages).toHaveLength(2);
    expect(store.messages[1].text).toBe('Hi there!');
    expect(store.messages[1].streaming).toBe(true);

    store = reduceStore(store, {
      type: 'ui.event',
      event: { type: 'chat.token', text: 'Hi there!', final: true, conversation_id: 'c1' },
      now: 1005,
    });
    expect(store.messages[1].streaming).toBe(false);
    expect(store.conversationId).toBe('c1');
    expect(store.machine.characterState).toBe('idle');
  });
});
