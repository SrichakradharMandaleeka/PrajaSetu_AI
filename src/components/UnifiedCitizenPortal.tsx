import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Bot,
  Building2,
  CheckCircle2,
  Clock,
  FilePlus2,
  FolderOpen,
  LayoutDashboard,
  Mic,
  MicOff,
  RefreshCw,
  Scale,
  Settings,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { usePlatform } from '../context/PlatformContext';
import { AP_DISTRICTS } from '../data/demoData';
import { createGrievance, updateMyProfile } from '../lib/supabaseGovernance';
import { deleteFileFromStorage, uploadFileToStorage } from '../lib/supabaseStorage';
import {
  GRIEVANCE_CATEGORY_LIST,
  type Department,
  type GrievanceDTO,
  type LanguageMode,
} from '../types';
import { fileToDataUrl } from '../utils/casePdf';
import { useSpeechRecognition } from '../utils/speech';
import { AgenticVoiceWorkspace } from './AgenticVoiceWorkspace';
import { GrievanceDetailView } from './GrievanceDetailView';
import { GuestGrievanceDetailView } from './GuestGrievanceDetailView';
import { LegalFirstAid } from './LegalFirstAid';

const CATEGORY_TO_DEPT: Record<string, Department> = {
  'Legal Assistance': 'Home / Police',
  Healthcare: 'Other Local Authorities',
  Education: 'Other Local Authorities',
  Agriculture: 'Other Local Authorities',
  'Public Infrastructure': 'Roads and Buildings',
  'Water and Sanitation': 'Water Supply',
  Electricity: 'Energy',
  'Government Schemes': 'Municipal Administration',
  'Public Safety': 'Home / Police',
  'Other Public Grievances': 'Other Local Authorities',
};

type CitizenTab = 'dashboard' | 'submit' | 'grievances' | 'legal' | 'profile';

