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
    expect(
      doneEvents.filter((e) => e.type === 'terminal.line').map((e) => e.text)
    ).toEqual(['$ git status', 'On branch main', 'nothing to commit']);
    expect(doneEvents.some((e) => e.type === 'task.update' && e.status === 'success')).toBe(
      true
    );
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
      expect(req.summary).toBe('Open Firefox?');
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

  it('caps terminal lines in store at 2000 lines', () => {
    let store = createInitialStoreState(1000);
    for (let i = 0; i < 2050; i++) {
      store = reduceStore(store, {
        type: 'ui.event',
        event: { type: 'terminal.line', stream: 'stdout', text: `line-${i}` },
        now: 1000 + i,
      });
    }
    expect(store.terminalLines.length).toBe(2000);
    expect(store.terminalLines[0].text).toBe('line-50');
    expect(store.terminalLines[1999].text).toBe('line-2049');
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

  it('maps web_search, deep_search, read_webpage, and git tools into Browser & Terminal feeds', () => {
    const searchEvents = adaptBackendPayload({
      type: 'response',
      text: 'Opened search',
      tool_used: 'web_search',
      tool_result: {
        query: 'antinatalism philosophy',
        search_url: 'https://duckduckgo.com/?q=antinatalism+philosophy',
        opened: true,
      },
    });
    expect(searchEvents.filter((e) => e.type === 'browser.update')).toEqual([
      {
        type: 'browser.update',
        action: 'web_search',
        title: 'antinatalism philosophy',
        url: 'https://duckduckgo.com/?q=antinatalism+philosophy',
      },
    ]);

    const deepEvents = adaptBackendPayload({
      type: 'response',
      text: 'Found results',
      tool_used: 'deep_search',
      tool_result: {
        query: 'nyxai',
        heading: 'NyxAI Overview',
        source_url: 'https://example.com/overview',
        results: [
          { title: 'Result One', url: 'https://example.com/1' },
          { title: 'Result Two', url: 'https://example.com/2' },
        ],
      },
    });
    const browserUpdates = deepEvents.filter((e) => e.type === 'browser.update');
    expect(browserUpdates).toHaveLength(3);
    if (browserUpdates[1].type === 'browser.update') {
      expect(browserUpdates[1].url).toBe('https://example.com/1');
    }

    const gitEvents = adaptBackendPayload({
      type: 'done',
      response: 'Working tree status',
      tool_used: 'git_status',
      tool_result: {
        display_text: 'On branch main\nM README.md',
      },
    });
    expect(gitEvents.filter((e) => e.type === 'terminal.line').map((e) => e.text)).toEqual([
      '$ git status',
      'On branch main',
      'M README.md',
    ]);
  });

  describe('persistent updates history', () => {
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

    it('persists tasks, terminal lines, and browser history across reloads and clears per tab', () => {
      let store = createInitialStoreState(1000);
      store = reduceStore(store, {
        type: 'ui.event',
        event: { type: 'terminal.line', stream: 'stdout', text: '$ ls' },
        now: 1001,
      });
      store = reduceStore(store, {
        type: 'ui.event',
        event: {
          type: 'browser.update',
          action: 'web_search',
          title: 'Python 3.14',
          url: 'https://python.org',
        },
        now: 1002,
      });

      expect(memStore[UPDATES_STORAGE_KEY]).toBeTruthy();

      const reloaded = createInitialStoreState(2000);
      expect(reloaded.terminalLines.map((l) => l.text)).toEqual(['$ ls']);
      expect(reloaded.browserFeed.map((b) => b.url)).toEqual(['https://python.org']);

      const clearedTerm = reduceStore(reloaded, { type: 'updates.clear', scope: 'terminal' });
      expect(clearedTerm.terminalLines).toHaveLength(0);
      expect(clearedTerm.browserFeed).toHaveLength(1);

      const reloadedAfterClear = createInitialStoreState(3000);
      expect(reloadedAfterClear.terminalLines).toHaveLength(0);
      expect(reloadedAfterClear.browserFeed).toHaveLength(1);
    });
  });
});

