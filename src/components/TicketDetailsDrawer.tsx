import React, { useEffect, useState } from 'react';
import { CheckCircle2, Trash2, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useSignedUrl } from '../lib/useSignedUrl';
import { Ticket, TicketStatus } from '../types';
import {
  formatCategoryLabel,
  formatDateTime,
  priorityTextClass,
  statusTextClass,
} from '../utils/format';

interface TicketDetailsDrawerProps {
  ticket: Ticket | null;
  onClose: () => void;
}

const STATUS_OPTIONS: TicketStatus[] = ['Pending', 'In Progress', 'Resolved'];

export const TicketDetailsDrawer: React.FC<TicketDetailsDrawerProps> = ({ ticket, onClose }) => {
  const { updateTicketStatus, deleteTicket } = useApp();
  const [nextStatus, setNextStatus] = useState<TicketStatus>('Pending');
  const [note, setNote] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const signedPhotoUrl = useSignedUrl(ticket?.photoPath, ticket?.photoDataUrl);

  useEffect(() => {
    if (ticket) {
      setNextStatus(ticket.status);
      setNote('');
      setValidationError(null);
      setSavedNotice(null);
      setConfirmDelete(false);
    }
  }, [ticket?.id, ticket?.status]);

  useEffect(() => {
    if (!ticket) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [ticket, onClose]);

  if (!ticket) return null;

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setValidationError(null);
    setSavedNotice(null);

    if (nextStatus === ticket.status && !note.trim()) {
      setValidationError('Select a new status or enter a progress note to record an update.');
      return;
    }

    if (nextStatus === 'Resolved' && note.trim().length < 6) {
      setValidationError('Please enter a brief resolution note describing the action taken before marking this ticket Resolved.');
      return;
    }

    updateTicketStatus(ticket.id, nextStatus, note);
    setNote('');
    setSavedNotice(`Updated to ${nextStatus} and logged to status history.`);
  };

  return (
    <div
      className="no-print fixed inset-0 z-50 flex justify-end bg-[#102A43]/35"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ticket-drawer-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside className="relative w-full max-w-xl bg-white h-full overflow-y-auto border-l border-slate-200 flex flex-col">
        {/* Header */}
        <div className="sticky top-0 z-10 bg-white border-b border-slate-200 px-6 py-4 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs text-[#64748B] flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span className="font-mono font-semibold text-sm text-[#102A43] tabular-nums">
                {ticket.id}
              </span>
              <span aria-hidden="true">·</span>
              <span className={priorityTextClass(ticket.priority)}>{ticket.priority} Priority</span>
              <span aria-hidden="true">·</span>
              <span className={statusTextClass(ticket.status)}>{ticket.status}</span>
              {ticket.isDemo && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Demo record</span>
                </>
              )}
            </p>
            <h2
              id="ticket-drawer-title"
              className="mt-1 font-display text-lg font-bold text-[#102A43] leading-snug"
            >
              {ticket.description}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close ticket details"
            className="p-2 rounded-lg text-slate-500 hover:text-[#102A43] hover:bg-slate-100 transition-colors shrink-0"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 space-y-7 flex-1">
          {/* Compact 3-step progress bar */}
          {(() => {
            const stages: Array<{ key: TicketStatus; label: string }> = [
              { key: 'Pending', label: 'Submitted' },
              { key: 'In Progress', label: 'In Progress' },
              { key: 'Resolved', label: 'Resolved' },
            ];
            const activeIdx = stages.findIndex((s) => s.key === ticket.status);
            return (
              <div className="grid grid-cols-3 gap-2">
                {stages.map((stage, idx) => {
                  const done = ticket.status === 'Resolved' || idx < activeIdx;
                  const current = ticket.status !== 'Resolved' && idx === activeIdx;
                  return (
                    <div
                      key={stage.key}
                      className={`rounded-lg px-3 py-2 border text-[11px] font-semibold text-center ${
                        done
                          ? 'bg-teal-50 border-teal-200 text-teal-900'
                          : current
                            ? 'bg-[#102A43] border-[#102A43] text-white'
                            : 'bg-slate-50 border-slate-200 text-slate-500'
                      }`}
                    >
                      <span className="block text-[9px] font-normal opacity-75">Step {idx + 1}</span>
                      {stage.label}
                    </div>
                  );
                })}
              </div>
            );
          })()}

          {/* Core metadata grid */}
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4 text-sm">
            <div>
              <dt className="text-xs font-medium text-[#64748B]">Department</dt>
              <dd className="mt-0.5 font-semibold text-[#102A43]">{ticket.department}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-[#64748B]">AI Classification</dt>
              <dd className="mt-0.5 font-medium text-[#172B4D]">
                {formatCategoryLabel(ticket.category)}
              </dd>
            </div>
            {ticket.district && (
              <div>
                <dt className="text-xs font-medium text-[#64748B]">District</dt>
                <dd className="mt-0.5 font-medium text-[#172B4D]">{ticket.district}</dd>
              </div>
            )}
            {ticket.constituency && (
              <div>
                <dt className="text-xs font-medium text-[#64748B]">Constituency</dt>
                <dd className="mt-0.5 font-medium text-[#172B4D]">{ticket.constituency}</dd>
              </div>
            )}
            <div>
              <dt className="text-xs font-medium text-[#64748B]">Location / Locality</dt>
              <dd className="mt-0.5 font-medium text-[#172B4D]">{ticket.location}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-[#64748B]">Ward</dt>
              <dd className="mt-0.5 font-medium text-[#172B4D]">{ticket.ward}</dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-xs font-medium text-[#64748B]">Submitted</dt>
              <dd className="mt-0.5 font-medium text-[#172B4D] tabular-nums">
                {formatDateTime(ticket.createdAt)}
              </dd>
            </div>
          </dl>

          {/* Original citizen statement & priority rationale */}
          <div className="space-y-4 pt-5 border-t border-slate-200">
            <div>
              <h3 className="text-xs font-semibold text-[#64748B]">Original citizen report</h3>
              <p className="mt-1.5 text-sm text-[#172B4D] leading-relaxed bg-[#F5F7FA] border border-slate-200 rounded-lg p-3.5">
                {ticket.originalComplaint}
              </p>
            </div>
            <div>
              <h3 className="text-xs font-semibold text-[#64748B]">Priority explanation</h3>
              <p className="mt-1 text-sm text-[#172B4D] leading-relaxed">{ticket.priorityReason}</p>
            </div>
          </div>

          {/* Attached photo */}
          {signedPhotoUrl && (
            <div className="pt-5 border-t border-slate-200">
              <h3 className="text-xs font-semibold text-[#64748B] mb-2">Attached photo</h3>
              <img
                src={signedPhotoUrl}
                alt={`Uploaded evidence for ${ticket.id}`}
                referrerPolicy="no-referrer"
                className="w-full max-h-64 object-cover rounded-lg border border-slate-200 bg-slate-100"
              />
            </div>
          )}

          {/* Update status form */}
          <form onSubmit={handleSave} className="pt-5 border-t border-slate-200 space-y-4">
            <h3 className="font-display text-sm font-bold text-[#102A43]">Update ticket status</h3>
            <p className="text-xs text-[#64748B]">
              Tickets are never resolved automatically by AI. Only an official update changes ticket status.
            </p>

            <div>
              <label htmlFor="ticket-status-select" className="block text-xs font-medium text-[#172B4D] mb-1.5">
                Status
              </label>
              <select
                id="ticket-status-select"
                value={nextStatus}
                onChange={(e) => {
                  setNextStatus(e.target.value as TicketStatus);
                  setValidationError(null);
                  setSavedNotice(null);
                }}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#172B4D] focus:border-[#102A43] focus:outline-none focus:ring-2 focus:ring-[#102A43]/15"
              >
                {STATUS_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="ticket-status-note" className="block text-xs font-medium text-[#172B4D] mb-1.5">
                {nextStatus === 'Resolved' ? 'Resolution note (required)' : 'Action / inspection note (optional)'}
              </label>
              <textarea
                id="ticket-status-note"
                rows={3}
                value={note}
                onChange={(e) => {
                  setNote(e.target.value);
                  setValidationError(null);
                  setSavedNotice(null);
                }}
                placeholder={
                  nextStatus === 'Resolved'
                    ? 'Summarize the repair completed or verification details...'
                    : 'e.g., Forwarded to ward assistant engineer for field inspection...'
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#172B4D] placeholder:text-slate-400 focus:border-[#102A43] focus:outline-none focus:ring-2 focus:ring-[#102A43]/15"
              />
            </div>

            {validationError && (
              <p role="alert" className="text-xs text-red-700">
                {validationError}
              </p>
            )}

            {savedNotice && (
              <p role="status" className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-700">
                <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                {savedNotice}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="submit"
                className="w-full sm:w-auto px-5 py-2.5 text-sm font-semibold text-white bg-[#102A43] rounded-lg hover:bg-[#173B5E] transition-colors cursor-pointer"
              >
                Save Status Update
              </button>

              {confirmDelete ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      deleteTicket(ticket.id);
                      onClose();
                    }}
                    className="px-3 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg transition-colors cursor-pointer"
                  >
                    Confirm Delete
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-red-700 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  Delete Ticket
                </button>
              )}
            </div>
          </form>

          {/* Status history */}
          <div className="pt-5 border-t border-slate-200">
            <h3 className="font-display text-sm font-bold text-[#102A43] mb-3">Status history</h3>
            <ol className="space-y-4">
              {[...ticket.statusHistory].reverse().map((entry, idx) => (
                <li key={`${entry.timestamp}-${idx}`} className="text-sm">
                  <div className="flex flex-wrap items-center gap-x-2 text-xs">
                    <span className={statusTextClass(entry.status)}>{entry.status}</span>
                    <span aria-hidden="true" className="text-slate-300">·</span>
                    <span className="text-[#64748B] tabular-nums">
                      {formatDateTime(entry.timestamp)}
                    </span>
                  </div>
                  <p className="mt-1 text-sm text-[#172B4D] leading-snug">{entry.note}</p>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </aside>
    </div>
  );
};
