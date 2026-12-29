import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Download,
  ExternalLink,
  FileText,
  Mail,
  Phone,
  RefreshCw,
  ShieldAlert,
  Star,
  Upload,
} from 'lucide-react';
import { usePlatform } from '../context/PlatformContext';
import {
  assignGrievance,
  attachGrievanceDocument,
  deleteGrievanceDocument,
  getGrievanceDetail,
  listStaffDirectory,
  reopenGrievance,
  submitCitizenFeedback,
  updateGrievanceStatus,
} from '../lib/supabaseGovernance';
import {
  GRIEVANCE_STATUS_LIST,
  type EntityId,
  type GrievanceDocDTO,
  type GrievanceDTO,
  type GrievanceWorkflowStatus,
  type PlatformProfile,
} from '../types';
import { apiFetch } from '../utils/api';
import { downloadSingleDocumentPdf } from '../utils/casePdf';

interface Props {
  grievanceId: string;
  mode: 'citizen' | 'government';
  onBack: () => void;
}

export const GrievanceDetailView: React.FC<Props> = ({ grievanceId, mode, onBack }) => {
  const { departments, grievances, isDeptHeadOrAdmin, isStaff, refreshGrievances, profile } =
    usePlatform();
  const [grievance, setGrievance] = useState<GrievanceDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [analyzing, setAnalyzing] = useState(false);

  // Gov controls
  const [nextStatus, setNextStatus] = useState<GrievanceWorkflowStatus>('Under Review');
  const [remarks, setRemarks] = useState('');
  const [rejectionReason, setRejectionReason] = useState('');
  const [assignDeptId, setAssignDeptId] = useState<EntityId | ''>('');
  const [assignOfficerId, setAssignOfficerId] = useState<EntityId | ''>('');
  const [assignNotes, setAssignNotes] = useState('');
  const [staff, setStaff] = useState<PlatformProfile[]>([]);

  // Citizen feedback / reopen
  const [rating, setRating] = useState(5);
  const [feedbackComment, setFeedbackComment] = useState('');
  const [reopenReason, setReopenReason] = useState('');

  const loadDetail = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      setError(null);
      try {
        const detail = await getGrievanceDetail(grievanceId, profile);
        setGrievance(detail);
        setNextStatus(detail.status);
        setAssignDeptId(detail.departmentId ?? '');
        setAssignOfficerId(detail.assignedOfficerId ?? '');
      } catch (err) {
        if (!silent) {
          setError(err instanceof Error ? err.message : 'Could not load grievance.');
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [grievanceId, profile]
  );

  useEffect(() => {
    void loadDetail(false);
  }, [loadDetail]);

  // Keep open detail page automatically updated when Supabase Realtime refreshes context grievances
  const liveSummaryTimestamp = grievances.find((g) => g.id === grievanceId)?.updatedAt;
  useEffect(() => {
    if (!liveSummaryTimestamp) return;
    void loadDetail(true);
  }, [liveSummaryTimestamp, loadDetail]);

  useEffect(() => {
    if (mode === 'government' && isStaff) {
      listStaffDirectory()
        .then((list) => setStaff(list))
        .catch(() => setStaff([]));
    }
  }, [mode, isStaff]);

  const handleAnalyze = async () => {
    setAnalyzing(true);
    setError(null);
    try {
      await apiFetch(`/api/grievances/${encodeURIComponent(grievanceId)}/analyze`, {
        method: 'POST',
      });
      await loadDetail(true);
      await refreshGrievances();
      setNotice('AI analysis refreshed.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI analysis failed.');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleStatusUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!grievance || !profile) return;
    setError(null);
    setNotice(null);
    try {
      const updated = await updateGrievanceStatus({
        grievanceId,
        currentStatus: grievance.status,
        nextStatus,
        remarks,
        rejectionReason: nextStatus === 'Rejected' ? rejectionReason : undefined,
        isPublicToCitizen: true,
        actor: profile,
      });
      setGrievance(updated);
      setRemarks('');
      await refreshGrievances();
      setNotice('Status updated and citizen notified in real time.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update status.');
    }
  };

  const handleAssign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignDeptId || !grievance || !profile) return;
    const dept = departments.find((d) => String(d.id) === String(assignDeptId));
    if (!dept) {
      setError('Selected department was not found.');
      return;
    }
    const officer = assignOfficerId
      ? staff.find((s) => String(s.id) === String(assignOfficerId)) ?? null
      : null;

    setError(null);
    setNotice(null);
    try {
      const updated = await assignGrievance({
        grievanceId,
        currentStatus: grievance.status,
        department: dept,
        officer,
        notes: assignNotes,
        actor: profile,
      });
      setGrievance(updated);
      setAssignNotes('');
      await refreshGrievances();
      setNotice('Grievance assigned successfully.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not assign grievance.');
    }
  };

  const handleUpload = async (file: File | null) => {
    if (!file || !profile) return;
    setError(null);
    try {
      await attachGrievanceDocument({
        grievanceId,
        file,
        actor: profile,
      });
      await loadDetail(true);
      setNotice('Document uploaded and queued for AI extraction.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed.');
    }
  };

  const handleDeleteDoc = async (doc: GrievanceDocDTO) => {
    setError(null);
    try {
      await deleteGrievanceDocument(doc.id, doc.storagePath);
      await loadDetail(true);
      setNotice(`Removed "${doc.originalName}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete document.');
    }
  };

  const handleReopen = async () => {
    if (!grievance || !profile) return;
    setError(null);
    try {
      const updated = await reopenGrievance({
        grievanceId,
        currentStatus: grievance.status,
        reason: reopenReason,
        actor: profile,
      });
      setGrievance(updated);
      setReopenReason('');
      await refreshGrievances();
      setNotice('Grievance reopened and department notified.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not reopen grievance.');
    }
  };

  const handleFeedback = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setError(null);
    try {
      await submitCitizenFeedback({
        grievanceId,
        actor: profile,
        rating,
        comment: feedbackComment,
        resolvedSatisfactorily: rating >= 3,
      });
      await loadDetail(true);
      setNotice('Thank you for your feedback!');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not submit feedback.');
    }
  };

  if (loading) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-sm text-[#64748B]">
        Loading grievance details…
      </div>
    );
  }
  if (!grievance) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-8 space-y-3">
        <p className="text-sm text-red-700">{error || 'Grievance not found.'}</p>
        <button
          type="button"
          onClick={onBack}
          className="text-xs font-semibold text-[#0D9488] cursor-pointer"
        >
          ← Back
        </button>
      </div>
    );
  }

  const analysis = grievance.analysis;
  const latestResolutionUpdate =
    grievance.status === 'Resolved'
      ? (grievance.updates ?? []).find((u) => u.status === 'Resolved')
      : undefined;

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
        <button
          type="button"
          onClick={() => void handleAnalyze()}
          disabled={analyzing}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-[#102A43] hover:bg-slate-50 cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${analyzing ? 'animate-spin' : ''}`} />
          {analyzing ? 'Analyzing…' : analysis ? 'Re-run AI Analysis' : 'Run AI Analysis'}
        </button>
      </div>

      {error && (
        <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-xs text-red-800">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl bg-teal-50 border border-teal-200 px-4 py-3 text-xs text-teal-900">
          {notice}
        </div>
      )}

      {/* Summary Banner */}
      <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-mono font-bold text-[#0D9488] tabular-nums">{grievance.id}</span>
              <span className="px-2 py-0.5 rounded bg-slate-100 text-[#102A43] font-medium">
                {grievance.category}
              </span>
              <span
                className={`px-2 py-0.5 rounded font-semibold ${
                  grievance.priority === 'Critical'
                    ? 'bg-red-100 text-red-800'
                    : grievance.priority === 'High'
                      ? 'bg-amber-100 text-amber-800'
                      : 'bg-slate-100 text-slate-700'
                }`}
              >
                {grievance.priority} Priority
              </span>
              {grievance.isOverdue && (
                <span className="px-2 py-0.5 rounded bg-red-600 text-white font-semibold">
                  Overdue SLA
                </span>
              )}
            </div>
            <h2 className="font-display text-xl font-bold text-[#102A43]">{grievance.title}</h2>
            <p className="text-xs text-[#64748B]">
              Submitted by <strong className="text-[#102A43]">{grievance.citizenName}</strong> ·{' '}
              {[grievance.locality, grievance.ward, grievance.constituency, grievance.district]
                .filter(Boolean)
                .join(', ') || 'Location not specified'}{' '}
              · {new Date(grievance.createdAt).toLocaleString()}
            </p>
            {mode === 'government' && (grievance.citizenEmail || grievance.citizenPhone) && (
              <div className="flex flex-wrap items-center gap-4 pt-1 text-xs text-[#475569]">
                {grievance.citizenEmail && (
                  <span className="inline-flex items-center gap-1">
                    <Mail className="w-3.5 h-3.5 text-[#0D9488]" />
                    {grievance.citizenEmail}
                  </span>
                )}
                {grievance.citizenPhone && (
                  <span className="inline-flex items-center gap-1">
                    <Phone className="w-3.5 h-3.5 text-[#0D9488]" />
                    {grievance.citizenPhone}
                  </span>
                )}
              </div>
            )}
          </div>
          <div className="text-right">
            <span className="inline-block px-3 py-1.5 rounded-lg bg-[#102A43] text-white text-xs font-semibold">
              {grievance.status}
            </span>
            {grievance.departmentName && (
              <p className="text-[11px] text-[#64748B] mt-1">{grievance.departmentName}</p>
            )}
            {grievance.assignedOfficerName && (
              <p className="text-[11px] text-[#0D9488] font-medium">
                Officer: {grievance.assignedOfficerName}
              </p>
            )}
          </div>
        </div>

        <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 text-sm text-[#172B4D] whitespace-pre-wrap leading-relaxed">
          {grievance.description}
        </div>

        {/* 7-Step Visual Workflow Timeline */}
        {(() => {
          const coreStages: GrievanceWorkflowStatus[] = [
            'Submitted',
            'AI Analysed',
            'Under Review',
            'Assigned to Department',
            'In Progress',
            'Action Taken',
            'Resolved',
          ];
          const isSpecialStatus =
            grievance.status === 'Additional Information Required' ||
            grievance.status === 'Rejected' ||
            grievance.status === 'Reopened';
          const rawIdx = coreStages.indexOf(grievance.status);
          const activeIdx = rawIdx >= 0 ? rawIdx : grievance.status === 'Reopened' ? 4 : 2;
          return (
            <div className="space-y-3 pt-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[11px] font-bold text-[#102A43] uppercase tracking-wide">
                  Case Progress Timeline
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
                {coreStages.map((stage, idx) => {
                  const completed =
                    grievance.status === 'Resolved' || (!isSpecialStatus && idx < activeIdx);
                  const current =
                    !isSpecialStatus && idx === activeIdx && grievance.status !== 'Resolved';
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
          );
        })()}

        {grievance.status === 'Resolved' && (
          <div className="rounded-xl bg-teal-50 border border-teal-200 p-4 flex items-start gap-2.5 text-xs text-teal-950">
            <CheckCircle2 className="w-4 h-4 text-[#0D9488] shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <p className="font-bold">
                Official Resolution Recorded
                {grievance.resolvedAt
                  ? ` · ${new Date(grievance.resolvedAt).toLocaleString()}`
                  : ''}
              </p>
              <p>
                {latestResolutionUpdate?.officialRemarks ||
                  'Case marked as Resolved by the assigned government authority.'}
              </p>
            </div>
          </div>
        )}

        {grievance.rejectionReason && (
          <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs text-red-800">
            <strong>Rejection Reason:</strong> {grievance.rejectionReason}
          </div>
        )}
      </div>

      {/* Main Split Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: AI Guidance + Drafts + Attachments */}
        <div className="lg:col-span-7 space-y-6">
          {analysis && (
            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-[#102A43]">AI Analysis &amp; Recommendations</h3>
                  <p className="text-[11px] text-[#64748B]">
                    Advisory only · Confidence: {analysis.confidence} · Authority:{' '}
                    {analysis.relevantAuthority}
                  </p>
                  {analysis.recommendedDepartmentName && (
                    <p className="text-[11px] text-[#0D9488] font-semibold mt-0.5">
                      Suggested Department: {analysis.recommendedDepartmentName} · Suggested Priority:{' '}
                      {analysis.recommendedPriority}
                    </p>
                  )}
                </div>
              </div>

              {analysis.needsProfessionalAdvice && (
                <div className="rounded-lg bg-amber-50 border border-amber-200 p-3 flex items-start gap-2 text-xs text-amber-900">
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    AI guidance is informational only and not a substitute for professional legal or
                    medical advice. {analysis.professionalAdviceReason}
                  </span>
                </div>
              )}

              <p className="text-xs text-[#334155] leading-relaxed">{analysis.problemSummary}</p>

              {analysis.duplicateGrievanceIds.length > 0 && mode === 'government' && (
                <div className="rounded-lg bg-indigo-50 border border-indigo-200 p-3 text-xs text-indigo-900 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    Potential similar grievances detected (never auto-merged):{' '}
                    {analysis.duplicateGrievanceIds.join(', ')}
                  </span>
                </div>
              )}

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
                  <p className="text-[11px] font-bold text-[#102A43] mb-1.5">Required Documents</p>
                  <ul className="space-y-1 text-xs text-[#334155] list-disc list-inside">
                    {analysis.requiredDocuments.map((d, idx) => (
                      <li key={idx}>{d}</li>
                    ))}
                  </ul>
                  {mode === 'government' && analysis.suggestedAdminActions.length > 0 && (
                    <div className="mt-3">
                      <p className="text-[11px] font-bold text-[#0D9488] mb-1">
                        Suggested Officer Actions (Advisory)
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

              {analysis.groundedSources.length > 0 && (
                <div className="pt-2 border-t border-slate-100 flex flex-wrap gap-2">
                  {analysis.groundedSources.map((src, i) => (
                    <a
                      key={i}
                      href={src.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] text-[#0D9488] hover:underline"
                    >
                      {src.title} <ExternalLink className="w-3 h-3" />
                    </a>
                  ))}
                </div>
              )}

              {/* Bilingual Drafts */}
              <div className="pt-3 border-t border-slate-100 flex flex-wrap gap-2">
                {analysis.englishDraft && (
                  <button
                    type="button"
                    onClick={() =>
                      void downloadSingleDocumentPdf({
                        caseId: grievance.id,
                        title: `${grievance.title} (English Draft)`,
                        content: analysis.englishDraft,
                        isTelugu: false,
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#102A43] text-white text-xs font-semibold cursor-pointer"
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
                        title: `${grievance.title} (Telugu Draft)`,
                        content: analysis.teluguDraft,
                        isTelugu: true,
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0D9488] text-white text-xs font-semibold cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" /> తెలుగు డ్రాఫ్ట్ PDF
                  </button>
                )}
                {mode === 'government' && analysis.officialResponseDraft && (
                  <button
                    type="button"
                    onClick={() => setRemarks(analysis.officialResponseDraft)}
                    className="px-3 py-1.5 rounded-lg border border-teal-300 bg-teal-50 text-teal-900 text-xs font-semibold cursor-pointer"
                  >
                    Use Official Response Draft in Remarks
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Documents */}
          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#102A43] flex items-center gap-2">
                <FileText className="w-4 h-4 text-[#0D9488]" />
                Supporting Documents ({grievance.documents?.length ?? 0})
              </h3>
              <label className="inline-flex items-center gap-1 text-xs font-semibold text-[#0D9488] hover:underline cursor-pointer">
                <Upload className="w-3.5 h-3.5" /> Upload
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,application/pdf"
                  className="hidden"
                  onChange={(e) => {
                    void handleUpload(e.target.files?.[0] ?? null);
                    e.target.value = '';
                  }}
                />
              </label>
            </div>
            {!grievance.documents || grievance.documents.length === 0 ? (
              <p className="text-xs text-[#64748B]">No documents attached yet.</p>
            ) : (
              <div className="space-y-2.5">
                {grievance.documents.map((d) => (
                  <div
                    key={String(d.id)}
                    className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#102A43] truncate">
                        {d.originalName}
                      </span>
                      <div className="flex items-center gap-3 shrink-0">
                        {d.signedUrl && (
                          <a
                            href={d.signedUrl}
                            target="_blank"
                            rel="noreferrer"
                            download={d.originalName}
                            className="text-xs font-medium text-[#0D9488] hover:underline"
                          >
                            Open / Download
                          </a>
                        )}
                        {(mode === 'citizen' || isDeptHeadOrAdmin) && (
                          <button
                            type="button"
                            onClick={() => void handleDeleteDoc(d)}
                            className="text-xs font-medium text-red-700 hover:underline cursor-pointer"
                          >
                            Delete
                          </button>
                        )}
                      </div>
                    </div>
                    {d.extraction && (
                      <p className="text-[11px] text-[#475569]">
                        <strong>AI Extraction ({d.extraction.detectedDocumentType}):</strong>{' '}
                        {d.extraction.summary}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right: Officer Controls / Citizen Actions + Case History */}
        <div className="lg:col-span-5 space-y-6">
          {mode === 'government' && isStaff && (
            <>
              <form
                onSubmit={(e) => void handleStatusUpdate(e)}
                className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3"
              >
                <h3 className="text-sm font-bold text-[#102A43]">Update Workflow Status</h3>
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
                    placeholder="Mandatory reason for rejection"
                    className="w-full px-3 py-2 rounded-lg border border-red-300 text-xs"
                  />
                )}
                <textarea
                  rows={3}
                  required
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  placeholder="Enter official remarks, action taken, or resolution explanation visible to citizen…"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs"
                />
                <button
                  type="submit"
                  className="w-full py-2.5 rounded-lg bg-[#102A43] hover:bg-[#1B3A57] text-white text-xs font-semibold cursor-pointer"
                >
                  Save Status &amp; Notify Citizen
                </button>
              </form>

              {isDeptHeadOrAdmin && (
                <form
                  onSubmit={(e) => void handleAssign(e)}
                  className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3"
                >
                  <h3 className="text-sm font-bold text-[#102A43]">Assign Department &amp; Officer</h3>
                  <select
                    required
                    value={String(assignDeptId)}
                    onChange={(e) => setAssignDeptId(e.target.value || '')}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs"
                  >
                    <option value="">Select Department…</option>
                    {departments.map((d) => (
                      <option key={String(d.id)} value={String(d.id)}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={String(assignOfficerId)}
                    onChange={(e) => setAssignOfficerId(e.target.value || '')}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs"
                  >
                    <option value="">Unassigned (Department Queue)</option>
                    {staff
                      .filter(
                        (s) => !assignDeptId || String(s.departmentId ?? '') === String(assignDeptId)
                      )
                      .map((s) => (
                        <option key={String(s.id)} value={String(s.id)}>
                          {s.fullName} ({s.role.replace(/_/g, ' ')})
                        </option>
                      ))}
                  </select>
                  <input
                    type="text"
                    value={assignNotes}
                    onChange={(e) => setAssignNotes(e.target.value)}
                    placeholder="Assignment note (optional)"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs"
                  />
                  <button
                    type="submit"
                    className="w-full py-2.5 rounded-lg bg-[#0D9488] hover:bg-[#0F766E] text-white text-xs font-semibold cursor-pointer"
                  >
                    Assign Case
                  </button>
                </form>
              )}
            </>
          )}

          {mode === 'citizen' &&
            (grievance.status === 'Resolved' || grievance.status === 'Rejected') && (
              <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
                {grievance.status === 'Resolved' && !grievance.feedback && (
                  <form onSubmit={(e) => void handleFeedback(e)} className="space-y-3">
                    <h3 className="text-sm font-bold text-[#102A43]">Rate Resolution</h3>
                    <div className="flex items-center gap-1">
                      {[1, 2, 3, 4, 5].map((n) => (
                        <button
                          key={n}
                          type="button"
                          onClick={() => setRating(n)}
                          className="cursor-pointer"
                        >
                          <Star
                            className={`w-5 h-5 ${
                              n <= rating ? 'fill-amber-400 text-amber-400' : 'text-slate-300'
                            }`}
                          />
                        </button>
                      ))}
                    </div>
                    <textarea
                      rows={2}
                      value={feedbackComment}
                      onChange={(e) => setFeedbackComment(e.target.value)}
                      placeholder="Share your feedback…"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs"
                    />
                    <button
                      type="submit"
                      className="px-4 py-2 rounded-lg bg-[#0D9488] text-white text-xs font-semibold cursor-pointer"
                    >
                      Submit Feedback
                    </button>
                  </form>
                )}
                {grievance.feedback && (
                  <p className="text-xs text-teal-800 bg-teal-50 border border-teal-200 rounded-lg p-3">
                    Feedback recorded: <strong>{grievance.feedback.rating}/5</strong>{' '}
                    {grievance.feedback.comment ? `— ${grievance.feedback.comment}` : ''}
                  </p>
                )}
                <div className="pt-3 border-t border-slate-100 space-y-2">
                  <p className="text-xs font-semibold text-[#102A43]">Issue not fully resolved?</p>
                  <input
                    type="text"
                    value={reopenReason}
                    onChange={(e) => setReopenReason(e.target.value)}
                    placeholder="Reason to reopen grievance"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => void handleReopen()}
                    className="px-3 py-1.5 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 text-xs font-semibold cursor-pointer"
                  >
                    Reopen Grievance
                  </button>
                </div>
              </div>
            )}

          {/* Complete Case History Timeline */}
          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
            <h3 className="text-sm font-bold text-[#102A43]">Complete Case History</h3>
            <div className="space-y-3 max-h-[420px] overflow-y-auto pr-1">
              {(grievance.updates ?? []).map((u) => (
                <div key={String(u.id)} className="border-l-2 border-[#0D9488] pl-3 py-0.5 space-y-0.5">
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
