import React, { useEffect, useState } from 'react';
import { ArrowLeft, Download, ShieldAlert, Sparkles } from 'lucide-react';
import { usePlatform } from '../context/PlatformContext';
import {
  GRIEVANCE_STATUS_LIST,
  type EntityId,
  type GrievanceDTO,
  type GrievanceWorkflowStatus,
} from '../types';
import { downloadSingleDocumentPdf } from '../utils/casePdf';

interface Props {
  grievance: GrievanceDTO;
  mode: 'citizen' | 'government';
  onBack: () => void;
}

const CORE_STAGES: readonly GrievanceWorkflowStatus[] = [
  'Submitted',
  'AI Analysed',
  'Under Review',
  'Assigned to Department',
  'In Progress',
  'Action Taken',
  'Resolved',
];

export const GuestGrievanceDetailView: React.FC<Props> = ({ grievance, mode, onBack }) => {
  const {
    guestDepartments,
    guestOfficers,
    assignGuestGrievanceDemo,
    updateGuestGrievanceStatusDemo,
  } = usePlatform();

  const [nextStatus, setNextStatus] = useState<GrievanceWorkflowStatus>(grievance.status);
  const [remarks, setRemarks] = useState('');
  const [rejectionReason, setRejectionReason] = useState('');
  const [assignDeptId, setAssignDeptId] = useState<EntityId | ''>(grievance.departmentId ?? '');
  const [assignOfficerId, setAssignOfficerId] = useState<EntityId | ''>(
    grievance.assignedOfficerId ?? ''
  );
  const [assignNotes, setAssignNotes] = useState('');
  const [simNotice, setSimNotice] = useState<string | null>(null);

  useEffect(() => {
    setNextStatus(grievance.status);
    setAssignDeptId(grievance.departmentId ?? '');
    setAssignOfficerId(grievance.assignedOfficerId ?? '');
  }, [grievance.assignedOfficerId, grievance.departmentId, grievance.id, grievance.status]);

  const isSpecialStatus =
    grievance.status === 'Additional Information Required' ||
    grievance.status === 'Rejected' ||
    grievance.status === 'Reopened';
  const rawIdx = CORE_STAGES.indexOf(grievance.status);
  const activeIdx = rawIdx >= 0 ? rawIdx : grievance.status === 'Reopened' ? 4 : 2;
  const analysis = grievance.analysis;

  const handleSimStatus = (e: React.FormEvent) => {
    e.preventDefault();
    updateGuestGrievanceStatusDemo({
      grievanceId: grievance.id,
      status: nextStatus,
      remarks,
      rejectionReason,
    });
    setRemarks('');
    setSimNotice(
      `Simulated Demo Action: Status updated to "${nextStatus}" in guest memory only. Real government records remain untouched.`
    );
  };

  const handleSimAssign = (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignDeptId) return;
    assignGuestGrievanceDemo({
      grievanceId: grievance.id,
      departmentId: assignDeptId,
      officerId: assignOfficerId || null,
      notes: assignNotes,
    });
    setAssignNotes('');
    setSimNotice(
      'Simulated Demo Action: Sample officer assignment updated in guest memory only. No real department dispatch occurred.'
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#102A43] hover:text-[#0D9488] cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" /> Back to list
        </button>
        <span className="text-xs font-semibold text-[#0D9488]">
          Sample Data · Guest Demo Preview
        </span>
      </div>

      {simNotice && (
        <div className="rounded-xl bg-teal-50 border border-teal-200 px-4 py-3 text-xs text-teal-900">
          {simNotice}
        </div>
      )}

      {/* Case Summary Banner */}
      <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <p className="text-xs text-[#64748B]">
              <span className="font-mono font-bold text-[#0D9488] tabular-nums mr-2">{grievance.id}</span>
              <span className="font-semibold text-[#102A43]">{grievance.category}</span>
              <span aria-hidden="true"> · </span>
              <span
                className={
                  grievance.priority === 'Critical'
                    ? 'font-semibold text-red-700'
                    : grievance.priority === 'High'
                      ? 'font-semibold text-amber-700'
                      : 'font-medium text-slate-700'
                }
              >
                {grievance.priority} Priority
              </span>
              {grievance.isOverdue && (
                <>
                  <span aria-hidden="true"> · </span>
                  <span className="font-semibold text-red-700">Overdue SLA (Sample)</span>
                </>
              )}
            </p>
            <h2 className="font-display text-xl font-bold text-[#102A43]">{grievance.title}</h2>
            <p className="text-xs text-[#64748B]">
              {grievance.citizenName || 'Sample Citizen (Demo)'} ·{' '}
              {[grievance.locality, grievance.ward, grievance.constituency, grievance.district]
                .filter(Boolean)
                .join(', ') || 'Andhra Pradesh (Sample)'}{' '}
              · {new Date(grievance.createdAt).toLocaleString()}
            </p>
          </div>

          <div className="text-right">
            <span className="inline-block px-3 py-1.5 rounded-lg bg-[#102A43] text-white text-xs font-semibold">
              {grievance.status}
            </span>
            {grievance.departmentName && (
              <p className="text-[11px] text-[#64748B] mt-1">{grievance.departmentName}</p>
            )}
            <p className="text-[11px] text-[#0D9488] font-medium">
              Officer: {grievance.assignedOfficerName || 'Pending Assignment (Sample)'}
            </p>
          </div>
        </div>

        <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 text-sm text-[#172B4D] leading-relaxed">
          {grievance.description}
        </div>

        {/* 7-Step Visual Timeline */}
        <div className="space-y-3 pt-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] font-bold text-[#102A43] uppercase tracking-wide">
              7-Step Grievance Progress Timeline
            </p>
            {isSpecialStatus && (
              <span
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold ${
                  grievance.status === 'Rejected'
                    ? 'bg-red-100 text-red-800 border border-red-200'
                    : grievance.status === 'Reopened'
                      ? 'bg-amber-100 text-amber-900 border border-amber-200'
                      : 'bg-blue-100 text-blue-900 border border-blue-200'
                }`}
              >
                {grievance.status}
              </span>
            )}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
            {CORE_STAGES.map((stage, idx) => {
              const completed =
                grievance.status === 'Resolved' || (!isSpecialStatus && idx < activeIdx);
              const current = !isSpecialStatus && idx === activeIdx && grievance.status !== 'Resolved';
              return (
                <div
                  key={stage}
                  className={`rounded-lg px-2.5 py-2 border text-[11px] font-medium leading-tight ${
                    completed
                      ? 'bg-teal-50 border-teal-200 text-teal-900'
                      : current
                        ? 'bg-[#102A43] border-[#102A43] text-white'
                        : 'bg-slate-50 border-slate-200 text-slate-500'
                  }`}
                >
                  <span className="block text-[9px] opacity-75">Step {idx + 1}</span>
                  {stage}
                </div>
              );
            })}
          </div>
        </div>

        {grievance.rejectionReason && (
          <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs text-red-800">
            <strong>Sample Rejection Reason:</strong> {grievance.rejectionReason}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: AI Case Summary & Drafts */}
        <div className="lg:col-span-7 space-y-6">
          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-[#102A43] flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-[#0D9488]" />
                  AI-Generated Case Summary (Sample)
                </h3>
                <p className="text-[11px] text-[#64748B]">
                  Advisory triage preview ·{' '}
                  {analysis
                    ? `Confidence: ${analysis.confidence} · Authority: ${analysis.relevantAuthority}`
                    : `Recommended Dept: ${grievance.departmentName || 'General Grievance Cell'}`}
                </p>
              </div>
            </div>

            <p className="text-xs text-[#334155] leading-relaxed">
              {analysis?.problemSummary || grievance.aiSummary || grievance.priorityReason}
            </p>

            {analysis?.needsProfessionalAdvice && (
              <div className="rounded-lg bg-amber-50 border border-amber-200 p-3 flex items-start gap-2 text-xs text-amber-900">
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  AI guidance is informational only and not a substitute for official legal or medical advice.
                </span>
              </div>
            )}

            {analysis && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                  <div>
                    <p className="text-[11px] font-bold text-[#102A43] mb-1.5">Step-by-Step Guidance</p>
                    <ol className="space-y-1.5 text-xs text-[#334155] list-decimal list-inside">
                      {analysis.solutionSteps.map((s, idx) => (
                        <li key={idx}>
                          <strong>{s.title}:</strong> {s.description}
                        </li>
                      ))}
                    </ol>
                  </div>
                  <div>
                    <p className="text-[11px] font-bold text-[#102A43] mb-1.5">Supporting Checklist</p>
                    <ul className="space-y-1 text-xs text-[#334155] list-disc list-inside">
                      {analysis.requiredDocuments.map((d, idx) => (
                        <li key={idx}>{d}</li>
                      ))}
                    </ul>
                    {mode === 'government' && analysis.suggestedAdminActions.length > 0 && (
                      <div className="mt-3">
                        <p className="text-[11px] font-bold text-[#0D9488] mb-1">
                          Suggested Officer Actions
                        </p>
                        <ul className="space-y-1 text-xs text-[#334155] list-disc list-inside">
                          {analysis.suggestedAdminActions.map((a, idx) => (
                            <li key={idx}>{a}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-100 flex flex-wrap gap-2">
                  {analysis.englishDraft && (
                    <button
                      type="button"
                      onClick={() =>
                        void downloadSingleDocumentPdf({
                          caseId: grievance.id,
                          title: `${grievance.title} (Sample English Draft)`,
                          content: analysis.englishDraft,
                          isTelugu: false,
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#102A43] text-white text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Download className="w-3.5 h-3.5" /> English Draft PDF
                    </button>
                  )}
                  {analysis.teluguDraft && (
                    <button
                      type="button"
                      onClick={() =>
                        void downloadSingleDocumentPdf({
                          caseId: grievance.id,
                          title: `${grievance.title} (Sample Telugu Draft)`,
                          content: analysis.teluguDraft,
                          isTelugu: true,
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0D9488] text-white text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Download className="w-3.5 h-3.5" /> తెలుగు డ్రాఫ్ట్ PDF
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        </div>

        {/* Right: Simulated Gov Controls (in Gov Mode) + History */}
        <div className="lg:col-span-5 space-y-6">
          {mode === 'government' && (
            <>
              <form
                onSubmit={handleSimStatus}
                className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3"
              >
                <div>
                  <h3 className="text-sm font-bold text-[#102A43]">
                    Status Update Demonstration
                  </h3>
                  <p className="text-[11px] text-[#64748B]">
                    Simulates workflow updates in guest memory only — no official records are changed.
                  </p>
                </div>
                <select
                  value={nextStatus}
                  onChange={(e) => setNextStatus(e.target.value as GrievanceWorkflowStatus)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs"
                >
                  {GRIEVANCE_STATUS_LIST.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
                {nextStatus === 'Rejected' && (
                  <input
                    type="text"
                    required
                    value={rejectionReason}
                    onChange={(e) => setRejectionReason(e.target.value)}
                    placeholder="Sample reason for rejection"
                    className="w-full px-3 py-2 rounded-lg border border-red-300 text-xs"
                  />
                )}
                <textarea
                  rows={3}
                  required
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  placeholder="Enter demo remarks for citizen timeline…"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs"
                />
                <button
                  type="submit"
                  className="w-full py-2.5 rounded-lg bg-[#102A43] hover:bg-[#1B3A57] text-white text-xs font-semibold cursor-pointer"
                >
                  Simulate Status Update
                </button>
              </form>

              <form
                onSubmit={handleSimAssign}
                className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3"
              >
                <div>
                  <h3 className="text-sm font-bold text-[#102A43]">
                    Officer Assignment Demonstration
                  </h3>
                  <p className="text-[11px] text-[#64748B]">
                    Tests department routing with fictional sample officers.
                  </p>
                </div>
                <select
                  required
                  value={assignDeptId}
                  onChange={(e) => setAssignDeptId(e.target.value ? Number(e.target.value) : '')}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs"
                >
                  <option value="">Select Sample Department…</option>
                  {guestDepartments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
                <select
                  value={assignOfficerId}
                  onChange={(e) => setAssignOfficerId(e.target.value ? Number(e.target.value) : '')}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs"
                >
                  <option value="">Department Queue (Unassigned)</option>
                  {guestOfficers
                    .filter((o) => !assignDeptId || o.departmentId === Number(assignDeptId))
                    .map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.fullName}
                      </option>
                    ))}
                </select>
                <input
                  type="text"
                  value={assignNotes}
                  onChange={(e) => setAssignNotes(e.target.value)}
                  placeholder="Demo assignment note (optional)"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs"
                />
                <button
                  type="submit"
                  className="w-full py-2.5 rounded-lg bg-[#0D9488] hover:bg-[#0F766E] text-white text-xs font-semibold cursor-pointer"
                >
                  Simulate Officer Assignment
                </button>
              </form>
            </>
          )}

          {/* Complete Case History */}
          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
            <h3 className="text-sm font-bold text-[#102A43]">Sample Case History</h3>
            <div className="space-y-3 max-h-[380px] overflow-y-auto pr-1">
              {(grievance.updates ?? []).map((u) => (
                <div key={u.id} className="border-l-2 border-[#0D9488] pl-3 py-0.5 space-y-0.5">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-bold text-[#102A43]">{u.status}</span>
                    <span className="text-[#94A3B8] tabular-nums">
                      {new Date(u.createdAt).toLocaleString()}
                    </span>
                  </div>
                  <p className="text-[11px] font-medium text-[#0D9488]">
                    {u.actorName} ({u.actorRole.replace(/_/g, ' ')})
                  </p>
                  <p className="text-xs text-[#334155]">{u.officialRemarks}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