export const UnifiedCitizenPortal: React.FC = () => {
  const {
    profile,
    supabaseUser,
    isGuestMode,
    isSuperAdmin,
    setActivePortal,
    schemaSetupRequired,
    retrySchemaCheck,
    grievances,
    guestGrievances,
    addGuestGrievanceDemo,
    exitGuestToAuth,
    notifications,
    selectedGrievanceId,
    setSelectedGrievanceId,
    refreshGrievances,
    refreshProfile,
  } = usePlatform();
  const { language: appLanguage, setLanguage: setAppLanguage } = useApp();

  const isGuestOnly = Boolean(isGuestMode && !profile && !supabaseUser);
  const [adminCitizenScope, setAdminCitizenScope] = useState<'my_complaints' | 'all_state'>('my_complaints');

  const myGrievancesCount = useMemo(() => {
    if (!profile) return 0;
    const myId = String(profile.id);
    return grievances.filter((g) => String(g.citizenProfileId) === myId).length;
  }, [grievances, profile]);

  const activeGrievances = useMemo(() => {
    if (isGuestOnly) return guestGrievances;
    if (isSuperAdmin && adminCitizenScope === 'my_complaints') {
      const myId = String(profile?.id);
      return grievances.filter((g) => String(g.citizenProfileId) === myId);
    }
    return grievances;
  }, [isGuestOnly, guestGrievances, isSuperAdmin, adminCitizenScope, profile?.id, grievances]);

  const [tab, setTab] = useState<CitizenTab>('dashboard');
  const [reportMode, setReportMode] = useState<'form' | 'voice'>('form');
  const [filterStatus, setFilterStatus] = useState<'all' | 'pending' | 'resolved'>('all');
  const [pfError, setPfError] = useState<string | null>(null);
  const [retryingSchema, setRetryingSchema] = useState(false);

  // Submission form state
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<string>('Public Infrastructure');
  const [subcategory, setSubcategory] = useState('');
  const [district, setDistrict] = useState(profile?.district || '');
  const [constituency, setConstituency] = useState(profile?.constituency || '');
  const [ward, setWard] = useState('');
  const [locality, setLocality] = useState('');
  const [language, setLanguage] = useState<LanguageMode>(profile?.preferredLanguage || 'english');
  const [files, setFiles] = useState<
    Array<{
      name: string;
      dataUrl: string;
      mimeType?: string;
      sizeBytes?: number;
      storagePath?: string;
      signedUrl?: string | null;
      recordId?: string | null;
    }>
  >([]);
  const [draftSubmissionId, setDraftSubmissionId] = useState(() =>
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `submission-${Date.now()}`
  );
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submittedAck, setSubmittedAck] = useState<GrievanceDTO | null>(null);

  // Profile form state
  const [pfName, setPfName] = useState(profile?.fullName || '');
  const [pfPhone, setPfPhone] = useState(profile?.phone || '');
  const [pfDistrict, setPfDistrict] = useState(profile?.district || '');
  const [pfConst, setPfConst] = useState(profile?.constituency || '');
  const [pfLang, setPfLang] = useState<LanguageMode>(profile?.preferredLanguage || 'english');
  const [pfSaved, setPfSaved] = useState(false);

  useEffect(() => {
    if (!profile) return;
    setPfName(profile.fullName || '');
    setPfPhone(profile.phone || '');
    setPfDistrict(profile.district || '');
    setPfConst(profile.constituency || '');
    setPfLang(profile.preferredLanguage || 'english');
    if (profile.district && !district) setDistrict(profile.district);
    if (profile.constituency && !constituency) setConstituency(profile.constituency);
    if (profile.preferredLanguage) setLanguage(profile.preferredLanguage);
  }, [profile]);

  const [usedVoice, setUsedVoice] = useState(false);
  const [autoDetectFormLang, setAutoDetectFormLang] = useState(true);
  const [pendingVoiceDraft, setPendingVoiceDraft] = useState<{
    text: string;
    detectedLanguage: LanguageMode;
    languageLabel: string;
  } | null>(null);

  const {
    isListening: listening,
    isTranscribing,
    interimTranscript,
    audioLevel,
    durationMs: recordingDurationMs,
    detectedLanguageLabel,
    error: micError,
    clearError: clearMicError,
    supported: speechSupported,
    startListening: startMic,
    stopListening: stopMic,
    retry: retryMic,
  } = useSpeechRecognition({
    language,
    autoDetect: autoDetectFormLang,
    onDetectedLanguage: (detectedLang) => {
      if (autoDetectFormLang) {
        setLanguage(detectedLang);
      }
    },
    onFinalTranscript: (chunk, meta) => {
      const detectedLang = meta?.detectedLanguage || language;
      const label =
        meta?.languageLabel ||
        (detectedLang === 'telugu'
          ? 'తెలుగు (Telugu)'
          : detectedLang === 'tenglish'
            ? 'Tenglish (Telugu + English)'
            : 'English');
      if (autoDetectFormLang) {
        setLanguage(detectedLang);
      }
      setPendingVoiceDraft({
        text: chunk.trim(),
        detectedLanguage: detectedLang,
        languageLabel: label,
      });
    },
  });

  const stats = useMemo(() => {
    const resolved = activeGrievances.filter((g) => g.status === 'Resolved').length;
    const pending = activeGrievances.filter(
      (g) => g.status !== 'Resolved' && g.status !== 'Rejected'
    ).length;
    return { total: activeGrievances.length, pending, resolved };
  }, [activeGrievances]);

  const filteredGrievances = useMemo(() => {
    if (filterStatus === 'pending') {
      return activeGrievances.filter((g) => g.status !== 'Resolved' && g.status !== 'Rejected');
    }
    if (filterStatus === 'resolved') {
      return activeGrievances.filter((g) => g.status === 'Resolved');
    }
    return activeGrievances;
  }, [filterStatus, activeGrievances]);

  const handleSubmitGrievance = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setSubmitError(null);
    setSubmittedAck(null);
    try {
      if (isGuestOnly) {
        const numericSuffix = Math.floor(100 + Math.random() * 899);
        const demoId = `DEMO-AP-${new Date().getFullYear()}-${numericSuffix}`;
        const nowIso = new Date().toISOString();
        const deptName = CATEGORY_TO_DEPT[category] || 'Other Local Authorities';
        const demoGrievance: GrievanceDTO = {
          id: demoId,
          citizenProfileId: 'demo-visitor',
          citizenName: 'Guest Demo Visitor',
          departmentId: null,
          departmentName: deptName,
          assignedOfficerId: null,
          assignedOfficerName: 'Pending Assignment (Sample)',
          title: title.trim() || 'Sample Civic Issue',
          description: description.trim(),
          category,
          subcategory: subcategory.trim() || null,
          district: district.trim() || 'Visakhapatnam',
          constituency: constituency.trim() || 'Demo Constituency',
          ward: ward.trim() || 'Ward 01',
          locality: locality.trim() || 'Sample Locality',
          latitude: null,
          longitude: null,
          priority: 'Normal',
          priorityReason: 'Sample submission created in Guest Demo Mode.',
          status: 'AI Analysed',
          rejectionReason: null,
          inputMode: usedVoice ? 'voice' : 'text',
          language,
          aiSummary: `Sample Demo Summary: Categorized under ${category} and routed to ${deptName} for demonstration.`,
          slaDueAt: null,
          resolvedAt: null,
          createdAt: nowIso,
          updatedAt: nowIso,
          isDemo: true,
          updates: [
            {
              id: Date.now(),
              grievanceId: demoId,
              actorRole: 'citizen',
              actorName: 'Guest Demo Visitor',
              previousStatus: null,
              status: 'Submitted',
              officialRemarks: 'Submitted in Guest Demo Mode (local preview only).',
              isPublicToCitizen: true,
              createdAt: nowIso,
            },
            {
              id: Date.now() + 1,
              grievanceId: demoId,
              actorRole: 'system',
              actorName: 'PrajaSetu AI Triage',
              previousStatus: 'Submitted',
              status: 'AI Analysed',
              officialRemarks: `Sample AI routing matched ${deptName}. Real government records are unaffected.`,
              isPublicToCitizen: true,
              createdAt: nowIso,
            },
          ],
        };
        addGuestGrievanceDemo(demoGrievance);
        setSubmittedAck(demoGrievance);
      } else {
        if (!profile) {
          throw new Error(
            schemaSetupRequired
              ? 'Database tables are not initialized yet. Please run supabase/schema.sql in your Supabase SQL Editor first.'
              : 'Your session is still loading. Please try again in a moment.'
          );
        }
        const created = await createGrievance({
          profile,
          title,
          description,
          category,
          subcategory,
          district,
          constituency,
          ward,
          locality,
          language,
          inputMode: usedVoice ? 'voice' : 'text',
          attachments: files.map((f) => ({
            name: f.name,
            dataUrl: f.dataUrl,
            storagePath: f.storagePath,
            mimeType: f.mimeType,
            sizeBytes: f.sizeBytes,
          })),
        });
        setSubmittedAck(created);
        await refreshGrievances();
      }
      setTitle('');
      setDescription('');
      setSubcategory('');
      setWard('');
      setLocality('');
      setFiles([]);
      setDraftSubmissionId(
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `submission-${Date.now()}`
      );
      setUsedVoice(false);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Could not submit grievance.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddFiles = async (fileList: FileList | null) => {
    if (!fileList) return;
    setSubmitError(null);
    const next = [...files];
    for (const f of Array.from(fileList).slice(0, 5 - next.length)) {
      try {
        if (isGuestOnly) {
          const dataUrl = await fileToDataUrl(f);
          next.push({
            name: `${f.name} (Local Demo Preview)`,
            dataUrl,
            mimeType: f.type,
            sizeBytes: f.size,
          });
        } else {
          const [dataUrl, uploaded] = await Promise.all([
            fileToDataUrl(f),
            uploadFileToStorage({
              featureName: 'grievance-submissions',
              itemId: draftSubmissionId,
              file: f,
              recordInTable: false,
            }),
          ]);
          next.push({
            name: f.name,
            dataUrl,
            mimeType: f.type,
            sizeBytes: f.size,
            storagePath: uploaded?.path,
            signedUrl: uploaded?.signedUrl,
            recordId: uploaded?.recordId,
          });
        }
      } catch (err) {
        setSubmitError(err instanceof Error ? err.message : `Could not attach ${f.name}.`);
      }
    }
    setFiles(next);
  };

  const handleRemoveFile = (index: number) => {
    const target = files[index];
    setFiles((prev) => prev.filter((_, i) => i !== index));
    if (!isGuestOnly && target?.storagePath) {
      void deleteFileFromStorage({ path: target.storagePath, recordId: target.recordId }).catch(
        (err) => {
          console.warn('Could not delete file from Storage:', err);
        }
      );
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setPfSaved(false);
    setPfError(null);
    try {
      setAppLanguage(pfLang);
      if (profile) {
        await updateMyProfile({
          userId: String(profile.id),
          fullName: pfName,
          phone: pfPhone,
          district: pfDistrict,
          constituency: pfConst,
          preferredLanguage: pfLang,
        });
        await refreshProfile();
      }
      setPfSaved(true);
    } catch (err) {
      setPfError(err instanceof Error ? err.message : 'Could not save profile settings.');
    }
  };

  if (selectedGrievanceId) {
    if (isGuestOnly) {
      const demoCase = guestGrievances.find((g) => g.id === selectedGrievanceId);
      if (demoCase) {
        return (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
            <GuestGrievanceDetailView
              grievance={demoCase}
              mode="citizen"
              onBack={() => setSelectedGrievanceId(null)}
            />
          </div>
        );
      }
    }
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
        <GrievanceDetailView
          grievanceId={selectedGrievanceId}
          mode="citizen"
          onBack={() => setSelectedGrievanceId(null)}
        />
      </div>
    );
  }

  const navItems: Array<{ id: CitizenTab; label: string; icon: React.ReactNode }> = [
    { id: 'dashboard', label: 'Home', icon: <LayoutDashboard className="w-4 h-4" /> },
    { id: 'submit', label: 'Report Issue', icon: <FilePlus2 className="w-4 h-4" /> },
    { id: 'grievances', label: 'My Issues', icon: <FolderOpen className="w-4 h-4" /> },
    { id: 'legal', label: 'Legal Help', icon: <Scale className="w-4 h-4" /> },
  ];

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      {schemaSetupRequired && !isGuestOnly && (
        <div className="rounded-2xl bg-amber-50 border border-amber-300 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3 text-xs text-amber-950">
            <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-bold text-sm text-[#102A43]">
                Supabase Governance Schema Setup Required
              </p>
              <p className="leading-relaxed">
                Your Supabase account is authenticated, but the governance tables (
                <code className="font-mono">profiles</code>,{' '}
                <code className="font-mono">grievances</code>,{' '}
                <code className="font-mono">departments</code>) have not been created yet. Run{' '}
                <code className="font-mono font-semibold">supabase/schema.sql</code> once in your
                Supabase SQL Editor to enable real-time complaints synced to the Government Portal.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={retryingSchema}
            onClick={async () => {
              setRetryingSchema(true);
              await retrySchemaCheck();
              setRetryingSchema(false);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#102A43] hover:bg-[#1B3A57] text-white text-xs font-semibold shrink-0 cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${retryingSchema ? 'animate-spin' : ''}`} />
            {retryingSchema ? 'Checking…' : 'Retry Connection'}
          </button>
        </div>
      )}

      {/* Citizen Navigation Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {navItems.map((item) => {
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                active
                  ? 'bg-[#102A43] text-white'
                  : 'bg-white border border-slate-200 text-slate-700 hover:border-[#0D9488]'
              }`}
            >
              {item.icon}
              {item.label}
            </button>
          );
        })}
      </div>

      {/* Home */}
      {tab === 'dashboard' && (
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2.5">
                <h1 className="font-display text-2xl font-bold text-[#102A43]">
                  Welcome,{' '}
                  {profile?.fullName ||
                    supabaseUser?.email?.split('@')[0] ||
                    (isGuestMode ? 'Guest' : 'Citizen')}
                </h1>
                <button
                  type="button"
                  onClick={() => setTab('profile')}
                  title="Settings"
                  aria-label="Settings"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 text-[11px] font-medium text-[#475569] hover:text-[#102A43] hover:border-[#0D9488] transition-colors cursor-pointer"
                >
                  <Settings className="w-3.5 h-3.5" />
                  Settings
                </button>
              </div>
              <p className="text-xs text-[#64748B]">
                Report a problem in your area, track live progress, or get simple legal guidance.
              </p>
            </div>
            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setReportMode('form');
                  setTab('submit');
                }}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#102A43] hover:bg-[#1B3A57] text-white text-xs font-semibold cursor-pointer"
              >
                <FilePlus2 className="w-4 h-4" /> Report an Issue
              </button>
              <button
                type="button"
                onClick={() => {
                  setReportMode('voice');
                  setTab('submit');
                }}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0D9488] hover:bg-[#0F766E] text-white text-xs font-semibold cursor-pointer"
              >
                <Mic className="w-4 h-4" /> AI Voice Assistant
              </button>
              <button
                type="button"
                onClick={() => setTab('legal')}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white border border-slate-300 hover:border-[#0D9488] text-[#102A43] text-xs font-semibold cursor-pointer"
              >
                <Scale className="w-4 h-4" /> Legal Help
              </button>
            </div>
          </div>

          {/* KPI Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <button
              type="button"
              onClick={() => {
                setFilterStatus('all');
                setTab('grievances');
              }}
              className="text-left bg-white border border-slate-200 rounded-2xl p-5 hover:border-[#0D9488] transition-colors cursor-pointer"
            >
              <p className="text-xs text-[#64748B] font-medium">
                {isGuestOnly ? 'Sample Issues (Demo)' : 'Total Issues'}
              </p>
              <p className="text-3xl font-bold text-[#102A43] mt-1 tabular-nums">{stats.total}</p>
            </button>
            <button
              type="button"
              onClick={() => {
                setFilterStatus('pending');
                setTab('grievances');
              }}
              className="text-left bg-white border border-slate-200 rounded-2xl p-5 hover:border-amber-400 transition-colors cursor-pointer"
            >
              <p className="text-xs text-[#64748B] font-medium flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-amber-600" /> Pending
              </p>
              <p className="text-3xl font-bold text-[#102A43] mt-1 tabular-nums">{stats.pending}</p>
            </button>
            <button
              type="button"
              onClick={() => {
                setFilterStatus('resolved');
                setTab('grievances');
              }}
              className="text-left bg-white border border-slate-200 rounded-2xl p-5 hover:border-teal-400 transition-colors cursor-pointer"
            >
              <p className="text-xs text-[#64748B] font-medium flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#0D9488]" /> Resolved
              </p>
              <p className="text-3xl font-bold text-[#102A43] mt-1 tabular-nums">
                {stats.resolved}
              </p>
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div
              className={`${
                notifications.length > 0 ? 'lg:col-span-8' : 'lg:col-span-12'
              } bg-white border border-slate-200 rounded-2xl p-5 space-y-4`}
            >
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-[#102A43]">
                  {isGuestOnly ? 'Recent Sample Issues (Demo)' : 'Recent Issues'}
                </h2>
                <button
                  type="button"
                  onClick={() => setTab('grievances')}
                  className="text-xs font-semibold text-[#0D9488] hover:underline cursor-pointer"
                >
                  View all
                </button>
              </div>
              {activeGrievances.length > 0 ? (
                <div className="divide-y divide-slate-100">
                  {activeGrievances.slice(0, 5).map((g) => (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => setSelectedGrievanceId(g.id)}
                      className="w-full text-left py-3 hover:bg-slate-50 rounded-lg px-2 flex items-center justify-between gap-4 cursor-pointer"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-[#102A43] truncate">
                          <span className="font-mono text-[#0D9488] mr-2 tabular-nums">{g.id}</span>
                          {g.title}
                        </p>
                        <p className="text-[11px] text-[#64748B] mt-0.5">
                          {g.category} · {g.departmentName || 'Routing'}
                          {g.isDemo ? ' · Sample Data' : ''}
                        </p>
                      </div>
                      <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-[#102A43] text-[11px] font-semibold shrink-0">
                        {g.status}
                      </span>
                    </button>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-[#64748B] py-6 text-center">
                  No issues yet. Click &ldquo;Report an Issue&rdquo; to submit your first one.
                </p>
              )}
            </div>

            {notifications.length > 0 && (
              <div className="lg:col-span-4 bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
                <h2 className="text-sm font-bold text-[#102A43]">Recent Updates</h2>
                <div className="space-y-2.5">
                  {notifications.slice(0, 5).map((n) => (
                    <button
                      key={String(n.id)}
                      type="button"
                      onClick={() => {
                        if (n.grievanceId) setSelectedGrievanceId(n.grievanceId);
                      }}
                      className={`w-full text-left rounded-xl border p-3 text-xs cursor-pointer ${
                        n.read ? 'bg-white border-slate-200' : 'bg-teal-50/50 border-teal-200'
                      }`}
                    >
                      <p className="font-semibold text-[#102A43]">{n.title}</p>
                      <p className="text-[11px] text-[#475569] mt-0.5">{n.message}</p>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Report Issue (Simple Form | AI Voice Chat) */}
      {tab === 'submit' && (
        <div className="space-y-4">
          <div className="max-w-3xl mx-auto flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-xl font-bold text-[#102A43]">Report an Issue</h2>
              <p className="text-xs text-[#64748B]">
                Fill out the short form or talk to the AI Voice assistant.
              </p>
            </div>
            <div className="inline-flex rounded-xl bg-white border border-slate-200 p-1 gap-1">
              <button
                type="button"
                onClick={() => setReportMode('form')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                  reportMode === 'form'
                    ? 'bg-[#102A43] text-white'
                    : 'text-slate-600 hover:text-[#102A43]'
                }`}
              >
                <FilePlus2 className="w-3.5 h-3.5" /> Simple Form
              </button>
              <button
                type="button"
                onClick={() => setReportMode('voice')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                  reportMode === 'voice'
                    ? 'bg-[#0D9488] text-white'
                    : 'text-slate-600 hover:text-[#102A43]'
                }`}
              >
                <Bot className="w-3.5 h-3.5" /> AI Voice Chat
              </button>
            </div>
          </div>

          {reportMode === 'voice' ? (
            <AgenticVoiceWorkspace
              onOpenGrievance={(id) => {
                setSelectedGrievanceId(id);
              }}
            />
          ) : (
            <div className="max-w-3xl mx-auto bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
              {isGuestOnly && (
                <div className="rounded-xl bg-teal-50 border border-teal-200 px-4 py-3 text-xs text-teal-900 flex flex-wrap items-center justify-between gap-2">
                  <span>
                    <strong>Guest Demo Submission Preview:</strong> Submitting here creates a sample
                    record (DEMO-AP-…) in local preview memory only. Sign in to file an official
                    complaint.
                  </span>
                  <button
                    type="button"
                    onClick={() => exitGuestToAuth('citizen')}
                    className="font-semibold text-[#102A43] underline whitespace-nowrap cursor-pointer"
                  >
                    Login / Register
                  </button>
                </div>
              )}

              {submittedAck && (
                <div className="rounded-xl bg-teal-50 border border-teal-300 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="text-xs text-teal-900">
                    <p className="font-bold">
                      {submittedAck.isDemo
                        ? `Sample Demo Grievance Created! ID: ${submittedAck.id}`
                        : `Grievance submitted! ID: ${submittedAck.id}`}
                    </p>
                    <p className="mt-0.5">
                      {submittedAck.isDemo
                        ? 'Added to your Guest Demo session for tracking preview. Real government databases were not modified.'
                        : 'Saved in Supabase and synced live with the Government Portal. AI analysis & department routing are running now.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedGrievanceId(submittedAck.id)}
                    className="px-3.5 py-2 rounded-lg bg-[#0D9488] text-white text-xs font-semibold shrink-0 cursor-pointer"
                  >
                    Open Case
                  </button>
                </div>
              )}

              {submitError && (
                <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-xs text-red-800">
                  {submitError}
                </div>
              )}

              <form onSubmit={(e) => void handleSubmitGrievance(e)} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-[#102A43] mb-1">
                      Issue Title *
                    </label>
                    <input
                      type="text"
                      required
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="Brief summary of your issue"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#102A43] mb-1">Category</label>
                    <select
                      value={category}
                      onChange={(e) => setCategory(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm"
                    >
                      {GRIEVANCE_CATEGORY_LIST.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-[#102A43] mb-1">
                      Subcategory (optional)
                    </label>
                    <input
                      type="text"
                      value={subcategory}
                      onChange={(e) => setSubcategory(e.target.value)}
                      placeholder="e.g., Drainage overflow, delayed pension"
                      className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs"
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <label className="text-xs font-semibold text-[#102A43]">
                        Preferred Language
                      </label>
                      <button
                        type="button"
                        onClick={() => setAutoDetectFormLang((prev) => !prev)}
                        aria-pressed={autoDetectFormLang}
                        className={`text-[11px] font-semibold cursor-pointer ${
                          autoDetectFormLang ? 'text-[#0D9488]' : 'text-slate-500'
                        }`}
                      >
                        Auto-detect: {autoDetectFormLang ? 'On' : 'Off'}
                      </button>
                    </div>
                    <select
                      value={language}
                      onChange={(e) => {
                        setLanguage(e.target.value as LanguageMode);
                        setAutoDetectFormLang(false);
                      }}
                      className="w-full px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-xs"
                    >
                      <option value="english">English</option>
                      <option value="telugu">తెలుగు (Telugu)</option>
                      <option value="tenglish">Tenglish</option>
                    </select>
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <label className="text-xs font-semibold text-[#102A43]">
                        Detailed Description *
                      </label>
                      {detectedLanguageLabel && (
                        <span className="text-[11px] font-medium text-[#0D9488]">
                          · Detected: {detectedLanguageLabel}
                        </span>
                      )}
                    </div>
                    {speechSupported && (
                      <button
                        type="button"
                        disabled={isTranscribing}
                        onClick={() => {
                          if (listening) {
                            stopMic();
                          } else {
                            clearMicError();
                            setPendingVoiceDraft(null);
                            void startMic();
                          }
                        }}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer disabled:opacity-50 ${
                          listening
                            ? 'bg-red-600 text-white animate-pulse'
                            : 'bg-teal-50 text-[#0D9488] border border-teal-200 hover:bg-teal-100'
                        }`}
                      >
                        {listening ? (
                          <MicOff className="w-3.5 h-3.5" />
                        ) : (
                          <Mic className="w-3.5 h-3.5" />
                        )}
                        {listening
                          ? `Stop Recording (${Math.max(1, Math.round(recordingDurationMs / 1000))}s)`
                          : isTranscribing
                            ? 'Transcribing…'
                            : 'Speak Issue (Telugu / English / Tenglish)'}
                      </button>
                    )}
                  </div>

                  {micError && (
                    <div className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-800 flex flex-wrap items-center justify-between gap-2">
                      <span>{micError}</span>
                      <button
                        type="button"
                        onClick={retryMic}
                        className="px-2.5 py-1 rounded-lg bg-red-700 text-white text-[11px] font-semibold cursor-pointer"
                      >
                        Retry Mic
                      </button>
                    </div>
                  )}

                  {(listening || isTranscribing) && (
                    <div className="rounded-xl bg-teal-50 border border-teal-200 px-3.5 py-2.5 space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] font-semibold text-[#0F766E]">
                        <span>
                          {listening
                            ? 'Listening… Speak naturally in Telugu, English, or Tenglish'
                            : 'Converting your voice into accurate text…'}
                        </span>
                        {listening && (
                          <span className="tabular-nums">
                            {Math.max(1, Math.round(recordingDurationMs / 1000))}s
                          </span>
                        )}
                      </div>
                      {listening && (
                        <div className="h-1.5 w-full rounded-full bg-teal-100 overflow-hidden">
                          <div
                            className="h-full bg-[#0D9488] transition-all duration-100"
                            style={{ width: `${Math.max(8, audioLevel)}%` }}
                          />
                        </div>
                      )}
                      {interimTranscript && (
                        <p className="text-xs text-[#102A43] bg-white border border-teal-200 rounded-lg px-2.5 py-1.5">
                          {interimTranscript}
                        </p>
                      )}
                    </div>
                  )}

                  {pendingVoiceDraft && !listening && !isTranscribing && (
                    <div className="rounded-xl bg-teal-50/70 border border-teal-300 p-3.5 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-bold text-[#102A43]">
                          Edit &amp; Confirm Voice Transcription ({pendingVoiceDraft.languageLabel})
                        </span>
                        <button
                          type="button"
                          onClick={() => setPendingVoiceDraft(null)}
                          className="text-[11px] text-slate-600 hover:text-red-700 cursor-pointer"
                        >
                          Discard
                        </button>
                      </div>
                      <textarea
                        rows={3}
                        value={pendingVoiceDraft.text}
                        onChange={(e) =>
                          setPendingVoiceDraft((prev) =>
                            prev ? { ...prev, text: e.target.value } : null
                          )
                        }
                        className="w-full px-3 py-2 rounded-lg border border-teal-300 bg-white text-sm text-[#102A43]"
                      />
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={!pendingVoiceDraft.text.trim()}
                          onClick={() => {
                            setDescription(pendingVoiceDraft.text.trim());
                            setUsedVoice(true);
                            setPendingVoiceDraft(null);
                          }}
                          className="px-3 py-1.5 rounded-lg bg-[#0D9488] hover:bg-[#0F766E] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                        >
                          Use as Description
                        </button>
                        {description.trim().length > 0 && (
                          <button
                            type="button"
                            disabled={!pendingVoiceDraft.text.trim()}
                            onClick={() => {
                              setDescription((prev) =>
                                `${prev.trim()} ${pendingVoiceDraft.text.trim()}`.trim()
                              );
                              setUsedVoice(true);
                              setPendingVoiceDraft(null);
                            }}
                            className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-[#102A43] text-xs font-medium cursor-pointer"
                          >
                            Append to Description
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setPendingVoiceDraft(null);
                            void startMic();
                          }}
                          className="px-3 py-1.5 rounded-lg border border-teal-300 bg-white text-[#0F766E] text-xs font-medium cursor-pointer"
                        >
                          Re-record
                        </button>
                      </div>
                    </div>
                  )}

                  <textarea
                    rows={4}
                    required
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Explain what happened, since when, and how it affects you or your locality…"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                      District
                    </label>
                    <select
                      value={district}
                      onChange={(e) => setDistrict(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs"
                    >
                      <option value="">Select district…</option>
                      {AP_DISTRICTS.map((d) => (
                        <option key={d} value={d}>
                          {d}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                      Constituency
                    </label>
                    <input
                      type="text"
                      value={constituency}
                      onChange={(e) => setConstituency(e.target.value)}
                      placeholder="Optional"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                      Ward / Mandal
                    </label>
                    <input
                      type="text"
                      value={ward}
                      onChange={(e) => setWard(e.target.value)}
                      placeholder="Optional"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                      Locality / Landmark
                    </label>
                    <input
                      type="text"
                      value={locality}
                      onChange={(e) => setLocality(e.target.value)}
                      placeholder="Street or landmark"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs"
                    />
                  </div>
                </div>

                <div className="border border-dashed border-slate-300 rounded-xl p-4 bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="text-xs text-[#475569]">
                    <strong>Supporting Evidence (optional)</strong> — JPEG, PNG, WebP, or PDF (max 6
                    MB each, up to 5 files)
                    {files.length > 0 && (
                      <div className="text-[#0D9488] font-medium mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span>Attached:</span>
                        {files.map((f, idx) => (
                          <span
                            key={`${f.storagePath || f.name}-${idx}`}
                            className="inline-flex items-center gap-1"
                          >
                            {f.signedUrl ? (
                              <a
                                href={f.signedUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="underline hover:text-[#0F766E]"
                              >
                                {f.name}
                              </a>
                            ) : (
                              <span>{f.name}</span>
                            )}
                            <button
                              type="button"
                              onClick={() => handleRemoveFile(idx)}
                              aria-label={`Remove ${f.name}`}
                              className="text-red-600 hover:text-red-800 cursor-pointer"
                            >
                              ×
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                  <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white border border-slate-300 text-xs font-semibold text-[#102A43] cursor-pointer shrink-0">
                    <Upload className="w-3.5 h-3.5" /> Add Files
                    <input
                      type="file"
                      multiple
                      accept="image/jpeg,image/png,image/webp,application/pdf"
                      className="hidden"
                      onChange={(e) => void handleAddFiles(e.target.files)}
                    />
                  </label>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full sm:w-auto px-6 py-3 rounded-xl bg-[#102A43] hover:bg-[#1B3A57] text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
                >
                  {submitting ? 'Submitting & Routing…' : 'Submit Grievance'}
                </button>
              </form>
            </div>
          )}
        </div>
      )}

      {/* My Issues */}
      {tab === 'grievances' && (
        <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-bold text-[#102A43]">
              {isGuestOnly ? 'Sample Issues (Guest Demo)' : 'My Issues'} ({filteredGrievances.length})
            </h2>
            <div className="flex gap-1.5">
              {(['all', 'pending', 'resolved'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setFilterStatus(f)}
                  className={`px-3 py-1 rounded-lg text-xs font-medium capitalize cursor-pointer ${
                    filterStatus === f ? 'bg-[#102A43] text-white' : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>
          </div>
          {filteredGrievances.length === 0 ? (
            <p className="text-xs text-[#64748B] py-8 text-center">No grievances match this filter.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-[#64748B]">
                  <tr>
                    <th className="py-2.5 pr-3 font-semibold">ID</th>
                    <th className="py-2.5 pr-3 font-semibold">Title</th>
                    <th className="py-2.5 pr-3 font-semibold">Department</th>
                    <th className="py-2.5 pr-3 font-semibold">Priority</th>
                    <th className="py-2.5 pr-3 font-semibold">Status</th>
                    <th className="py-2.5 font-semibold">Updated</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredGrievances.map((g) => (
                    <tr
                      key={g.id}
                      onClick={() => setSelectedGrievanceId(g.id)}
                      className="hover:bg-slate-50 cursor-pointer"
                    >
                      <td className="py-3 pr-3 font-mono font-bold text-[#0D9488] whitespace-nowrap tabular-nums">
                        {g.id}
                      </td>
                      <td className="py-3 pr-3 font-medium text-[#102A43] max-w-xs truncate">
                        {g.title}
                      </td>
                      <td className="py-3 pr-3 text-[#475569] whitespace-nowrap">
                        {g.departmentName || g.category}
                      </td>
                      <td className="py-3 pr-3 whitespace-nowrap">{g.priority}</td>
                      <td className="py-3 pr-3 whitespace-nowrap font-semibold text-[#102A43]">
                        {g.status}
                      </td>
                      <td className="py-3 text-[#64748B] whitespace-nowrap tabular-nums">
                        {new Date(g.updatedAt).toLocaleDateString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Legal Help */}
      {tab === 'legal' && <LegalFirstAid />}

      {/* Settings */}
      {tab === 'profile' && (
        <form
          onSubmit={(e) => void handleSaveProfile(e)}
          className="max-w-xl bg-white border border-slate-200 rounded-2xl p-6 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-bold text-[#102A43]">Settings</h2>
            <button
              type="button"
              onClick={() => setTab('dashboard')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#0D9488] hover:underline cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Back to Home
            </button>
          </div>
          <p className="text-xs text-[#64748B]">
            Email:{' '}
            <strong>
              {profile?.email ||
                supabaseUser?.email ||
                (isGuestOnly ? 'Guest Demo Visitor' : 'Not signed in')}
            </strong>{' '}
            · Role:{' '}
            <strong>
              {profile?.role
                ? profile.role.replace(/_/g, ' ')
                : isGuestOnly
                  ? 'Guest Demo Mode'
                  : 'citizen'}
            </strong>
          </p>
          {isGuestOnly && (
            <div className="rounded-xl bg-teal-50 border border-teal-200 px-3.5 py-2.5 text-xs text-teal-900 flex flex-wrap items-center justify-between gap-2">
              <span>Sign in or create an account to save profile details permanently.</span>
              <button
                type="button"
                onClick={() => exitGuestToAuth('citizen')}
                className="font-semibold text-[#102A43] underline cursor-pointer"
              >
                Login / Register
              </button>
            </div>
          )}
          {pfSaved && (
            <div className="rounded-lg bg-teal-50 border border-teal-200 px-3 py-2 text-xs text-teal-900">
              {profile ? 'Profile updated.' : `Preferred language saved (${appLanguage}).`}
            </div>
          )}
          {pfError && (
            <div className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-800">
              {pfError}
            </div>
          )}
          <div>
            <label className="block text-xs font-semibold text-[#102A43] mb-1">Full Name</label>
            <input
              type="text"
              value={pfName}
              onChange={(e) => setPfName(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#102A43] mb-1">Phone Number</label>
            <input
              type="text"
              value={pfPhone}
              onChange={(e) => setPfPhone(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#102A43] mb-1">District</label>
              <select
                value={pfDistrict}
                onChange={(e) => setPfDistrict(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm"
              >
                <option value="">Select…</option>
                {AP_DISTRICTS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#102A43] mb-1">Constituency</label>
              <input
                type="text"
                value={pfConst}
                onChange={(e) => setPfConst(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#102A43] mb-1">
              Preferred Language
            </label>
            <select
              value={pfLang}
              onChange={(e) => setPfLang(e.target.value as LanguageMode)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm"
            >
              <option value="english">English</option>
              <option value="telugu">తెలుగు (Telugu)</option>
              <option value="tenglish">Tenglish</option>
            </select>
          </div>
          <button
            type="submit"
            className="px-5 py-2.5 rounded-xl bg-[#102A43] text-white text-xs font-semibold cursor-pointer"
          >
            Save Profile
          </button>
        </form>
      )}
    </div>
  );
};
