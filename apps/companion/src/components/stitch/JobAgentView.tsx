import React from 'react';
import {
  Briefcase,
  CheckCircle2,
  FileText,
  RefreshCw,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { JobItem, JobStats } from '../../types/companion';

interface JobAgentViewProps {
  stats: JobStats;
  jobs: JobItem[];
  loading: boolean;
  onScan: () => void;
  onApprove: (jobId: string) => void;
  onSkip: (jobId: string) => void;
}

export const JobAgentView: React.FC<JobAgentViewProps> = ({
  stats,
  jobs,
  loading,
  onScan,
  onApprove,
  onSkip,
}) => {
  return (
    <div className="space-y-gutter-md max-w-[1600px] mx-auto">
      {/* Pipeline Summary Bento */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-gutter-md">
        <div className="glass-card rounded-2xl p-5 border border-white/[0.07]">
          <div className="flex items-center justify-between text-xs font-mono text-slate-400">
            <span>MATCHED TODAY</span>
            <Sparkles className="w-4 h-4 text-cyan-accent" />
          </div>
          <div className="text-3xl font-bold text-white mt-2">{stats.matched_today}</div>
          <div className="text-xs text-slate-400 mt-1">
            Filtered by Playwright &amp; semantic resume match
          </div>
        </div>

        <div className="glass-card rounded-2xl p-5 border border-amber-status/25">
          <div className="flex items-center justify-between text-xs font-mono text-amber-status">
            <span>WAITING APPROVAL</span>
            <Briefcase className="w-4 h-4 text-amber-status" />
          </div>
          <div className="text-3xl font-bold text-amber-status mt-2">
            {stats.waiting_approval}
          </div>
          <div className="text-xs text-slate-400 mt-1">
            Held by human-in-the-loop guardrail before submit
          </div>
        </div>

        <div className="glass-card rounded-2xl p-5 border border-emerald-status/25">
          <div className="flex items-center justify-between text-xs font-mono text-emerald-status">
            <span>SUBMITTED THIS WEEK</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-status" />
          </div>
          <div className="text-3xl font-bold text-emerald-status mt-2">
            {stats.submitted_week}
          </div>
          <div className="text-xs text-slate-400 mt-1">
            Tailored cover notes + `arch_sys_2026.pdf`
          </div>
        </div>
      </div>

      {/* Approval Queue Card */}
      <div className="glass-card rounded-2xl border border-white/[0.07] overflow-hidden">
        <div className="px-5 py-4 border-b border-white/[0.06] flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-dark-surface-container-low/40">
          <div>
            <h2 className="text-base font-semibold text-white">
              Approval Queue &amp; Application Tracker
            </h2>
            <p className="text-xs text-slate-400">
              Review tailored resumes and approve auto-apply submissions.
            </p>
          </div>
          <button
            type="button"
            onClick={onScan}
            disabled={loading}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-cyan-accent text-dark-background text-xs font-semibold hover:opacity-90 disabled:opacity-50 transition-opacity self-start sm:self-auto"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{loading ? 'Scanning...' : 'Run Job Scan'}</span>
          </button>
        </div>

        <div className="divide-y divide-white/[0.06]">
          {jobs.map((job) => {
            const isPending = job.status === 'pending_approval';
            const isApplied = job.status === 'applied';

            return (
              <div
                key={job.id}
                className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-white/[0.015] transition-colors"
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h3 className="text-sm sm:text-base font-semibold text-white">
                      {job.title}
                    </h3>
                    <span className="px-2.5 py-0.5 rounded-full text-[11px] font-mono bg-cyan-accent/15 text-cyan-accent border border-cyan-accent/30">
                      {job.match_score}% Match
                    </span>
                    {isApplied && (
                      <span className="px-2.5 py-0.5 rounded-full text-[11px] font-mono bg-emerald-status/15 text-emerald-status border border-emerald-status/30">
                        Applied {job.applied_at ? `• ${job.applied_at}` : ''}
                      </span>
                    )}
                    {job.status === 'skipped' && (
                      <span className="px-2.5 py-0.5 rounded-full text-[11px] font-mono bg-slate-500/15 text-slate-400 border border-white/[0.08]">
                        Skipped
                      </span>
                    )}
                  </div>

                  <div className="text-xs text-slate-300">
                    {job.company} • {job.location} •{' '}
                    <span className="text-emerald-status font-mono">{job.salary}</span>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono text-slate-400">
                    <span className="inline-flex items-center gap-1">
                      <FileText className="w-3.5 h-3.5 text-violet-accent" />
                      Resume: {job.resume}
                    </span>
                    <span>•</span>
                    <span>{job.cover_note}</span>
                  </div>
                </div>

                {isPending && (
                  <div className="flex items-center gap-2.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onSkip(job.id)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium bg-dark-surface-container text-slate-300 hover:text-white border border-white/[0.08] transition-colors"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      Skip
                    </button>
                    <button
                      type="button"
                      onClick={() => onApprove(job.id)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-gradient-to-r from-cyan-accent to-violet-accent text-dark-background hover:opacity-95 transition-opacity"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Approve &amp; Apply
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

