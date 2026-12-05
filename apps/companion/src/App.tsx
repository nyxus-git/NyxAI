import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CharacterModal } from './components/CharacterModal';
import { CompanionView } from './components/stitch/CompanionView';
import { JobAgentView } from './components/stitch/JobAgentView';
import { MemoryExplorerView } from './components/stitch/MemoryExplorerView';
import {
  AgentBootPhase,
  MultiAgentHUDView,
} from './components/stitch/MultiAgentHUDView';
import { SettingsStudioView } from './components/stitch/SettingsStudioView';
import { StitchShell } from './components/stitch/StitchShell';
import { SystemCommsView } from './components/stitch/SystemCommsView';
import { SendTextOptions, useVoiceWebSocket } from './hooks/useVoiceWebSocket';
import {
  approveJob,
  fetchAvatarConfig,
  fetchHealth,
  fetchJobs,
  fetchSystemTelemetry,
  postProactiveSweep,
  postQuickAction,
  resolveAssetUrl,
  saveAvatarConfig,
  scanJobs,
  skipJob,
  uploadAvatarPhoto,
} from './services/api';
import {
  DEFAULT_AVATAR_LANDMARKS,
  detectPhotoFaceLandmarks,
} from './utils/faceLandmarks';
import {
  AgentLogEntry,
  AvatarConfig,
  HealthInfo,
  JobItem,
  JobStats,
  StitchTab,
  SystemTelemetry,
} from './types/companion';

