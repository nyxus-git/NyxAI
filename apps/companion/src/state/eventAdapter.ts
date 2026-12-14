import { UiEvent, VisemeTiming } from '../types/events';

const KNOWN_UI_EVENT_TYPES = new Set([
  'connection',
  'chat.user',
  'chat.token',
  'audio.play',
  'task.update',
  'terminal.line',
  'browser.update',
  'approval.request',
  'turn.error',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function normalizeVisemes(raw: unknown): VisemeTiming[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: VisemeTiming[] = [];
  for (const item of raw) {
    if (!isRecord(item)) continue;
    const time = typeof item.time_seconds === 'number' ? item.time_seconds : 0;
    const mouthOpen = typeof item.mouth_open === 'number' ? item.mouth_open : 0;
    out.push({
      time_seconds: time,
      mouth_open: mouthOpen,
      viseme: typeof item.viseme === 'string' ? item.viseme : undefined,
      shape: typeof item.shape === 'string' ? (item.shape as VisemeTiming['shape']) : undefined,
    });
  }
  return out.length > 0 ? out : undefined;
}

function parseArgsFromText(text: string): Record<string, unknown> {
  if (!text) return {};
  const match = /\(([^()]*=[^()]*)\)/.exec(text);
  if (!match) return {};
  const inner = match[1].trim();
  const parsed: Record<string, unknown> = {};
  const pairRe = /([a-zA-Z_][a-zA-Z0-9_]*)=(.+?)(?:,\s*(?=[a-zA-Z_][a-zA-Z0-9_]*=)|$)/g;
  let m: RegExpExecArray | null;
  while ((m = pairRe.exec(inner)) !== null) {
    const key = m[1].trim();
    const val = m[2].trim();
    if (key && val) {
      parsed[key] = val;
    }
  }
  return parsed;
}

/**
 * Extracts display-only Tasks / Terminal / Browser / Approval UiEvents
 * from backend tool execution results (without altering any backend code).
 */
export function adaptToolResultEvents(
  toolUsed: string | null | undefined,
  toolResult: Record<string, unknown> | null | undefined,
  responseText = ''
): UiEvent[] {
  const events: UiEvent[] = [];
  if (!toolUsed && !toolResult) return events;

  const toolName = toolUsed || asString(toolResult?.tool_name) || 'task';
  const resultObj = isRecord(toolResult) ? toolResult : {};

  if (resultObj.status === 'pending_confirmation') {
    const pendingTool = asString(resultObj.tool_name, toolName);
    const rawArgs = isRecord(resultObj.arguments) ? resultObj.arguments : {};
    const args = Object.keys(rawArgs).length > 0 ? rawArgs : parseArgsFromText(responseText);
    const argSummary =
      Object.keys(args).length > 0
        ? `${pendingTool}(${Object.entries(args)
            .map(([k, v]) => `${k}=${String(v)}`)
            .join(', ')})`
        : pendingTool;
    events.push({
      type: 'approval.request',
      id: `approval-${pendingTool}-${Date.now()}`,
      summary: responseText || `Approve running ${argSummary}?`,
      toolName: pendingTool,
      arguments: args,
    });
    return events;
  }

  const taskId = `task-${toolName}-${Date.now()}`;
  const hasError =
    Boolean(resultObj.error) ||
    (typeof resultObj.returncode === 'number' && resultObj.returncode !== 0);

  if (
    toolName === 'execute_terminal_command' ||
    toolName.startsWith('git_') ||
    typeof resultObj.command === 'string' ||
    typeof resultObj.stdout === 'string' ||
    typeof resultObj.stderr === 'string' ||
    typeof resultObj.diff === 'string'
  ) {
    const cmd = asString(resultObj.command) || (toolName.startsWith('git_') ? toolName.replace(/_/g, ' ') : '');
    if (cmd) {
      events.push({ type: 'terminal.line', stream: 'stdout', text: `$ ${cmd}` });
    }
    let emittedOutput = false;
    const emitMultiline = (text: string, stream: 'stdout' | 'stderr') => {
      if (!text) return;
      emittedOutput = true;
      for (const line of text.split('\n')) {
        events.push({ type: 'terminal.line', stream, text: line });
      }
    };

    emitMultiline(asString(resultObj.stdout), 'stdout');
    emitMultiline(asString(resultObj.output), 'stdout');
    emitMultiline(asString(resultObj.diff), 'stdout');

    if (Array.isArray(resultObj.commits)) {
      for (const commit of resultObj.commits) {
        emittedOutput = true;
        if (typeof commit === 'string') {
          events.push({ type: 'terminal.line', stream: 'stdout', text: commit });
        } else if (isRecord(commit)) {
          const hash = asString(commit.hash) || asString(commit.sha);
          const msg = asString(commit.message) || asString(commit.subject);
          const line = [hash.slice(0, 7), msg].filter(Boolean).join(' ');
          if (line) {
            events.push({ type: 'terminal.line', stream: 'stdout', text: line });
          }
        }
      }
    }

    emitMultiline(asString(resultObj.stderr), 'stderr');
    emitMultiline(asString(resultObj.error), 'stderr');

    if (!emittedOutput && typeof resultObj.display_text === 'string') {
      emitMultiline(resultObj.display_text, hasError ? 'stderr' : 'stdout');
    }

    events.push({
      type: 'task.update',
      id: taskId,
      title: asString(resultObj.command)
        ? `Terminal: ${asString(resultObj.command)}`
        : toolName.startsWith('git_')
          ? `Git: ${toolName.replace(/^git_/, '').replace(/_/g, ' ')}`
          : `Tool: ${toolName}`,
      status: hasError ? 'failed' : 'success',
    });
    return events;
  }

  if (
    toolName === 'open_url' ||
    toolName === 'web_search' ||
    toolName === 'duckduckgo_search' ||
    toolName === 'deep_search' ||
    toolName === 'read_webpage' ||
    toolName === 'summarize_webpage' ||
    typeof resultObj.url === 'string' ||
    typeof resultObj.search_url === 'string' ||
    typeof resultObj.source_url === 'string'
  ) {
    const primaryUrl =
      asString(resultObj.url) ||
      asString(resultObj.search_url) ||
      asString(resultObj.source_url);
    const title =
      asString(resultObj.heading) ||
      asString(resultObj.title) ||
      asString(resultObj.query) ||
      primaryUrl ||
      responseText ||
      toolName;
    events.push({
      type: 'browser.update',
      action: toolName,
      title,
      url: primaryUrl || undefined,
    });

    if (Array.isArray(resultObj.results)) {
      for (const item of resultObj.results.slice(0, 6)) {
        if (!isRecord(item)) continue;
        const rUrl = asString(item.url);
        const rTitle = asString(item.title) || asString(item.snippet) || rUrl;
        if (!rTitle && !rUrl) continue;
        events.push({
          type: 'browser.update',
          action: `${toolName}_result`,
          title: rTitle,
          url: rUrl || undefined,
        });
      }
    }

    events.push({
      type: 'task.update',
      id: taskId,
      title: `Browser: ${title}`,
      status: hasError ? 'failed' : 'success',
    });
    return events;
  }

  if (toolName) {
    events.push({
      type: 'task.update',
      id: taskId,
      title: toolName.replace(/_/g, ' '),
      status: hasError ? 'failed' : 'success',
    });
  }

  return events;
}

/**
 * Normalizes any incoming WebSocket / NDJSON / REST payload from the existing
 * NyxAI backend (or native UiEvent payloads) into typed UiEvent objects.
 * Unknown event types are ignored safely and return an empty array.
 */
export function adaptBackendPayload(raw: unknown): UiEvent[] {
  if (!isRecord(raw) || typeof raw.type !== 'string') {
    return [];
  }

  // Pass-through for native V2.0 UiEvent payloads
  if (KNOWN_UI_EVENT_TYPES.has(raw.type)) {
    return [raw as unknown as UiEvent];
  }

  switch (raw.type) {
    case 'pong':
      return [];

    case 'idle':
      return [{ type: 'chat.token', text: '', final: true }];

    case 'thinking':
      return [{ type: 'chat.token', text: '', final: false }];

    case 'transcript': {
      const text = asString(raw.text).trim();
      return text ? [{ type: 'chat.user', text, source: 'voice' }] : [];
    }

    case 'assistant_text': {
      const text = asString(raw.text);
      if (!text) return [];
      // Emit preview as non-final so the trailing `response` event finalizes the same bubble
      // and attaches audio + tool updates without duplicating messages or task rows.
      return [
        {
          type: 'chat.token',
          text,
          final: false,
          conversation_id: asString(raw.conversation_id) || null,
        },
      ];
    }

    case 'response': {
      const text = asString(raw.text);
      const audio = asString(raw.audio);
      const events: UiEvent[] = [];
      if (text) {
        events.push({
          type: 'chat.token',
          text,
          final: true,
          conversation_id: asString(raw.conversation_id) || null,
        });
      }
      events.push(
        ...adaptToolResultEvents(
          asString(raw.tool_used) || null,
          isRecord(raw.tool_result) ? raw.tool_result : null,
          text
        )
      );
      if (audio) {
        events.push({
          type: 'audio.play',
          url: audio,
          text,
          visemes: normalizeVisemes(raw.visemes),
          emotion: asString(raw.emotion) || undefined,
          isBase64Wav: true,
        });
      }
      return events;
    }

    case 'speaking':
      return [];

    case 'token': {
      const token = asString(raw.token);
      return token ? [{ type: 'chat.token', text: token, final: false }] : [];
    }

    case 'done': {
      const text = asString(raw.response);
      const events: UiEvent[] = [
        {
          type: 'chat.token',
          text,
          final: true,
          conversation_id: asString(raw.conversation_id) || null,
        },
      ];
      events.push(
        ...adaptToolResultEvents(
          asString(raw.tool_used) || null,
          isRecord(raw.tool_result) ? raw.tool_result : null,
          text
        )
      );
      return events;
    }

    case 'error': {
      return [{ type: 'turn.error', message: asString(raw.message, 'An error occurred.') }];
    }

    default:
      // Unknown event types are ignored safely
      return [];
  }
}

