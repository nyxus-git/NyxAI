import { CharacterState, UiEvent } from '../types/events';

export const CELEBRATING_DURATION_MS = 1200;
export const ERROR_DURATION_MS = 2000;

export const STATE_LABELS: Record<CharacterState, string> = {
  idle: 'Ready',
  listening: 'Listening...',
  thinking: 'Thinking...',
  speaking: 'Speaking...',
  working: 'Working on your task...',
  waiting: 'Waiting for your input...',
  waking: 'Waking up...',
  celebrating: 'Done!',
  error: 'Something went wrong',
};

export const STATE_ARIA_LABELS: Record<CharacterState, string> = {
  idle: 'Nyx is ready',
  listening: 'Nyx is listening',
  thinking: 'Nyx is thinking',
  speaking: 'Nyx is speaking',
  working: 'Nyx is working on your task',
  waiting: 'Nyx is waiting for your approval',
  waking: 'Nyx is connecting',
  celebrating: 'Nyx completed the task',
  error: 'Nyx encountered an error',
};

export interface CharacterMachineSnapshot {
  characterState: CharacterState;
  stateLabel: string;
  ariaStatus: string;
  connectionStatus: 'connecting' | 'open' | 'closed';
  micOpen: boolean;
  thinking: boolean;
  audioPlaying: boolean;
  audioPausedForTask: boolean;
  working: boolean;
  waitingApproval: boolean;
  celebratingUntil: number | null;
  errorUntil: number | null;
  devOverride: CharacterState | null;
}

export type MachineAction =
  | { type: 'ui.event'; event: UiEvent; now?: number }
  | { type: 'mic.set'; open: boolean; now?: number }
  | { type: 'input.sent'; now?: number }
  | { type: 'audio.started'; now?: number }
  | { type: 'audio.paused_for_task'; paused: boolean; now?: number }
  | { type: 'audio.ended'; celebrate?: boolean; now?: number }
  | { type: 'approval.resolved'; approved: boolean; now?: number }
  | { type: 'interrupt'; activateMic?: boolean; now?: number }
  | { type: 'timer.tick'; now?: number }
  | { type: 'dev.override'; state: CharacterState | null; now?: number };

export function computeCharacterState(
  state: Omit<CharacterMachineSnapshot, 'characterState' | 'stateLabel' | 'ariaStatus'>,
  now: number
): CharacterState {
  if (state.devOverride !== null) {
    return state.devOverride;
  }

  if (state.errorUntil !== null && now < state.errorUntil) {
    return 'error';
  }

  if (state.connectionStatus !== 'open') {
    return 'waking';
  }

  if (state.waitingApproval) {
    return 'waiting';
  }

  if (state.audioPlaying && !state.audioPausedForTask) {
    return 'speaking';
  }

  if (state.working) {
    return 'working';
  }

  if (state.thinking) {
    return 'thinking';
  }

  if (state.micOpen) {
    return 'listening';
  }

  if (state.celebratingUntil !== null && now < state.celebratingUntil) {
    return 'celebrating';
  }

  return 'idle';
}

function finalizeSnapshot(
  draft: Omit<CharacterMachineSnapshot, 'characterState' | 'stateLabel' | 'ariaStatus'>,
  now: number
): CharacterMachineSnapshot {
  const cleanedError =
    draft.errorUntil !== null && now >= draft.errorUntil ? null : draft.errorUntil;
  const cleanedCelebrating =
    draft.celebratingUntil !== null && now >= draft.celebratingUntil
      ? null
      : draft.celebratingUntil;

  const normalized = {
    ...draft,
    errorUntil: cleanedError,
    celebratingUntil: cleanedCelebrating,
  };

  const characterState = computeCharacterState(normalized, now);
  return {
    ...normalized,
    characterState,
    stateLabel: STATE_LABELS[characterState],
    ariaStatus: STATE_ARIA_LABELS[characterState],
  };
}

export function createInitialMachineSnapshot(now = Date.now()): CharacterMachineSnapshot {
  return finalizeSnapshot(
    {
      connectionStatus: 'connecting',
      micOpen: false,
      thinking: false,
      audioPlaying: false,
      audioPausedForTask: false,
      working: false,
      waitingApproval: false,
      celebratingUntil: null,
      errorUntil: null,
      devOverride: null,
    },
    now
  );
}

