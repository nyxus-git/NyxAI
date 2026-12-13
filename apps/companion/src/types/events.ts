/**
 * Frontend-facing UI types and event contracts for NyxAI V2.0.
 * The frontend consumes normalized UiEvent frames mapped by eventAdapter.ts
 * and sends only user intent (text/audio, approval decisions, stop interrupts).
 */

export type CharacterState =
  | 'idle'
  | 'listening'
  | 'thinking'
  | 'speaking'
  | 'working'
  | 'waiting'
  | 'waking'
  | 'celebrating'
  | 'error';

export type MouthFrame = 'closed' | 'half' | 'open';

export type VisemeShape = 'Rest' | 'A' | 'E' | 'I' | 'O' | 'U' | 'Closed';

export interface VisemeTiming {
  time_seconds: number;
  mouth_open: number;
  viseme?: string;
  shape?: VisemeShape;
}

export type UiEvent =
  | { type: 'connection'; status: 'connecting' | 'open' | 'closed' }
  | {
      type: 'chat.token';
      text: string;
      final: boolean;
      conversation_id?: string | null;
      message_id?: string;
    }
  | {
      type: 'chat.user';
      text: string;
      source?: 'text' | 'voice';
    }
  | {
      type: 'audio.play';
      url: string;
      text: string;
      visemes?: VisemeTiming[];
      emotion?: string;
      isBase64Wav?: boolean;
    }
  | {
      type: 'task.update';
      id: string;
      title: string;
      status: 'queued' | 'running' | 'success' | 'failed';
    }
  | { type: 'terminal.line'; stream: 'stdout' | 'stderr'; text: string }
  | { type: 'browser.update'; action: string; title: string; url?: string }
  | {
      type: 'approval.request';
      id: string;
      summary: string;
      toolName?: string;
      arguments?: Record<string, unknown>;
    }
  | { type: 'turn.error'; message: string };

export interface ChatMessage {
  id: string;
  sender: 'user' | 'assistant';
  text: string;
  timestamp: string;
  streaming?: boolean;
  audioUrl?: string | null;
  visemes?: VisemeTiming[];
}

export interface TaskEntry {
  id: string;
  title: string;
  status: 'queued' | 'running' | 'success' | 'failed';
  updatedAt: string;
}

export interface TerminalLineEntry {
  id: string;
  stream: 'stdout' | 'stderr';
  text: string;
  timestamp: string;
}

export interface BrowserEntry {
  id: string;
  action: string;
  title: string;
  url?: string;
  timestamp: string;
}

export interface PendingApproval {
  id: string;
  summary: string;
  toolName?: string;
  arguments?: Record<string, unknown>;
  status: 'pending' | 'approved' | 'rejected' | 'submitting';
}

export type UpdatesTab = 'tasks' | 'terminal' | 'browser';

export interface CharacterRendererProps {
  state: CharacterState;
  mouth: number;
  mouthFrame: MouthFrame;
  visemeShape: VisemeShape;
  reducedMotion: boolean;
  posterUrl: string;
  stateLabel: string;
}

