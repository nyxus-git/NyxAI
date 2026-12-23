import React from 'react';
import { CheckCircle2, Clock, Loader2, XCircle } from 'lucide-react';
import { TaskEntry } from '../types/events';

interface TaskListProps {
  tasks: TaskEntry[];
  mode?: 'agent' | 'companion';
}

const STATUS_META: Record<
  TaskEntry['status'],
  { label: string; badgeClass: string; Icon: React.FC<{ className?: string }> }
> = {
  queued: {
    label: 'Queued',
    badgeClass: 'border-[#E7DFD6] bg-[#FAF7F4] text-[#57534E]',
    Icon: Clock,
  },
  running: {
    label: 'Running',
    badgeClass: 'border-[#FDE047] bg-[#FEFCE8] text-[#854D0E]',
    Icon: ({ className }) => <Loader2 className={`${className ?? ''} animate-spin`} />,
  },
  success: {
    label: 'Done',
    badgeClass: 'border-emerald-200 bg-emerald-50 text-emerald-800',
    Icon: CheckCircle2,
  },
  failed: {
    label: 'Failed',
    badgeClass: 'border-[#FECDD3] bg-[#FFF1F2] text-[#9F1239]',
    Icon: XCircle,
  },
};

export const TaskList: React.FC<TaskListProps> = ({ tasks, mode = 'agent' }) => {
  if (tasks.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center px-6 py-10 text-center">
        <p className="text-xs font-medium text-[#57534E]">No active tasks yet.</p>
        <p className="mt-1 text-[11px] text-[#57534E]/80">
          {mode === 'companion'
            ? 'Switch to Agent mode to execute tools and track tasks.'
            : 'Task progress from NyxAI appears here automatically.'}
        </p>
      </div>
    );
  }

  return (
    <ul className="space-y-2 p-3" aria-label="Task updates">
      {[...tasks].reverse().map((task) => {
        const meta = STATUS_META[task.status];
        const Icon = meta.Icon;
        return (
          <li
            key={task.id}
            className="rounded-xl border border-[#E7DFD6] bg-[#FAF7F4] p-3"
          >
            <div className="flex items-start justify-between gap-2">
              <span className="min-w-0 flex-1 break-words text-xs font-medium text-[#1C1917]">
                {task.title}
              </span>
              <span
                className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${meta.badgeClass}`}
              >
                <Icon className="h-3 w-3" aria-hidden="true" />
                <span>{meta.label}</span>
              </span>
            </div>
            <div className="mt-1 text-[11px] text-[#57534E]">{task.updatedAt}</div>
          </li>
        );
      })}
    </ul>
  );
};

