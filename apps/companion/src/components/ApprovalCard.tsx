import React from 'react';
import { Check, ShieldAlert, X } from 'lucide-react';
import { PendingApproval } from '../types/events';

interface ApprovalCardProps {
  approval: PendingApproval;
  onDecide: (approval: PendingApproval, approved: boolean) => void;
}

export const ApprovalCard: React.FC<ApprovalCardProps> = ({ approval, onDecide }) => {
  const isPending = approval.status === 'pending';
  const isSubmitting = approval.status === 'submitting';

  return (
    <div
      className="rounded-2xl border border-[#FDE047] bg-[#FEFCE8] p-3.5 text-sm shadow-xs"
      role="region"
      aria-label="Action approval request"
    >
      <div className="flex items-start gap-2.5">
        <ShieldAlert
          className="mt-0.5 h-4 w-4 shrink-0 text-[#92400E]"
          aria-hidden="true"
        />
        <div className="min-w-0 flex-1">
          <div className="font-semibold text-[#1C1917]">Approval Required</div>
          <p className="mt-0.5 break-words text-xs leading-relaxed text-[#57534E]">
            {approval.summary}
          </p>

          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            {isPending || isSubmitting ? (
              <>
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => onDecide(approval, true)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#FB7185] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#F43F5E] disabled:opacity-60"
                >
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{isSubmitting ? 'Approving...' : 'Approve'}</span>
                </button>
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => onDecide(approval, false)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#E7DFD6] bg-white px-3 py-1.5 text-xs font-semibold text-[#1C1917] hover:bg-[#FAF7F4] disabled:opacity-60"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Reject</span>
                </button>
              </>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full border border-[#E7DFD6] bg-white px-2.5 py-0.5 text-xs font-medium text-[#57534E]">
                {approval.status === 'approved' ? 'Approved' : 'Rejected'}
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