function nowTime(): string {
  return new Date().toLocaleTimeString('en-US', {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

const INITIAL_LOGS: AgentLogEntry[] = [
  {
    id: 'boot-0',
    timestamp: nowTime(),
    agent: 'SYSTEM',
    colorClass: 'text-slate-400',
    message: 'NyxAI Core mounted on 127.0.0.1:19420. Low-RAM wake-word standby active.',
  },
  {
    id: 'boot-1',
    timestamp: nowTime(),
    agent: 'PLANNER',
    colorClass: 'text-cyan-accent',
    message: 'Supervisor router ready. Waiting for "Hey Nyx" or mission dispatch.',
  },
];

const DEFAULT_JOB_STATS: JobStats = {
  matched_today: 14,
  waiting_approval: 2,
  submitted_week: 8,
};

export function App() {
  const [activeTab, setActiveTab] = useState<StitchTab>('companion');
  const [health, setHealth] = useState<HealthInfo | null>(null);
  const [telemetry, setTelemetry] = useState<SystemTelemetry | null>(null);
  const [avatarConfig, setAvatarConfig] = useState<AvatarConfig | null>(null);
  const [showCharacterModal, setShowCharacterModal] = useState(false);

  const [jobStats, setJobStats] = useState<JobStats>(DEFAULT_JOB_STATS);
  const [jobs, setJobs] = useState<JobItem[]>([]);
  const [jobsLoading, setJobsLoading] = useState(false);

  const [agentStates, setAgentStates] = useState<Record<string, AgentBootPhase>>({
    planner: 'active',
    arch_shell: 'standby',
    job_browser: 'standby',
    memory_sync: 'standby',
  });
  const [logs, setLogs] = useState<AgentLogEntry[]>(INITIAL_LOGS);

  const bootTimersRef = useRef<number[]>([]);

  const {
    avatarState,
    voicePhase,
    voiceSessionActive,
    messages,
    liveSubtitle,
    isConnected,
    errorBanner,
    pendingAction,
    lipSync,
    startVoiceSession,
    endVoiceSession,
    sendCurrentVoiceTurn,
    interruptSpeaking,
    stopAll,
    sendTextMessage,
    approvePendingAction,
    dismissPendingAction,
    clearError,
  } = useVoiceWebSocket({
    mode: 'agent',
    voice: avatarConfig?.voice || 'af_heart',
    muted: false,
    autoApprove: false,
  });

  const appendLog = useCallback(
    (
      agent: AgentLogEntry['agent'],
      colorClass: string,
      message: string
    ) => {
      setLogs((prev) => [
        ...prev.slice(-80),
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          timestamp: nowTime(),
          agent,
          colorClass,
          message,
        },
      ]);
    },
    []
  );

  const runAgentBootSequence = useCallback(
    (reason = 'Wake word "Hey Nyx" detected') => {
      bootTimersRef.current.forEach((t) => window.clearTimeout(t));
      bootTimersRef.current = [];

      appendLog('VOICE', 'text-cyan-accent', `${reason} -> waking multi-agent swarm...`);
      setAgentStates({
        planner: 'booting',
        arch_shell: 'standby',
        job_browser: 'standby',
        memory_sync: 'standby',
      });

      const sequence: Array<{
        delay: number;
        id: string;
        phase: AgentBootPhase;
        agent: AgentLogEntry['agent'];
        color: string;
        msg: string;
      }> = [
        {
          delay: 300,
          id: 'planner',
          phase: 'active',
          agent: 'PLANNER',
          color: 'text-cyan-accent',
          msg: 'Planner Agent online — intent router & guardrails initialized.',
        },
        {
          delay: 650,
          id: 'arch_shell',
          phase: 'booting',
          agent: 'ARCH',
          color: 'text-emerald-status',
          msg: 'Booting Arch Shell Agent (Hyprland + systemd telemetry)...',
        },
        {
          delay: 1050,
          id: 'arch_shell',
          phase: 'active',
          agent: 'ARCH',
          color: 'text-emerald-status',
          msg: 'Arch Shell Agent ready — Wayland compositor & system tools mounted.',
        },
        {
          delay: 1400,
          id: 'job_browser',
          phase: 'booting',
          agent: 'JOBS',
          color: 'text-violet-accent',
          msg: 'Booting Job Browser Agent (Playwright + arch_sys_2026.pdf)...',
        },
        {
          delay: 1800,
          id: 'job_browser',
          phase: 'active',
          agent: 'JOBS',
          color: 'text-violet-accent',
          msg: 'Job Browser Agent ready — approval guardrail armed.',
        },
        {
          delay: 2150,
          id: 'memory_sync',
          phase: 'booting',
          agent: 'MEMORY',
          color: 'text-amber-status',
          msg: 'Booting Memory Sync (Working + Episodic + Semantic SQLite)...',
        },
        {
          delay: 2550,
          id: 'memory_sync',
          phase: 'active',
          agent: 'MEMORY',
          color: 'text-amber-status',
          msg: 'All 4 agents active. Swarm synchronized and listening.',
        },
      ];

      sequence.forEach((step) => {
        const timer = window.setTimeout(() => {
          setAgentStates((prev) => ({ ...prev, [step.id]: step.phase }));
          appendLog(step.agent, step.color, step.msg);
        }, step.delay);
        bootTimersRef.current.push(timer);
      });
    },
    [appendLog]
  );

  // Initial data load & periodic telemetry polling
  useEffect(() => {
    fetchHealth().then(setHealth).catch(() => {});
    fetchAvatarConfig()
      .then(async (cfg) => {
        setAvatarConfig(cfg);
        const photoUrl = resolveAssetUrl(cfg.photo_url);
        const isDefaultLandmarks =
          Math.abs((cfg.landmarks?.left_eye?.y ?? 0) - DEFAULT_AVATAR_LANDMARKS.left_eye.y) < 0.002 &&
          Math.abs((cfg.landmarks?.mouth?.y ?? 0) - DEFAULT_AVATAR_LANDMARKS.mouth.y) < 0.002;
        if (photoUrl && isDefaultLandmarks) {
          const outcome = await detectPhotoFaceLandmarks(photoUrl);
          if (outcome.detected) {
            const saved = await saveAvatarConfig({ ...cfg, landmarks: outcome.landmarks }).catch(() => null);
            if (saved) setAvatarConfig(saved);
          }
        }
      })
      .catch(() => {});
    fetchSystemTelemetry().then((t) => t && setTelemetry(t)).catch(() => {});
    fetchJobs()
      .then((data) => {
        setJobStats(data.stats);
        setJobs(data.jobs);
      })
      .catch(() => {});

    const interval = window.setInterval(() => {
      fetchSystemTelemetry().then((t) => t && setTelemetry(t)).catch(() => {});
    }, 5000);

    return () => {
      window.clearInterval(interval);
      bootTimersRef.current.forEach((t) => window.clearTimeout(t));
    };
  }, []);

  // Trigger boot sequence automatically when voice session turns on
  useEffect(() => {
    if (voiceSessionActive) {
      runAgentBootSequence('Live voice session started');
    }
  }, [voiceSessionActive, runAgentBootSequence]);

  const handleToggleVoice = () => {
    if (voiceSessionActive) {
      endVoiceSession();
      appendLog('VOICE', 'text-slate-400', 'Voice session paused — returning to standby.');
    } else {
      startVoiceSession();
    }
  };

  const handleStopAll = () => {
    stopAll();
    bootTimersRef.current.forEach((t) => window.clearTimeout(t));
    bootTimersRef.current = [];
    setAgentStates({
      planner: 'standby',
      arch_shell: 'standby',
      job_browser: 'standby',
      memory_sync: 'standby',
    });
    appendLog('SYSTEM', 'text-rose-status', 'Stop All triggered — backend turns cancelled & voice muted.');
  };

  const handleSendMessage = (text: string, opts?: SendTextOptions) => {
    if (/hey\s+nyx|wake\s+up\s+nyx|\/swarm/i.test(text)) {
      runAgentBootSequence(`Command "${text}"`);
    }
    sendTextMessage(text, opts);
  };

  const handleUploadPhoto = async (file: File) => {
    const updated = await uploadAvatarPhoto(file);
    setAvatarConfig(updated);
    const photoUrl = resolveAssetUrl(updated.photo_url);
    if (photoUrl) {
      const outcome = await detectPhotoFaceLandmarks(photoUrl);
      if (outcome.detected) {
        const withLandmarks = await saveAvatarConfig({
          ...updated,
          landmarks: outcome.landmarks,
        }).catch(() => updated);
        setAvatarConfig(withLandmarks);
      }
    }
    appendLog('SYSTEM', 'text-cyan-accent', 'Updated companion portrait & auto-aligned face landmarks.');
  };

  const handleQuickChip = async (action: string, promptText: string) => {
    if (action === 'scan_jobs') {
      runAgentBootSequence('Job Board Scan triggered');
      setJobsLoading(true);
      try {
        const res = await scanJobs();
        setJobStats(res.stats);
        setJobs(res.jobs);
      } finally {
        setJobsLoading(false);
      }
      sendTextMessage(promptText);
      return;
    }

    if (action === 'interview_prep') {
      runAgentBootSequence('Interview Coach & pgvector RAG ready');
      sendTextMessage(promptText, { assistantMode: 'expert' });
      return;
    }

    runAgentBootSequence(`Quick action: ${action}`);
    sendTextMessage(promptText);
  };

  const handleScanJobs = async () => {
    setJobsLoading(true);
    appendLog('JOBS', 'text-violet-accent', 'Scanning job boards for AI & Systems roles...');
    try {
      const res = await scanJobs();
      setJobStats(res.stats);
      setJobs(res.jobs);
      appendLog('JOBS', 'text-violet-accent', `Scan complete: ${res.stats.waiting_approval} roles awaiting approval.`);
    } finally {
      setJobsLoading(false);
    }
  };

  const handleApproveJob = async (jobId: string) => {
    const res = await approveJob(jobId);
    setJobStats(res.stats);
    setJobs(res.jobs);
    appendLog('JOBS', 'text-emerald-status', `Approved & submitted application (${jobId}).`);
  };

  const handleSkipJob = async (jobId: string) => {
    const res = await skipJob(jobId);
    setJobStats(res.stats);
    setJobs(res.jobs);
    appendLog('JOBS', 'text-slate-400', `Skipped job application (${jobId}).`);
  };

  const handleDispatchSwarmTask = (task: string) => {
    runAgentBootSequence(`Swarm mission: ${task}`);
    sendTextMessage(task);
  };

  const handleRunProactiveSweep = async () => {
    appendLog('SYSTEM', 'text-cyan-accent', 'Running proactive system sweep...');
    await postProactiveSweep();
    const fresh = await fetchSystemTelemetry();
    if (fresh) setTelemetry(fresh);
    appendLog('SYSTEM', 'text-emerald-status', 'Proactive sweep completed.');
  };

  const handleRunQuickAction = async (action: string) => {
    appendLog('ARCH', 'text-emerald-status', `Executing routine "${action}"...`);
    const res = await postQuickAction(action);
    appendLog('ARCH', res.success ? 'text-emerald-status' : 'text-rose-status', res.message);
    return res;
  };

  const pendingJobs = jobs.filter((j) => j.status === 'pending_approval');

  return (
    <StitchShell
      activeTab={activeTab}
      onSelectTab={setActiveTab}
      health={health}
      telemetry={telemetry}
      voiceActive={voiceSessionActive}
      voicePhase={voicePhase}
      waitingJobsCount={jobStats.waiting_approval}
      onToggleVoice={handleToggleVoice}
      onStopAll={handleStopAll}
    >
      {errorBanner && (
        <div className="mb-4 px-4 py-2.5 rounded-xl bg-rose-status/15 border border-rose-status/35 text-xs text-rose-status flex items-center justify-between max-w-[1600px] mx-auto">
          <span>{errorBanner}</span>
          <button
            type="button"
            onClick={clearError}
            className="text-slate-300 hover:text-white font-mono ml-4"
          >
            Dismiss
          </button>
        </div>
      )}

      {activeTab === 'companion' && (
        <CompanionView
          avatarConfig={avatarConfig}
          avatarState={avatarState}
          lipSync={lipSync}
          voiceActive={voiceSessionActive}
          voicePhase={voicePhase}
          liveSubtitle={liveSubtitle}
          messages={messages}
          telemetry={telemetry}
          waitingJobsCount={jobStats.waiting_approval}
          pendingAction={pendingAction}
          isConnected={isConnected}
          onToggleVoice={handleToggleVoice}
          onSendVoiceTurn={sendCurrentVoiceTurn}
          onInterrupt={interruptSpeaking}
          onSendMessage={handleSendMessage}
          onUploadPhoto={handleUploadPhoto}
          onQuickChip={handleQuickChip}
          onApproveAction={() => approvePendingAction()}
          onDismissAction={() => dismissPendingAction()}
        />
      )}

      {activeTab === 'hud' && (
        <MultiAgentHUDView
          telemetry={telemetry}
          agentStates={agentStates}
          logs={logs}
          pendingAction={pendingAction}
          pendingJobs={pendingJobs}
          onTriggerBootSequence={() => runAgentBootSequence('Manual "Hey Nyx" simulation')}
          onDispatchSwarmTask={handleDispatchSwarmTask}
          onClearLogs={() => setLogs([])}
          onApproveAction={() => approvePendingAction()}
          onDismissAction={() => dismissPendingAction()}
          onApproveJob={handleApproveJob}
          onSkipJob={handleSkipJob}
        />
      )}

      {activeTab === 'jobs' && (
        <JobAgentView
          stats={jobStats}
          jobs={jobs}
          loading={jobsLoading}
          onScan={handleScanJobs}
          onApprove={handleApproveJob}
          onSkip={handleSkipJob}
        />
      )}

      {activeTab === 'memory' && <MemoryExplorerView recentMessages={messages} />}

      {activeTab === 'system' && (
        <SystemCommsView
          telemetry={telemetry}
          onRunProactiveSweep={handleRunProactiveSweep}
          onRunQuickAction={handleRunQuickAction}
        />
      )}

      {activeTab === 'settings' && (
        <SettingsStudioView
          avatarConfig={avatarConfig}
          health={health}
          onUploadPhoto={handleUploadPhoto}
          onOpenFullAvatarModal={() => setShowCharacterModal(true)}
        />
      )}

      {showCharacterModal && avatarConfig && (
        <CharacterModal
          config={avatarConfig}
          onConfigChange={(updated) => setAvatarConfig(updated)}
          onClose={() => setShowCharacterModal(false)}
        />
      )}
    </StitchShell>
  );
}

export default App;
