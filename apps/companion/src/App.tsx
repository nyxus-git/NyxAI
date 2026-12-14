import React, { useEffect, useState } from 'react';
import { CharacterStage } from './components/CharacterStage';
import { ChatPanel } from './components/ChatPanel';
import { UpdatesPanel } from './components/UpdatesPanel';
import { useEventSocket } from './hooks/useEventSocket';

export function App() {
  const {
    state,
    voiceSessionActive,
    lipSync,
    mic,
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
  } = useEventSocket();

  const [updatesOpenMobile, setUpdatesOpenMobile] = useState(false);
  const [inputFocused, setInputFocused] = useState(false);
  const [viewportShrunk, setViewportShrunk] = useState(false);

  // Detect mobile soft keyboard opening via visualViewport height change
  useEffect(() => {
    if (typeof window === 'undefined' || !window.visualViewport) return;
    const vv = window.visualViewport;
    const baseHeight = window.innerHeight;
    const onResize = () => {
      setViewportShrunk(vv.height < baseHeight * 0.78);
    };
    vv.addEventListener('resize', onResize);
    return () => vv.removeEventListener('resize', onResize);
  }, []);

  const keyboardOpen = inputFocused || viewportShrunk;

  return (
    <main className="nyx-shell">
      <CharacterStage
        characterState={state.machine.characterState}
        stateLabel={state.machine.stateLabel}
        ariaStatus={state.machine.ariaStatus}
        connectionStatus={state.machine.connectionStatus}
        mouth={lipSync.mouth}
        mouthFrame={lipSync.mouthFrame}
        visemeShape={lipSync.visemeShape}
        isRecording={mic.isRecording}
        voiceSessionActive={voiceSessionActive}
        muted={state.muted}
        captionsEnabled={state.captionsEnabled}
        keyboardOpen={keyboardOpen}
        devOverride={state.machine.devOverride}
        onToggleVoiceSession={toggleVoiceSession}
        onSendMicNow={mic.stopAndSend}
        onStop={() => interrupt()}
        onToggleMute={toggleMuted}
        onToggleCaptions={toggleCaptions}
        onSelectDevOverride={setDevStateOverride}
      />

      <ChatPanel
        messages={state.messages}
        approvals={state.approvals}
        characterState={state.machine.characterState}
        captionsEnabled={state.captionsEnabled}
        speakingMessageId={state.speakingMessageId}
        mode={state.mode}
        errorBanner={state.errorBanner}
        isRecording={mic.isRecording}
        voiceSessionActive={voiceSessionActive}
        showUpdatesToggle
        updatesOpenMobile={updatesOpenMobile}
        onToggleUpdatesMobile={() => setUpdatesOpenMobile((v) => !v)}
        onSetMode={setMode}
        onClearError={clearError}
        onSendText={(text) => void sendTextMessage(text)}
        onToggleVoiceSession={toggleVoiceSession}
        onStop={() => interrupt()}
        onDecideApproval={(approval, approved) => void decideApproval(approval, approved)}
        onInputFocusChange={setInputFocused}
      />

      <UpdatesPanel
        activeTab={state.activeTab}
        tasks={state.tasks}
        terminalLines={state.terminalLines}
        browserFeed={state.browserFeed}
        mode={state.mode}
        openMobile={updatesOpenMobile}
        onSelectTab={setActiveTab}
        onClearUpdates={(tab) => clearUpdates(tab)}
      />
    </main>
  );
}

export default App;
