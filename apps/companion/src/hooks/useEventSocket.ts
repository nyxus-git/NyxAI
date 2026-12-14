import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { adaptBackendPayload, adaptToolResultEvents } from '../state/eventAdapter';
import { createInitialStoreState, reduceStore } from '../state/store';
import { CharacterState, PendingApproval, UiEvent, UpdatesTab } from '../types/events';
import { useAudioQueue } from './useAudioQueue';
import { useLipSync } from './useLipSync';
import { useMic } from './useMic';

const API_BASE = import.meta.env.VITE_API_URL ?? '';

function getVoiceWebSocketUrl(): string {
  if (API_BASE) {
    const url = new URL(API_BASE);
    const proto = url.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${url.host}/voice`;
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/voice`;
}

export function useEventSocket() {
  const [state, dispatch] = useReducer(reduceStore, undefined, createInitialStoreState);
  const [voiceSessionActive, setVoiceSessionActive] = useState(false);

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  const voiceSessionRef = useRef(false);
  const nextTurnTimerRef = useRef<number | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const pingTimerRef = useRef<number | null>(null);
  const chatAbortRef = useRef<AbortController | null>(null);
  const interruptedRef = useRef(false);
  const startMicRef = useRef<() => Promise<void>>(async () => undefined);
  const cancelMicRef = useRef<() => void>(() => undefined);
  const isRecordingRef = useRef(false);

  const lipSync = useLipSync();

  const clearNextTurnTimer = useCallback(() => {
    if (nextTurnTimerRef.current !== null) {
      window.clearTimeout(nextTurnTimerRef.current);
      nextTurnTimerRef.current = null;
    }
  }, []);

  const scheduleNextVoiceTurn = useCallback(
    (delayMs = 340) => {
      clearNextTurnTimer();
      if (!voiceSessionRef.current) return;
      nextTurnTimerRef.current = window.setTimeout(() => {
        nextTurnTimerRef.current = null;
        if (
          voiceSessionRef.current &&
          !isRecordingRef.current &&
          !audioQueueRef.current.isPlayingRef.current &&
          !stateRef.current.machine.waitingApproval
        ) {
          interruptedRef.current = false;
          void startMicRef.current();
        }
      }, delayMs);
    },
    [clearNextTurnTimer]
  );

  const audioQueue = useAudioQueue({
    muted: state.muted,
    lipSync,
    onSpeakingStart: () => {
      dispatch({ type: 'machine', action: { type: 'audio.started' } });
    },
    onQueueEmpty: () => {
      dispatch({ type: 'speakingMessage.set', id: null });
      dispatch({ type: 'machine', action: { type: 'audio.ended', celebrate: true } });
      if (voiceSessionRef.current && !stateRef.current.machine.waitingApproval) {
        scheduleNextVoiceTurn(550);
      }
    },
  });

  const audioQueueRef = useRef(audioQueue);
  useEffect(() => {
    audioQueueRef.current = audioQueue;
  }, [audioQueue]);

  // Manage timed auto-exit bursts (celebrating 1.2s, error 2s)
  useEffect(() => {
    const now = Date.now();
    const nextExpiry = [state.machine.celebratingUntil, state.machine.errorUntil]
      .filter((t): t is number => t !== null && t > now)
      .sort((a, b) => a - b)[0];

    if (nextExpiry === undefined) return;
    const delay = Math.max(16, nextExpiry - now + 15);
    const timer = window.setTimeout(() => {
      dispatch({ type: 'machine', action: { type: 'timer.tick', now: Date.now() } });
    }, delay);
    return () => window.clearTimeout(timer);
  }, [state.machine.celebratingUntil, state.machine.errorUntil]);

  const dispatchUiEvents = useCallback(
    (events: UiEvent[]) => {
      for (const evt of events) {
        if (evt.type === 'audio.play') {
          if (!stateRef.current.muted && evt.url) {
            dispatch({ type: 'ui.event', event: evt });
            audioQueueRef.current.enqueue({
              url: evt.url,
              text: evt.text,
              isBase64Wav: evt.isBase64Wav,
              visemes: evt.visemes,
            });
          } else if (voiceSessionRef.current && !stateRef.current.machine.waitingApproval) {
            scheduleNextVoiceTurn(360);
          }
          continue;
        }
        dispatch({ type: 'ui.event', event: evt });
      }
    },
    [scheduleNextVoiceTurn]
  );

  // Persistent /voice WebSocket lifecycle
  useEffect(() => {
    let disposed = false;

    const connect = () => {
      if (disposed) return;
      dispatch({
        type: 'ui.event',
        event: { type: 'connection', status: 'connecting' },
      });

      const ws = new WebSocket(getVoiceWebSocketUrl());
      wsRef.current = ws;

      ws.onopen = () => {
        if (disposed) return;
        dispatch({
          type: 'ui.event',
          event: { type: 'connection', status: 'open' },
        });

        if (pingTimerRef.current !== null) window.clearInterval(pingTimerRef.current);
        pingTimerRef.current = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ping' }));
          }
        }, 25_000);
      };

      ws.onclose = () => {
        if (disposed) return;
        if (pingTimerRef.current !== null) {
          window.clearInterval(pingTimerRef.current);
          pingTimerRef.current = null;
        }
        dispatch({
          type: 'ui.event',
          event: { type: 'connection', status: 'closed' },
        });
        reconnectTimerRef.current = window.setTimeout(connect, 1800);
      };

      ws.onerror = () => {
        // onclose handles reconnect + error/waking state
      };

      ws.onmessage = (event) => {
        if (interruptedRef.current) return;
        try {
          const raw = JSON.parse(event.data) as Record<string, unknown>;

          // In continuous two-way voice mode, quietly keep listening on empty speech pauses
          if (raw.type === 'error' && raw.code === 'empty_transcript' && voiceSessionRef.current) {
            dispatch({
              type: 'ui.event',
              event: { type: 'chat.token', text: '', final: true },
            });
            scheduleNextVoiceTurn(240);
            return;
          }

          if (raw.type === 'idle') {
            dispatch({
              type: 'ui.event',
              event: { type: 'chat.token', text: '', final: true },
            });
            if (
              voiceSessionRef.current &&
              !audioQueueRef.current.isPlayingRef.current &&
              !isRecordingRef.current &&
              !stateRef.current.machine.waitingApproval
            ) {
              scheduleNextVoiceTurn(300);
            }
            return;
          }

          const events = adaptBackendPayload(raw);
          if (events.length > 0) {
            dispatchUiEvents(events);
          }

          if (
            raw.type === 'error' &&
            voiceSessionRef.current &&
            raw.code !== 'empty_transcript'
          ) {
            scheduleNextVoiceTurn(2150);
          }
        } catch {
          // ignore malformed frames safely
        }
      };
    };

    connect();

    return () => {
      disposed = true;
      clearNextTurnTimer();
      if (pingTimerRef.current !== null) window.clearInterval(pingTimerRef.current);
      if (reconnectTimerRef.current !== null) window.clearTimeout(reconnectTimerRef.current);
      if (wsRef.current) {
        wsRef.current.onopen = null;
        wsRef.current.onclose = null;
        wsRef.current.onmessage = null;
        wsRef.current.onerror = null;
        wsRef.current.close();
      }
    };
  }, [clearNextTurnTimer, dispatchUiEvents, scheduleNextVoiceTurn]);

  const sendVoiceAudio = useCallback(
    async (base64Wav: string) => {
      interruptedRef.current = false;
      dispatch({ type: 'machine', action: { type: 'input.sent' } });

      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(
          JSON.stringify({
            type: 'audio',
            data: base64Wav,
            mode: stateRef.current.mode,
            conversation_id: stateRef.current.conversationId,
            auto_approve: false,
          })
        );
        return;
      }

      // HTTP fallback when WS is momentarily closed
      try {
        const res = await fetch(`${API_BASE}/voice/ask`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            type: 'audio',
            data: base64Wav,
            mode: stateRef.current.mode,
            conversation_id: stateRef.current.conversationId,
            auto_approve: false,
          }),
        });
        if (!res.ok) throw new Error(`Voice request failed (${res.status})`);
        const data = (await res.json()) as Record<string, unknown>;
        if (data.empty) {
          if (voiceSessionRef.current) {
            dispatch({
              type: 'ui.event',
              event: { type: 'chat.token', text: '', final: true },
            });
            scheduleNextVoiceTurn(240);
          } else {
            dispatch({
              type: 'ui.event',
              event: { type: 'turn.error', message: 'No speech detected in recording.' },
            });
          }
          return;
        }
        if (typeof data.transcript === 'string' && data.transcript.trim()) {
          dispatchUiEvents([{ type: 'chat.user', text: data.transcript, source: 'voice' }]);
        }
        dispatchUiEvents(adaptBackendPayload({ ...data, type: 'response' }));
      } catch (err) {
        dispatch({
          type: 'ui.event',
          event: {
            type: 'turn.error',
            message: err instanceof Error ? err.message : 'Voice processing failed.',
          },
        });
        if (voiceSessionRef.current) {
          scheduleNextVoiceTurn(2150);
        }
      }
    },
    [dispatchUiEvents, scheduleNextVoiceTurn]
  );

  const stopPlaybackAndBackend = useCallback(() => {
    clearNextTurnTimer();
    audioQueueRef.current.stopImmediately();
    dispatch({ type: 'speakingMessage.set', id: null });

    if (chatAbortRef.current) {
      chatAbortRef.current.abort();
      chatAbortRef.current = null;
    }
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'stop' }));
    }
    fetch(`${API_BASE}/system/stop-all`, { method: 'POST', keepalive: true }).catch(() => {});
  }, [clearNextTurnTimer]);

  const mic = useMic({
    onBeforeStart: () => {
      interruptedRef.current = true;
      stopPlaybackAndBackend();
    },
    onAudioCaptured: (base64Wav) => {
      void sendVoiceAudio(base64Wav);
    },
    onListeningChange: (open) => {
      isRecordingRef.current = open;
      dispatch({ type: 'machine', action: { type: 'mic.set', open } });
    },
    onEmptyCapture: () => {
      if (voiceSessionRef.current) {
        scheduleNextVoiceTurn(220);
      } else {
        dispatch({
          type: 'ui.event',
          event: { type: 'turn.error', message: 'No speech detected. Hold or speak clearly into the mic.' },
        });
      }
    },
    onMicError: (message) => {
      voiceSessionRef.current = false;
      setVoiceSessionActive(false);
      clearNextTurnTimer();
      dispatch({ type: 'ui.event', event: { type: 'turn.error', message } });
    },
  });

  useEffect(() => {
    startMicRef.current = mic.startMic;
    cancelMicRef.current = mic.cancelMic;
  }, [mic.startMic, mic.cancelMic]);

  const startVoiceSession = useCallback(async () => {
    if (voiceSessionRef.current) return;
    voiceSessionRef.current = true;
    setVoiceSessionActive(true);
    interruptedRef.current = false;
    clearNextTurnTimer();
    await startMicRef.current();
  }, [clearNextTurnTimer]);

  const endVoiceSession = useCallback(() => {
    voiceSessionRef.current = false;
    setVoiceSessionActive(false);
    interruptedRef.current = true;
    clearNextTurnTimer();
    cancelMicRef.current();
    stopPlaybackAndBackend();
    dispatch({ type: 'machine', action: { type: 'interrupt', activateMic: false } });
  }, [clearNextTurnTimer, stopPlaybackAndBackend]);

  const toggleVoiceSession = useCallback(() => {
    if (voiceSessionRef.current) {
      endVoiceSession();
    } else {
      void startVoiceSession();
    }
  }, [endVoiceSession, startVoiceSession]);

  /**
   * Interrupts Nyx immediately (<150ms). If two-way voice mode is active,
   * returns straight to listening so the user can speak right over her (barge-in).
   */
  const interrupt = useCallback(
    (activateMic?: boolean) => {
      const shouldListen = activateMic ?? voiceSessionRef.current;
      interruptedRef.current = true;
      stopPlaybackAndBackend();
      if (shouldListen) {
        void startMicRef.current();
      } else {
        cancelMicRef.current();
        dispatch({ type: 'machine', action: { type: 'interrupt', activateMic: false } });
      }
    },
    [stopPlaybackAndBackend]
  );

  const sendTextMessage = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!trimmed) return;

      clearNextTurnTimer();
      interruptedRef.current = false;
      audioQueueRef.current.stopImmediately();
      dispatch({ type: 'speakingMessage.set', id: null });

      if (mic.isRecording) {
        mic.cancelMic();
      }

      dispatchUiEvents([{ type: 'chat.user', text: trimmed, source: 'text' }]);

      chatAbortRef.current?.abort();
      const abortCtrl = new AbortController();
      chatAbortRef.current = abortCtrl;

      try {
        // Use /chat in Agent mode or when Sound is On (!muted) so full NyxAgent tools,
        // memory context, and TTS + visemes run; stream tokens directly in muted Companion mode.
        if (stateRef.current.muted && stateRef.current.mode === 'companion') {
          const res = await fetch(`${API_BASE}/chat/stream`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: abortCtrl.signal,
            body: JSON.stringify({
              message: trimmed,
              mode: stateRef.current.mode,
              conversation_id: stateRef.current.conversationId,
              tts: false,
              auto_approve: false,
            }),
          });

          if (res.ok && res.body) {
            const reader = res.body.getReader();
            const decoder = new TextDecoder();
            let buffer = '';

            while (true) {
              const { value, done } = await reader.read();
              if (done) break;
              buffer += decoder.decode(value, { stream: true });
              const lines = buffer.split('\n');
              buffer = lines.pop() ?? '';

              for (const line of lines) {
                const rawLine = line.trim();
                if (!rawLine) continue;
                try {
                  const parsed = JSON.parse(rawLine) as unknown;
                  const events = adaptBackendPayload(parsed);
                  if (events.length > 0) {
                    dispatchUiEvents(events);
                  }
                } catch {
                  // ignore partial NDJSON chunks
                }
              }
            }
            if (voiceSessionRef.current && !stateRef.current.machine.waitingApproval) {
              scheduleNextVoiceTurn(360);
            }
            return;
          }
        }

        const res = await fetch(`${API_BASE}/chat`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: abortCtrl.signal,
          body: JSON.stringify({
            message: trimmed,
            mode: stateRef.current.mode,
            conversation_id: stateRef.current.conversationId,
            tts: !stateRef.current.muted,
            voice_mode: voiceSessionRef.current,
            auto_approve: false,
          }),
        });
        if (!res.ok) {
          const errBody = await res.json().catch(() => ({}));
          throw new Error(errBody?.detail?.message ?? errBody?.detail ?? `HTTP ${res.status}`);
        }
        const data = (await res.json()) as Record<string, unknown>;
        dispatchUiEvents(
          adaptBackendPayload({
            ...data,
            type: 'response',
            text: data.response,
          })
        );
        if (
          (!data.audio || stateRef.current.muted) &&
          voiceSessionRef.current &&
          !stateRef.current.machine.waitingApproval
        ) {
          scheduleNextVoiceTurn(360);
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        dispatch({
          type: 'ui.event',
          event: {
            type: 'turn.error',
            message: err instanceof Error ? err.message : 'Failed to send message.',
          },
        });
        if (voiceSessionRef.current) {
          scheduleNextVoiceTurn(2150);
        }
      }
    },
    [clearNextTurnTimer, dispatchUiEvents, mic, scheduleNextVoiceTurn]
  );

  const decideApproval = useCallback(
    async (approval: PendingApproval, approved: boolean) => {
      if (approval.status !== 'pending') return;

      if (!approved) {
        dispatch({ type: 'approval.status', id: approval.id, status: 'rejected' });
        dispatch({ type: 'machine', action: { type: 'approval.resolved', approved: false } });
        dispatchUiEvents([
          {
            type: 'chat.token',
            text: `Cancelled: ${approval.summary}`,
            final: true,
          },
        ]);
        if (voiceSessionRef.current) {
          scheduleNextVoiceTurn(320);
        }
        return;
      }

      dispatch({ type: 'approval.status', id: approval.id, status: 'submitting' });
      dispatch({ type: 'machine', action: { type: 'approval.resolved', approved: true } });

      if (!approval.toolName) {
        if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
          wsRef.current.send(
            JSON.stringify({ type: 'approval.decision', id: approval.id, approved: true })
          );
        }
        dispatch({ type: 'approval.status', id: approval.id, status: 'approved' });
        if (voiceSessionRef.current) {
          scheduleNextVoiceTurn(360);
        }
        return;
      }

      try {
        const res = await fetch(`${API_BASE}/agent/confirm`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            tool_name: approval.toolName,
            arguments: approval.arguments ?? {},
            conversation_id: stateRef.current.conversationId,
            tts: !stateRef.current.muted,
          }),
        });
        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          throw new Error(errData?.detail?.message ?? errData?.detail ?? `Approval failed (${res.status})`);
        }
        const data = (await res.json()) as Record<string, unknown>;
        dispatch({ type: 'approval.status', id: approval.id, status: 'approved' });

        const responseText = typeof data.response === 'string' ? data.response : '';
        if (responseText) {
          dispatchUiEvents([
            {
              type: 'chat.token',
              text: responseText,
              final: true,
              conversation_id:
                typeof data.conversation_id === 'string' ? data.conversation_id : null,
            },
          ]);
        }
        dispatchUiEvents(
          adaptToolResultEvents(
            typeof data.tool_used === 'string' ? data.tool_used : approval.toolName,
            (data.tool_result as Record<string, unknown> | null) ?? null,
            responseText
          )
        );
        if (typeof data.audio === 'string' && data.audio) {
          dispatchUiEvents(
            adaptBackendPayload({
              type: 'response',
              text: '',
              audio: data.audio,
              visemes: data.visemes,
            })
          );
        } else if (voiceSessionRef.current) {
          scheduleNextVoiceTurn(360);
        }
      } catch (err) {
        dispatch({ type: 'approval.status', id: approval.id, status: 'pending' });
        dispatch({
          type: 'ui.event',
          event: {
            type: 'turn.error',
            message: err instanceof Error ? err.message : 'Approval execution failed.',
          },
        });
      }
    },
    [dispatchUiEvents, scheduleNextVoiceTurn]
  );

  const setActiveTab = useCallback((tab: UpdatesTab) => {
    dispatch({ type: 'tab.set', tab });
  }, []);

  const toggleMuted = useCallback(() => {
    dispatch({ type: 'muted.toggle' });
  }, []);

  const toggleCaptions = useCallback(() => {
    dispatch({ type: 'captions.toggle' });
  }, []);

  const setMode = useCallback((mode: 'agent' | 'companion') => {
    dispatch({ type: 'mode.set', mode });
  }, []);

  const clearError = useCallback(() => {
    dispatch({ type: 'error.clear' });
  }, []);

  const clearUpdates = useCallback((scope: UpdatesTab | 'all' = 'all') => {
    dispatch({ type: 'updates.clear', scope });
  }, []);

  const setDevStateOverride = useCallback((override: CharacterState | null) => {
    dispatch({ type: 'machine', action: { type: 'dev.override', state: override } });
  }, []);

  return {
    state,
    voiceSessionActive,
    lipSync,
    mic,
    startVoiceSession,
    endVoiceSession,
    toggleVoiceSession,
    sendTextMessage,
    decideApproval,
    interrupt,
    setActiveTab,
    toggleMuted,
    toggleCaptions,
    setMode,
    clearError,
    clearUpdates,
    setDevStateOverride,
    dispatchUiEvents,
  };
}
