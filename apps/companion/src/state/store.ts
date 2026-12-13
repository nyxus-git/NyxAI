import {
  BrowserEntry,
  ChatMessage,
  PendingApproval,
  TaskEntry,
  TerminalLineEntry,
  UiEvent,
  UpdatesTab,
} from '../types/events';
import {
  CharacterMachineSnapshot,
  MachineAction,
  createInitialMachineSnapshot,
  reduceCharacterMachine,
} from './characterMachine';

const MAX_MESSAGES = 200;
const MAX_TASKS = 200;
const MAX_TERMINAL_LINES = 2000;
const MAX_BROWSER_ITEMS = 200;

export interface CompanionUiState {
  machine: CharacterMachineSnapshot;
  messages: ChatMessage[];
  tasks: TaskEntry[];
  terminalLines: TerminalLineEntry[];
  browserFeed: BrowserEntry[];
  approvals: PendingApproval[];
  activeTab: UpdatesTab;
  muted: boolean;
  captionsEnabled: boolean;
  speakingMessageId: string | null;
  conversationId: string | null;
  errorBanner: string | null;
  mode: 'agent' | 'companion';
}

export type StoreAction =
  | { type: 'machine'; action: MachineAction }
  | { type: 'ui.event'; event: UiEvent; now?: number }
  | { type: 'tab.set'; tab: UpdatesTab }
  | { type: 'muted.toggle' }
  | { type: 'captions.toggle' }
  | { type: 'mode.set'; mode: 'agent' | 'companion' }
  | { type: 'speakingMessage.set'; id: string | null }
  | { type: 'approval.status'; id: string; status: PendingApproval['status'] }
  | { type: 'error.clear' }
  | { type: 'session.clear' };

function timeLabel(): string {
  return new Date().toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function makeId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export function createInitialStoreState(now = Date.now()): CompanionUiState {
  return {
    machine: createInitialMachineSnapshot(now),
    messages: [],
    tasks: [],
    terminalLines: [],
    browserFeed: [],
    approvals: [],
    activeTab: 'tasks',
    muted: false,
    captionsEnabled: true,
    speakingMessageId: null,
    conversationId: null,
    errorBanner: null,
    mode: 'agent',
  };
}

export function reduceStore(state: CompanionUiState, action: StoreAction): CompanionUiState {
  switch (action.type) {
    case 'machine': {
      return {
        ...state,
        machine: reduceCharacterMachine(state.machine, action.action),
      };
    }

    case 'tab.set':
      return { ...state, activeTab: action.tab };

    case 'muted.toggle':
      return { ...state, muted: !state.muted };

    case 'captions.toggle':
      return { ...state, captionsEnabled: !state.captionsEnabled };

    case 'mode.set':
      return { ...state, mode: action.mode };

    case 'speakingMessage.set':
      return { ...state, speakingMessageId: action.id };

    case 'error.clear':
      return { ...state, errorBanner: null };

    case 'session.clear':
      return {
        ...state,
        messages: [],
        tasks: [],
        terminalLines: [],
        browserFeed: [],
        approvals: [],
        speakingMessageId: null,
        conversationId: null,
        errorBanner: null,
      };

    case 'approval.status': {
      return {
        ...state,
        approvals: state.approvals.map((item) =>
          item.id === action.id ? { ...item, status: action.status } : item
        ),
      };
    }

    case 'ui.event': {
      const evt = action.event;
      const nextMachine = reduceCharacterMachine(state.machine, {
        type: 'ui.event',
        event: evt,
        now: action.now,
      });

      switch (evt.type) {
        case 'connection': {
          return {
            ...state,
            machine: nextMachine,
            errorBanner: evt.status === 'open' ? null : state.errorBanner,
          };
        }

        case 'chat.user': {
          const msg: ChatMessage = {
            id: makeId('u'),
            sender: 'user',
            text: evt.text,
            timestamp: timeLabel(),
          };
          return {
            ...state,
            machine: nextMachine,
            errorBanner: null,
            messages: [...state.messages.slice(-(MAX_MESSAGES - 1)), msg],
          };
        }

        case 'chat.token': {
          const nextConvId = evt.conversation_id ?? state.conversationId;
          if (!evt.text && !evt.final) {
            return {
              ...state,
              machine: nextMachine,
              conversationId: nextConvId,
            };
          }

          const messages = [...state.messages];
          const last = messages[messages.length - 1];
          const shouldAppendToStreaming =
            last && last.sender === 'assistant' && last.streaming === true;

          if (shouldAppendToStreaming) {
            const updatedText = evt.final
              ? evt.text || last.text
              : `${last.text}${evt.text}`;
            messages[messages.length - 1] = {
              ...last,
              text: updatedText,
              streaming: !evt.final,
            };
          } else if (evt.text) {
            messages.push({
              id: evt.message_id || makeId('a'),
              sender: 'assistant',
              text: evt.text,
              timestamp: timeLabel(),
              streaming: !evt.final,
            });
          }

          return {
            ...state,
            machine: nextMachine,
            conversationId: nextConvId,
            messages: messages.slice(-MAX_MESSAGES),
          };
        }

        case 'audio.play': {
          const messages = [...state.messages];
          let speakingId = state.speakingMessageId;
          for (let i = messages.length - 1; i >= 0; i--) {
            if (messages[i].sender === 'assistant') {
              messages[i] = {
                ...messages[i],
                audioUrl: evt.url,
                visemes: evt.visemes,
              };
              speakingId = messages[i].id;
              break;
            }
          }
          return {
            ...state,
            machine: nextMachine,
            messages,
            speakingMessageId: speakingId,
          };
        }

        case 'task.update': {
          const idx = state.tasks.findIndex((t) => t.id === evt.id);
          const entry: TaskEntry = {
            id: evt.id,
            title: evt.title,
            status: evt.status,
            updatedAt: timeLabel(),
          };
          const nextTasks =
            idx >= 0
              ? state.tasks.map((t, i) => (i === idx ? entry : t))
              : [...state.tasks.slice(-(MAX_TASKS - 1)), entry];
          return {
            ...state,
            machine: nextMachine,
            tasks: nextTasks,
          };
        }

        case 'terminal.line': {
          const line: TerminalLineEntry = {
            id: makeId('term'),
            stream: evt.stream,
            text: evt.text,
            timestamp: timeLabel(),
          };
          const nextLines = [...state.terminalLines, line];
          const capped =
            nextLines.length > MAX_TERMINAL_LINES
              ? nextLines.slice(nextLines.length - MAX_TERMINAL_LINES)
              : nextLines;
          return {
            ...state,
            machine: nextMachine,
            terminalLines: capped,
          };
        }

        case 'browser.update': {
          const entry: BrowserEntry = {
            id: makeId('br'),
            action: evt.action,
            title: evt.title,
            url: evt.url,
            timestamp: timeLabel(),
          };
          return {
            ...state,
            machine: nextMachine,
            browserFeed: [...state.browserFeed.slice(-(MAX_BROWSER_ITEMS - 1)), entry],
          };
        }

        case 'approval.request': {
          const exists = state.approvals.some((a) => a.id === evt.id);
          const item: PendingApproval = {
            id: evt.id,
            summary: evt.summary,
            toolName: evt.toolName,
            arguments: evt.arguments,
            status: 'pending',
          };
          return {
            ...state,
            machine: nextMachine,
            approvals: exists ? state.approvals : [...state.approvals, item],
          };
        }

        case 'turn.error': {
          return {
            ...state,
            machine: nextMachine,
            errorBanner: evt.message,
          };
        }

        default:
          return state;
      }
    }
  }
}

