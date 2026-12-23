import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { adaptBackendPayload } from '../eventAdapter';
import {
  UPDATES_STORAGE_KEY,
  createInitialStoreState,
  reduceStore,
} from '../store';

describe('eventAdapter & store', () => {
  it('maps /voice WS messages and /chat/stream tokens into UiEvents', () => {
    expect(adaptBackendPayload({ type: 'thinking' })).toEqual([
      { type: 'chat.token', text: '', final: false },
    ]);

    expect(adaptBackendPayload({ type: 'transcript', text: 'check git status' })).toEqual([
      { type: 'chat.user', text: 'check git status', source: 'voice' },
    ]);

    expect(adaptBackendPayload({ type: 'token', token: 'Hello ' })).toEqual([
      { type: 'chat.token', text: 'Hello ', final: false },
    ]);

    const doneEvents = adaptBackendPayload({
      type: 'done',
      response: 'Clean working tree',
      conversation_id: 'c-1',
      tool_used: 'execute_terminal_command',
      tool_result: {
        command: 'git status',
        returncode: 0,
        stdout: 'On branch main\nnothing to commit',
        stderr: '',
      },
    });

    expect(doneEvents.some((e) => e.type === 'chat.token' && e.final)).toBe(true);
    expect(doneEvents.filter((e) => e.type === 'task.update')).toMatchObject([
      { title: 'execute terminal command: git status', status: 'success' },
    ]);
  });

  it('maps pending_confirmation tool results into approval.request', () => {
    const events = adaptBackendPayload({
      type: 'done',
      response: 'Open Firefox?',
      tool_used: 'open_application',
      tool_result: {
        status: 'pending_confirmation',
        tool_name: 'open_application',
        arguments: { app: 'firefox' },
      },
    });

    const req = events.find((e) => e.type === 'approval.request');
    expect(req).toBeDefined();
    if (req && req.type === 'approval.request') {
      expect(req.toolName).toBe('open_application');
      expect(req.summary).toBe('Run open_application(app=firefox)?');
    }
  });

  it('ignores unknown event types safely without throwing', () => {
    expect(adaptBackendPayload(null)).toEqual([]);
    expect(adaptBackendPayload({ type: 'future.unknown.event', foo: 123 })).toEqual([]);
    expect(adaptBackendPayload({ no_type: true })).toEqual([]);
  });

  it('deduplicates assistant_text preview and trailing response audio cleanly', () => {
    let store = createInitialStoreState(1000);
    store = reduceStore(store, {
      type: 'ui.event',
      event: { type: 'connection', status: 'open' },
      now: 1001,
    });

    for (const evt of adaptBackendPayload({
      type: 'assistant_text',
      text: 'Battery is at 100%.',
      tool_used: 'get_battery_status',
      tool_result: { percent: 100 },
      conversation_id: 'c-voice',
    })) {
      store = reduceStore(store, { type: 'ui.event', event: evt, now: 1002 });
    }

    for (const evt of adaptBackendPayload({
      type: 'response',
      text: 'Battery is at 100%.',
      audio: 'UklGRg==',
      tool_used: 'get_battery_status',
      tool_result: { percent: 100 },
      conversation_id: 'c-voice',
    })) {
      store = reduceStore(store, { type: 'ui.event', event: evt, now: 1003 });
    }

    expect(store.messages).toHaveLength(1);
    expect(store.messages[0].text).toBe('Battery is at 100%.');
    expect(store.messages[0].streaming).toBe(false);
    expect(store.tasks).toHaveLength(1);
  });

  it('parses confirmation arguments from response text fallback when omitted', () => {
    const events = adaptBackendPayload({
      type: 'response',
      text: "I'd like to execute terminal command for you (command=ls -la), but I need your confirmation first. Click Allow to run it.",
      tool_used: 'execute_terminal_command',
      tool_result: { status: 'pending_confirmation' },
    });

    const req = events.find((e) => e.type === 'approval.request');
    expect(req).toBeDefined();
    if (req && req.type === 'approval.request') {
      expect(req.toolName).toBe('execute_terminal_command');
      expect(req.arguments).toEqual({ command: 'ls -la' });
    }
  });

  it('keeps search and git results as one task row, with output left in the reply', () => {
    const events = adaptBackendPayload({
      type: 'response',
      text: 'Found results',
      tool_used: 'deep_search',
      tool_result: { query: 'nyxai', results: [{ url: 'https://example.com/1' }] },
    });
    expect(events.map((e) => e.type)).toEqual(['chat.token', 'task.update']);
    expect(events[1]).toMatchObject({ title: 'deep search: nyxai', status: 'success' });
  });

  it('keeps an approval card under the message that asked for it', () => {
    let store = createInitialStoreState(1000);
    for (const event of adaptBackendPayload({
      type: 'response',
      text: 'I need your confirmation.',
      tool_used: 'open_application',
      tool_result: { status: 'pending_confirmation', arguments: { application: 'firefox' } },
    })) {
      store = reduceStore(store, { type: 'ui.event', event });
    }
    expect(store.approvals[0].afterMessageId).toBe(store.messages[0].id);
  });

  it('stops the typing cursor on an aborted reply when a new turn starts', () => {
    let store = createInitialStoreState(1000);
    store = reduceStore(store, {
      type: 'ui.event',
      event: { type: 'chat.token', text: 'Half a', final: false },
    });
    store = reduceStore(store, {
      type: 'ui.event',
      event: { type: 'chat.user', text: 'next', source: 'text' },
    });
    expect(store.messages[0].streaming).toBe(false);
  });

  describe('persistent task history', () => {
    const memStore: Record<string, string> = {};
    const origLocalStorage = (globalThis as { localStorage?: unknown }).localStorage;

    beforeEach(() => {
      Object.keys(memStore).forEach((k) => delete memStore[k]);
      Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        value: {
          getItem: (k: string) => memStore[k] ?? null,
          setItem: (k: string, v: string) => {
            memStore[k] = v;
          },
          removeItem: (k: string) => {
            delete memStore[k];
          },
        },
      });
    });

    afterEach(() => {
      if (origLocalStorage === undefined) {
        Reflect.deleteProperty(globalThis, 'localStorage');
      } else {
        Object.defineProperty(globalThis, 'localStorage', {
          configurable: true,
          value: origLocalStorage,
        });
      }
    });

    it('persists tasks across reloads and clears them', () => {
      reduceStore(createInitialStoreState(1000), {
        type: 'ui.event',
        event: { type: 'task.update', id: 't1', title: 'Open Firefox', status: 'success' },
      });
      expect(memStore[UPDATES_STORAGE_KEY]).toBeTruthy();

      const reloaded = createInitialStoreState(2000);
      expect(reloaded.tasks.map((t) => t.title)).toEqual(['Open Firefox']);
      expect(reduceStore(reloaded, { type: 'updates.clear' }).tasks).toHaveLength(0);
      expect(createInitialStoreState(3000).tasks).toHaveLength(0);
    });
  });
});
