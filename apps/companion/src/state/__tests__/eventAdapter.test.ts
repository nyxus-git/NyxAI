import { describe, expect, it } from 'vitest';
import { adaptBackendPayload } from '../eventAdapter';
import { createInitialStoreState, reduceStore } from '../store';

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
});