export function reduceCharacterMachine(
  prev: CharacterMachineSnapshot,
  action: MachineAction
): CharacterMachineSnapshot {
  const now = action.now ?? Date.now();

  switch (action.type) {
    case 'dev.override': {
      return finalizeSnapshot({ ...prev, devOverride: action.state }, now);
    }

    case 'timer.tick': {
      return finalizeSnapshot({ ...prev }, now);
    }

    case 'mic.set': {
      if (action.open) {
        // Opening the mic during speaking/thinking acts as barge-in interrupt -> listening
        return finalizeSnapshot(
          {
            ...prev,
            micOpen: true,
            audioPlaying: false,
            audioPausedForTask: false,
            thinking: false,
            celebratingUntil: null,
          },
          now
        );
      }
      return finalizeSnapshot({ ...prev, micOpen: false }, now);
    }

    case 'input.sent': {
      return finalizeSnapshot(
        {
          ...prev,
          micOpen: false,
          thinking: true,
          celebratingUntil: null,
          errorUntil: null,
        },
        now
      );
    }

    case 'audio.started': {
      return finalizeSnapshot(
        {
          ...prev,
          micOpen: false,
          thinking: false,
          audioPlaying: true,
          audioPausedForTask: false,
          celebratingUntil: null,
        },
        now
      );
    }

    case 'audio.paused_for_task': {
      return finalizeSnapshot(
        {
          ...prev,
          audioPausedForTask: action.paused,
          working: action.paused ? true : prev.working,
        },
        now
      );
    }

    case 'audio.ended': {
      const shouldCelebrate =
        action.celebrate !== false &&
        !prev.working &&
        !prev.waitingApproval &&
        !prev.thinking &&
        prev.connectionStatus === 'open';
      return finalizeSnapshot(
        {
          ...prev,
          audioPlaying: false,
          audioPausedForTask: false,
          celebratingUntil: shouldCelebrate ? now + CELEBRATING_DURATION_MS : prev.celebratingUntil,
        },
        now
      );
    }

    case 'approval.resolved': {
      return finalizeSnapshot(
        {
          ...prev,
          waitingApproval: false,
          working: action.approved ? true : false,
          audioPlaying: action.approved ? prev.audioPlaying : false,
          audioPausedForTask: action.approved ? prev.audioPausedForTask : false,
          thinking: false,
          celebratingUntil: null,
        },
        now
      );
    }

    case 'interrupt': {
      return finalizeSnapshot(
        {
          ...prev,
          micOpen: Boolean(action.activateMic),
          thinking: false,
          audioPlaying: false,
          audioPausedForTask: false,
          working: false,
          celebratingUntil: null,
        },
        now
      );
    }

    case 'ui.event': {
      const evt = action.event;
      switch (evt.type) {
        case 'connection': {
          if (evt.status === 'open') {
            return finalizeSnapshot(
              {
                ...prev,
                connectionStatus: 'open',
                errorUntil: null,
              },
              now
            );
          }
          if (evt.status === 'closed') {
            const wasOpen = prev.connectionStatus === 'open';
            return finalizeSnapshot(
              {
                ...prev,
                connectionStatus: 'closed',
                audioPlaying: false,
                audioPausedForTask: false,
                thinking: false,
                working: false,
                errorUntil: wasOpen ? now + ERROR_DURATION_MS : prev.errorUntil,
              },
              now
            );
          }
          return finalizeSnapshot(
            {
              ...prev,
              connectionStatus: 'connecting',
            },
            now
          );
        }

        case 'chat.user': {
          return finalizeSnapshot(
            {
              ...prev,
              micOpen: false,
              thinking: true,
              celebratingUntil: null,
              errorUntil: null,
            },
            now
          );
        }

        case 'chat.token': {
          if (evt.final) {
            return finalizeSnapshot(
              {
                ...prev,
                thinking: false,
              },
              now
            );
          }
          return finalizeSnapshot(
            {
              ...prev,
              thinking: true,
              errorUntil: null,
            },
            now
          );
        }

        case 'audio.play': {
          return finalizeSnapshot(
            {
              ...prev,
              thinking: false,
              audioPlaying: true,
              audioPausedForTask: false,
              celebratingUntil: null,
              errorUntil: null,
            },
            now
          );
        }

        case 'task.update': {
          if (evt.status === 'running' || evt.status === 'queued') {
            return finalizeSnapshot(
              {
                ...prev,
                thinking: false,
                working: true,
                audioPausedForTask: prev.audioPlaying ? true : prev.audioPausedForTask,
                celebratingUntil: null,
              },
              now
            );
          }
          if (evt.status === 'success') {
            return finalizeSnapshot(
              {
                ...prev,
                thinking: false,
                working: false,
                audioPausedForTask: false,
                celebratingUntil: !prev.audioPlaying ? now + CELEBRATING_DURATION_MS : null,
              },
              now
            );
          }
          // failed
          return finalizeSnapshot(
            {
              ...prev,
              thinking: false,
              working: false,
              audioPausedForTask: false,
              errorUntil: now + ERROR_DURATION_MS,
            },
            now
          );
        }

        case 'terminal.line': {
          return finalizeSnapshot(
            {
              ...prev,
              working: true,
            },
            now
          );
        }

        case 'browser.update': {
          return finalizeSnapshot(
            {
              ...prev,
              working: true,
            },
            now
          );
        }

        case 'approval.request': {
          return finalizeSnapshot(
            {
              ...prev,
              thinking: false,
              audioPausedForTask: prev.audioPlaying ? true : prev.audioPausedForTask,
              waitingApproval: true,
            },
            now
          );
        }

        case 'turn.error': {
          return finalizeSnapshot(
            {
              ...prev,
              micOpen: false,
              thinking: false,
              audioPlaying: false,
              audioPausedForTask: false,
              working: false,
              waitingApproval: false,
              celebratingUntil: null,
              errorUntil: now + ERROR_DURATION_MS,
            },
            now
          );
        }

        default:
          return prev;
      }
    }
  }
}
