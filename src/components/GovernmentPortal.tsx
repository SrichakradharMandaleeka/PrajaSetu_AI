import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Bot,
  Building2,
  ClipboardList,
  IndianRupee,
  LayoutDashboard,
  Lock,
  LogIn,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { usePlatform } from '../context/PlatformContext';
import {
  authorizeGovStaff,
  computeGovAnalytics,
  createDepartment,
  listAuditLogs,
  listStaffDirectory,
} from '../lib/supabaseGovernance';
import {
  GRIEVANCE_CATEGORY_LIST,
  GRIEVANCE_STATUS_LIST,
  type AuditLogDTO,
  type EntityId,
  type GovAnalyticsDTO,
  type PlatformProfile,
} from '../types';
import { apiFetch } from '../utils/api';
import { RepresentativeDashboard } from './RepresentativeDashboard';
import { GuestGovernmentPortal } from './GuestGovernmentPortal';
import { GovernanceIntelligencePanel } from './GovernanceIntelligencePanel';
import { GrievanceDetailView } from './GrievanceDetailView';

type GovTab =
  | 'overview'
  | 'grievances'
  | 'intelligence'
  | 'assistant'
  | 'departments'
  | 'performance'
  | 'budget';

export const GovernmentPortal: React.FC = () => {
  const {
    profile,
    supabaseUser,
    isGuestMode,
    schemaSetupRequired,
    retrySchemaCheck,
    isStaff,
    isDeptHeadOrAdmin,
    isSuperAdmin,
    superAdminClaimAvailable,
    claimInitialSuperAdmin,
    grievances,
    departments,
    selectedGrievanceId,
    setSelectedGrievanceId,
    refreshDepartments,
    exitGuestToAuth,
    signOutUser,
  } = usePlatform();

  const [tab, setTab] = useState<GovTab>('overview');
  const [claiming, setClaiming] = useState(false);
  const [claimError, setClaimError] = useState<string | null>(null);
  const [retryingSchema, setRetryingSchema] = useState(false);

  const [analytics, setAnalytics] = useState<GovAnalyticsDTO | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLogDTO[]>([]);
  const [staff, setStaff] = useState<PlatformProfile[]>([]);

  // Grievance filters
  const [search, setSearch] = useState('');
  const [filterCat, setFilterCat] = useState('');
  const [filterDept, setFilterDept] = useState('');
  const [filterPriority, setFilterPriority] = useState('');
  const [filterStatus, setFilterStatus] = useState('');

  // AI Officer Assistant
  const [aiQuestion, setAiQuestion] = useState('');
  const [aiGrievanceId, setAiGrievanceId] = useState('');
  const [aiReply, setAiReply] = useState<{
    summary: string;
    answer: string;
    suggested_actions: string[];
    official_response_draft?: string;
    advisory_note: string;
  } | null>(null);
  const [aiBusy, setAiBusy] = useState(false);

  // Department & Staff forms
  const [newDeptName, setNewDeptName] = useState('');
  const [newDeptCode, setNewDeptCode] = useState('');
  const [newDeptSla, setNewDeptSla] = useState(72);
  const [newStaffEmail, setNewStaffEmail] = useState('');
  const [newStaffName, setNewStaffName] = useState('');
  const [newStaffRole, setNewStaffRole] = useState<
    'government_officer' | 'department_head' | 'super_admin'
  >('government_officer');
  const [newStaffDeptId, setNewStaffDeptId] = useState<EntityId | ''>('');
  const [adminNotice, setAdminNotice] = useState<string | null>(null);
  const [adminError, setAdminError] = useState<string | null>(null);

  const loadStaff = useCallback(async () => {
    if (!isStaff) return;
    try {
      const list = await listStaffDirectory();
      setStaff(list);
    } catch {
      setStaff([]);
    }
  }, [isStaff]);

  const loadAuditLogs = useCallback(async () => {
    if (!isDeptHeadOrAdmin) return;
    try {
      const logs = await listAuditLogs();
      setAuditLogs(logs);
    } catch {
      setAuditLogs([]);
    }
  }, [isDeptHeadOrAdmin]);

  useEffect(() => {
    void loadStaff();
    void loadAuditLogs();
  }, [loadStaff, loadAuditLogs, grievances.length]);

  useEffect(() => {
    if (!isStaff) return;
    let cancelled = false;
    computeGovAnalytics({ grievances, departments, staff })
      .then((res) => {
        if (!cancelled) setAnalytics(res);
      })
      .catch(() => {
        if (!cancelled) setAnalytics(null);
      });
    return () => {
      cancelled = true;
    };
  }, [isStaff, grievances, departments, staff]);

  const filteredGrievances = useMemo(() => {
    const q = search.trim().toLowerCase();
    return grievances.filter((g) => {
      if (filterCat && g.category !== filterCat) return false;
      if (filterDept && String(g.departmentId ?? '') !== filterDept) return false;
      if (filterPriority && g.priority !== filterPriority) return false;
      if (filterStatus && g.status !== filterStatus) return false;
      if (
        q &&
        !g.id.toLowerCase().includes(q) &&
        !g.title.toLowerCase().includes(q) &&
        !(g.citizenName || '').toLowerCase().includes(q) &&
        !(g.district || '').toLowerCase().includes(q) &&
        !(g.locality || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [grievances, search, filterCat, filterDept, filterPriority, filterStatus]);

  // If guest mode is active, render Guest Government Portal preview with sample data
  if (isGuestMode && !isStaff && !supabaseUser) {
    return <GuestGovernmentPortal />;
  }

  // Supabase Schema Setup Required check (shown before Access Restricted so initial setup is clear)
  if (schemaSetupRequired && supabaseUser) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16">
        <div className="bg-white border border-amber-300 rounded-2xl p-8 space-y-5 text-center">
          <div className="w-12 h-12 rounded-xl bg-amber-50 mx-auto flex items-center justify-center">
            <AlertTriangle className="w-6 h-6 text-amber-700" />
          </div>
          <div className="space-y-1.5">
            <h2 className="font-display text-xl font-bold text-[#102A43]">
              Supabase Database Setup Required
            </h2>
            <p className="text-xs text-[#64748B] leading-relaxed">
              Your account (<strong>{supabaseUser.email}</strong>) is signed in, but the governance
              tables in Supabase have not been created yet. Run{' '}
              <code className="font-mono font-semibold text-[#102A43]">supabase/schema.sql</code>{' '}
              once in your Supabase SQL Editor, then click Retry below to claim initial Super Admin
              access.
            </p>
          </div>
          <button
            type="button"
            disabled={retryingSchema}
            onClick={async () => {
              setRetryingSchema(true);
              await retrySchemaCheck();
              setRetryingSchema(false);
            }}
            className="inline-flex items-center justify-center gap-2 w-full py-3 rounded-xl bg-[#102A43] hover:bg-[#1B3A57] text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-4 h-4 ${retryingSchema ? 'animate-spin' : ''}`} />
            {retryingSchema ? 'Checking Supabase Schema…' : 'Retry Connection'}
          </button>
        </div>
      </div>
    );
  }

  // First-run Super Admin setup OR Access Restricted screen
  if (!isStaff) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16">
        <div className="bg-white border border-slate-200 rounded-2xl p-8 space-y-5 text-center">
          <div className="w-12 h-12 rounded-xl bg-slate-100 mx-auto flex items-center justify-center">
            {superAdminClaimAvailable ? (
              <ShieldCheck className="w-6 h-6 text-[#0D9488]" />
            ) : (
              <Lock className="w-6 h-6 text-[#102A43]" />
            )}
          </div>
          {superAdminClaimAvailable ? (
            <>
              <div className="space-y-1.5">
                <h2 className="font-display text-xl font-bold text-[#102A43]">
                  Initial Government Portal Setup
                </h2>
                <p className="text-xs text-[#64748B] leading-relaxed">
                  No Super Admin account exists yet. You can claim the one-time initial{' '}
                  <strong>Super Admin</strong> role for <strong>{profile?.email}</strong> to
                  configure departments, add Department Heads, and onboard Government Officers.
                  This setup locks permanently once claimed.
                </p>
              </div>
              {claimError && (
                <div className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-800">
                  {claimError}
                </div>
              )}
              <button
                type="button"
                disabled={claiming}
                onClick={async () => {
                  setClaiming(true);
                  setClaimError(null);
                  try {
                    await claimInitialSuperAdmin();
                  } catch (err) {
                    setClaimError(err instanceof Error ? err.message : 'Setup failed.');
                  } finally {
                    setClaiming(false);
                  }
                }}
                className="w-full py-3 rounded-xl bg-[#102A43] hover:bg-[#1B3A57] text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
              >
                {claiming ? 'Activating Super Admin…' : 'Claim Initial Super Admin Access'}
              </button>
            </>
          ) : (
            <>
              <h2 className="font-display text-xl font-bold text-[#102A43]">
                Authorized Government Access Required
              </h2>
              <p className="text-xs text-[#64748B] leading-relaxed">
                Your account (
                <strong>{profile?.email || supabaseUser?.email || 'Citizen account'}</strong>)
                currently has the <strong>Citizen</strong> role. Citizens cannot access the
                Government Administrative Portal or self-assign administrative privileges. Please
                contact your Super Admin or Department Head to authorize your official email, or switch
                to an official account.
              </p>
              <div className="pt-3 flex flex-col sm:flex-row gap-2.5 justify-center">
                <button
                  type="button"
                  onClick={async () => {
                    await signOutUser();
                    exitGuestToAuth('government', 'signin');
                  }}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#0D9488] hover:bg-[#0F766E] text-white text-xs sm:text-sm font-bold cursor-pointer shadow-xs transition-colors"
                >
                  <LogIn className="w-4 h-4" />
                  Login
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await signOutUser();
                    exitGuestToAuth('government', 'signup');
                  }}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-slate-300 hover:bg-slate-50 text-[#102A43] text-xs sm:text-sm font-bold cursor-pointer transition-colors"
                >
                  <UserPlus className="w-4 h-4 text-[#0D9488]" />
                  Create an Account
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    );
  }

  if (selectedGrievanceId) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
        <GrievanceDetailView
          grievanceId={selectedGrievanceId}
          mode="government"
          onBack={() => setSelectedGrievanceId(null)}
        />
      </div>
    );
  }

  const handleAskAssistant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!aiQuestion.trim()) return;
    setAiBusy(true);
    setAdminError(null);
    try {
      const res = await apiFetch<{ reply: typeof aiReply }>('/api/gov/assistant', {
        method: 'POST',
        body: JSON.stringify({ question: aiQuestion, grievanceId: aiGrievanceId || undefined }),
      });
      setAiReply(res.reply);
    } catch (err) {
      setAdminError(err instanceof Error ? err.message : 'Assistant request failed.');
    } finally {
      setAiBusy(false);
    }
  };

  const handleCreateDept = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setAdminNotice(null);
    setAdminError(null);
    try {
      await createDepartment({
        name: newDeptName,
        code: newDeptCode,
        slaHours: Number(newDeptSla),
        actor: profile,
      });
      setNewDeptName('');
      setNewDeptCode('');
      await refreshDepartments();
      setAdminNotice('Department created.');
    } catch (err) {
      setAdminError(err instanceof Error ? err.message : 'Could not create department.');
    }
  };

  const handleSaveStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdminNotice(null);
    setAdminError(null);
    try {
      await authorizeGovStaff({
        email: newStaffEmail,
        fullName: newStaffName,
        role: isSuperAdmin ? newStaffRole : 'government_officer',
        departmentId: isSuperAdmin
          ? newStaffDeptId
            ? String(newStaffDeptId)
            : null
          : profile?.departmentId
            ? String(profile.departmentId)
            : null,
      });
      setNewStaffEmail('');
      setNewStaffName('');
      await loadStaff();
      setAdminNotice('Officer/role authorization saved. Privileges apply immediately on sign-in.');
    } catch (err) {
      setAdminError(err instanceof Error ? err.message : 'Could not save staff role.');
    }
  };

  const sideItems: Array<{ id: GovTab; label: string; icon: React.ReactNode }> = [
    { id: 'overview', label: 'Command Dashboard', icon: <LayoutDashboard className="w-4 h-4" /> },
    { id: 'grievances', label: 'Grievance Management', icon: <ClipboardList className="w-4 h-4" /> },
    { id: 'intelligence', label: 'AI Governance Intel', icon: <Sparkles className="w-4 h-4" /> },
    { id: 'assistant', label: 'Officer AI Assistant', icon: <Bot className="w-4 h-4" /> },
    { id: 'departments', label: 'Departments & Staff', icon: <Building2 className="w-4 h-4" /> },
    { id: 'performance', label: 'Performance & Audit', icon: <BarChart3 className="w-4 h-4" /> },
    { id: 'budget', label: 'Constituency Budget', icon: <IndianRupee className="w-4 h-4" /> },
  ];

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-6">
      <div className="flex flex-col lg:flex-row gap-6 items-start">
        {/* Distinct Government Portal Sidebar */}
        <aside className="w-full lg:w-64 shrink-0 bg-[#102A43] text-white rounded-2xl p-4 space-y-4">
          <div className="px-2 pb-3 border-b border-white/15">
            <p className="text-[10px] uppercase tracking-wider text-teal-300 font-semibold">
              Government Admin Portal
            </p>
            <p className="text-sm font-bold mt-0.5 truncate">{profile?.fullName}</p>
            <p className="text-[11px] text-slate-300 capitalize">
              {profile?.role.replace(/_/g, ' ')}
              {profile?.departmentName ? ` · ${profile.departmentName}` : ''}
            </p>
          </div>
          <nav className="flex lg:flex-col gap-1 overflow-x-auto pb-1 lg:pb-0">
            {sideItems.map((item) => {
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-medium whitespace-nowrap shrink-0 text-left transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#0D9488] text-white font-semibold'
                      : 'text-slate-200 hover:bg-white/10'
                  }`}
                >
                  {item.icon}
                  {item.label}
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Main Admin Content */}
        <div className="flex-1 min-w-0 w-full space-y-6">
          {adminError && (
            <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-xs text-red-800">
              {adminError}
            </div>
          )}
          {adminNotice && (
            <div className="rounded-xl bg-teal-50 border border-teal-200 px-4 py-3 text-xs text-teal-900">
              {adminNotice}
            </div>
          )}

          {/* OVERVIEW */}
          {tab === 'overview' && (
            <div className="space-y-6">
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                {[
                  { label: 'Total', value: analytics?.totals.total ?? 0, tone: 'text-[#102A43]' },
                  { label: 'New', value: analytics?.totals.newSubmitted ?? 0, tone: 'text-sky-700' },
                  { label: 'Pending', value: analytics?.totals.pending ?? 0, tone: 'text-amber-700' },
                  { label: 'In Progress', value: analytics?.totals.inProgress ?? 0, tone: 'text-indigo-700' },
                  { label: 'Resolved', value: analytics?.totals.resolved ?? 0, tone: 'text-[#0D9488]' },
                  { label: 'Overdue', value: analytics?.totals.overdue ?? 0, tone: 'text-red-700' },
                ].map((kpi) => (
                  <div key={kpi.label} className="bg-white border border-slate-200 rounded-xl p-4">
                    <p className="text-[11px] font-medium text-[#64748B]">{kpi.label}</p>
                    <p className={`text-2xl font-bold mt-1 tabular-nums ${kpi.tone}`}>{kpi.value}</p>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="bg-white border border-slate-200 rounded-2xl p-5">
                  <h3 className="text-sm font-bold text-[#102A43] mb-4">7-Day Grievance Trend</h3>
                  <div className="h-60">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={analytics?.trendData ?? []}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                        <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                        <Tooltip />
                        <Line type="monotone" dataKey="submitted" stroke="#102A43" strokeWidth={2} name="Submitted" />
                        <Line type="monotone" dataKey="resolved" stroke="#0D9488" strokeWidth={2} name="Resolved" />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-2xl p-5">
                  <h3 className="text-sm font-bold text-[#102A43] mb-4">Grievances by Department</h3>
                  <div className="h-60">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={(analytics?.departmentStats ?? []).filter((d) => d.total > 0).slice(0, 6)}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                        <XAxis dataKey="code" tick={{ fontSize: 11 }} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                        <Tooltip />
                        <Bar dataKey="pending" fill="#f59e0b" name="Pending" />
                        <Bar dataKey="resolved" fill="#0D9488" name="Resolved" />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
                  <h3 className="text-sm font-bold text-[#102A43]">Priority &amp; Urgent Cases</h3>
                  {(analytics?.urgentCases ?? []).length === 0 ? (
                    <p className="text-xs text-[#64748B] py-4">No urgent unresolved cases right now.</p>
                  ) : (
                    analytics!.urgentCases.map((g) => (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() => setSelectedGrievanceId(g.id)}
                        className="w-full text-left p-3 rounded-xl bg-red-50/40 border border-red-200 hover:border-red-400 cursor-pointer"
                      >
                        <p className="text-xs font-bold text-[#102A43]">
                          <span className="font-mono text-red-700 mr-2">{g.id}</span>
                          {g.title}
                        </p>
                        <p className="text-[11px] text-[#64748B]">
                          {g.priority} · {g.category} · {g.status}
                        </p>
                      </button>
                    ))
                  )}
                </div>
                <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
                  <h3 className="text-sm font-bold text-[#102A43]">Recent Citizen Submissions</h3>
                  {(analytics?.recentSubmissions ?? []).length === 0 ? (
                    <p className="text-xs text-[#64748B] py-4">No citizen grievances submitted yet.</p>
                  ) : (
                    analytics!.recentSubmissions.map((g) => (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() => setSelectedGrievanceId(g.id)}
                        className="w-full text-left p-3 rounded-xl bg-slate-50 border border-slate-200 hover:border-[#0D9488] cursor-pointer"
                      >
                        <p className="text-xs font-bold text-[#102A43]">
                          <span className="font-mono text-[#0D9488] mr-2">{g.id}</span>
                          {g.title}
                        </p>
                        <p className="text-[11px] text-[#64748B]">
                          {g.citizenName} · {g.status} · {new Date(g.createdAt).toLocaleDateString()}
                        </p>
                      </button>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

          {/* GRIEVANCE MANAGEMENT */}
          {tab === 'grievances' && (
            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
              <div className="flex flex-wrap gap-2.5 items-center">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search by grievance ID, citizen, title, district…"
                    className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 text-xs"
                  />
                </div>
                <select
                  value={filterCat}
                  onChange={(e) => setFilterCat(e.target.value)}
                  className="px-2.5 py-2 rounded-lg border border-slate-300 bg-white text-xs"
                >
                  <option value="">All Categories</option>
                  {GRIEVANCE_CATEGORY_LIST.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <select
                  value={filterDept}
                  onChange={(e) => setFilterDept(e.target.value)}
                  className="px-2.5 py-2 rounded-lg border border-slate-300 bg-white text-xs"
                >
                  <option value="">All Departments</option>
                  {departments.map((d) => (
                    <option key={String(d.id)} value={String(d.id)}>
                      {d.code}
                    </option>
                  ))}
                </select>
                <select
                  value={filterPriority}
                  onChange={(e) => setFilterPriority(e.target.value)}
                  className="px-2.5 py-2 rounded-lg border border-slate-300 bg-white text-xs"
                >
                  <option value="">All Priorities</option>
                  <option value="Critical">Critical</option>
                  <option value="High">High</option>
                  <option value="Normal">Normal</option>
                </select>
                <select
                  value={filterStatus}
                  onChange={(e) => setFilterStatus(e.target.value)}
                  className="px-2.5 py-2 rounded-lg border border-slate-300 bg-white text-xs"
                >
                  <option value="">All Statuses</option>
                  {GRIEVANCE_STATUS_LIST.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 text-[#64748B]">
                    <tr>
                      <th className="py-2.5 pr-3 font-semibold">ID</th>
                      <th className="py-2.5 pr-3 font-semibold">Issue &amp; AI Summary</th>
                      <th className="py-2.5 pr-3 font-semibold">Citizen</th>
                      <th className="py-2.5 pr-3 font-semibold">Department</th>
                      <th className="py-2.5 pr-3 font-semibold">Location</th>
                      <th className="py-2.5 pr-3 font-semibold">Priority</th>
                      <th className="py-2.5 pr-3 font-semibold">Status</th>
                      <th className="py-2.5 font-semibold">Officer</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredGrievances.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="py-8 text-center text-[#64748B]">
                          No authorized grievances match these filters.
                        </td>
                      </tr>
                    ) : (
                      filteredGrievances.map((g) => (
                        <tr
                          key={g.id}
                          onClick={() => setSelectedGrievanceId(g.id)}
                          className="hover:bg-slate-50 cursor-pointer"
                        >
                          <td className="py-3 pr-3 font-mono font-bold text-[#0D9488] whitespace-nowrap tabular-nums">
                            {g.id}
                          </td>
                          <td className="py-3 pr-3 max-w-[260px]">
                            <p className="font-semibold text-[#102A43] truncate">{g.title}</p>
                            {g.aiSummary && (
                              <p className="text-[11px] text-[#64748B] truncate">{g.aiSummary}</p>
                            )}
                          </td>
                          <td className="py-3 pr-3 whitespace-nowrap text-[#334155]">
                            <p className="font-medium">{g.citizenName || 'Citizen'}</p>
                            {g.citizenEmail && (
                              <p className="text-[10px] text-[#64748B]">{g.citizenEmail}</p>
                            )}
                          </td>
                          <td className="py-3 pr-3 text-[#475569] max-w-[160px] truncate">
                            {g.departmentName || g.category}
                          </td>
                          <td className="py-3 pr-3 text-[#64748B] whitespace-nowrap">
                            {g.district || '—'}
                          </td>
                          <td className="py-3 pr-3 whitespace-nowrap font-semibold">{g.priority}</td>
                          <td className="py-3 pr-3 whitespace-nowrap font-medium text-[#102A43]">
                            {g.status}
                          </td>
                          <td className="py-3 text-[#475569] whitespace-nowrap">
                            {g.assignedOfficerName || 'Queue'}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* AI GOVERNANCE INTELLIGENCE */}
          {tab === 'intelligence' && (
            <GovernanceIntelligencePanel onOpenGrievance={(id) => setSelectedGrievanceId(id)} />
          )}

          {/* OFFICER AI ASSISTANT */}
          {tab === 'assistant' && (
            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
              <div>
                <h2 className="font-display text-lg font-bold text-[#102A43]">
                  AI Administrative Assistant (Advisory Only)
                </h2>
                <p className="text-xs text-[#64748B]">
                  Summarize long complaints, draft formal official responses, compare department
                  priorities, or request inspection plans. All decisions require human approval.
                </p>
              </div>
              <form onSubmit={(e) => void handleAskAssistant(e)} className="space-y-3">
                <select
                  value={aiGrievanceId}
                  onChange={(e) => setAiGrievanceId(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs"
                >
                  <option value="">Portfolio-wide question (optional: attach specific grievance)</option>
                  {grievances.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.id} — {g.title}
                    </option>
                  ))}
                </select>
                <div className="flex gap-2">
                  <input
                    type="text"
                    required
                    value={aiQuestion}
                    onChange={(e) => setAiQuestion(e.target.value)}
                    placeholder="Ask e.g. 'Summarize this complaint and draft a formal response'"
                    className="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs"
                  />
                  <button
                    type="submit"
                    disabled={aiBusy}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#102A43] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    <Send className="w-3.5 h-3.5" /> {aiBusy ? 'Thinking…' : 'Ask AI'}
                  </button>
                </div>
              </form>

              {aiReply && (
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-5 space-y-3 text-xs">
                  <p className="font-bold text-[#102A43]">{aiReply.summary}</p>
                  <p className="text-[#334155] whitespace-pre-wrap leading-relaxed">{aiReply.answer}</p>
                  {aiReply.suggested_actions.length > 0 && (
                    <div>
                      <p className="font-bold text-[#0D9488] mb-1">Suggested Actions</p>
                      <ul className="list-disc list-inside space-y-0.5 text-[#334155]">
                        {aiReply.suggested_actions.map((a, i) => (
                          <li key={i}>{a}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {aiReply.official_response_draft && (
                    <div className="rounded-lg bg-white border border-slate-200 p-3">
                      <p className="font-bold text-[#102A43] mb-1">Official Response Draft</p>
                      <p className="whitespace-pre-wrap text-[#334155]">
                        {aiReply.official_response_draft}
                      </p>
                    </div>
                  )}
                  <p className="text-[11px] text-amber-800">{aiReply.advisory_note}</p>
                </div>
              )}
            </div>
          )}

          {/* DEPARTMENTS & STAFF */}
          {tab === 'departments' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
                  <h3 className="text-sm font-bold text-[#102A43]">
                    Departments ({departments.length})
                  </h3>
                  <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
                    {departments.map((d) => (
                      <div key={String(d.id)} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                        <div>
                          <p className="font-semibold text-[#102A43]">{d.name}</p>
                          <p className="text-[11px] text-[#64748B]">
                            Code: {d.code} · SLA: {d.slaHours}h
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                  {isSuperAdmin && (
                    <form
                      onSubmit={(e) => void handleCreateDept(e)}
                      className="pt-3 border-t border-slate-100 space-y-2.5"
                    >
                      <p className="text-xs font-bold text-[#102A43]">Create Department</p>
                      <input
                        type="text"
                        required
                        value={newDeptName}
                        onChange={(e) => setNewDeptName(e.target.value)}
                        placeholder="Department Name"
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs"
                      />
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="text"
                          required
                          value={newDeptCode}
                          onChange={(e) => setNewDeptCode(e.target.value)}
                          placeholder="Code (e.g. TRANS)"
                          className="px-3 py-2 rounded-lg border border-slate-300 text-xs"
                        />
                        <input
                          type="number"
                          min={4}
                          value={newDeptSla}
                          onChange={(e) => setNewDeptSla(Number(e.target.value))}
                          placeholder="SLA hrs"
                          className="px-3 py-2 rounded-lg border border-slate-300 text-xs"
                        />
                      </div>
                      <button
                        type="submit"
                        className="px-4 py-2 rounded-lg bg-[#102A43] text-white text-xs font-semibold cursor-pointer"
                      >
                        Add Department
                      </button>
                    </form>
                  )}
                </div>

                <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
                  <h3 className="text-sm font-bold text-[#102A43] flex items-center gap-2">
                    <Users className="w-4 h-4 text-[#0D9488]" /> Authorized Officers &amp; Heads (
                    {staff.length})
                  </h3>
                  <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
                    {staff.map((s) => (
                      <div key={String(s.id)} className="py-2.5 text-xs">
                        <p className="font-semibold text-[#102A43]">
                          {s.fullName} ·{' '}
                          <span className="text-[#0D9488] capitalize">
                            {s.role.replace(/_/g, ' ')}
                          </span>
                        </p>
                        <p className="text-[11px] text-[#64748B]">
                          {s.email} {s.departmentName ? `· ${s.departmentName}` : ''}
                        </p>
                      </div>
                    ))}
                  </div>
                  {isDeptHeadOrAdmin && (
                    <form
                      onSubmit={(e) => void handleSaveStaff(e)}
                      className="pt-3 border-t border-slate-100 space-y-2.5"
                    >
                      <p className="text-xs font-bold text-[#102A43]">
                        Authorize Officer / Head by Email
                      </p>
                      <input
                        type="text"
                        required
                        value={newStaffName}
                        onChange={(e) => setNewStaffName(e.target.value)}
                        placeholder="Full Name"
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs"
                      />
                      <input
                        type="email"
                        required
                        value={newStaffEmail}
                        onChange={(e) => setNewStaffEmail(e.target.value)}
                        placeholder="Official Email Address"
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs"
                      />
                      {isSuperAdmin && (
                        <div className="grid grid-cols-2 gap-2">
                          <select
                            value={newStaffRole}
                            onChange={(e) =>
                              setNewStaffRole(e.target.value as typeof newStaffRole)
                            }
                            className="px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs"
                          >
                            <option value="government_officer">Government Officer</option>
                            <option value="department_head">Department Head</option>
                            <option value="super_admin">Super Admin</option>
                          </select>
                          <select
                            value={String(newStaffDeptId)}
                            onChange={(e) => setNewStaffDeptId(e.target.value || '')}
                            className="px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs"
                          >
                            <option value="">Select Dept…</option>
                            {departments.map((d) => (
                              <option key={String(d.id)} value={String(d.id)}>
                                {d.code}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                      <button
                        type="submit"
                        className="px-4 py-2 rounded-lg bg-[#0D9488] text-white text-xs font-semibold cursor-pointer"
                      >
                        Grant Role Access
                      </button>
                    </form>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* PERFORMANCE & AUDIT */}
          {tab === 'performance' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <p className="text-[11px] text-[#64748B]">Resolution Rate</p>
                  <p className="text-2xl font-bold text-[#0D9488] tabular-nums">
                    {analytics?.totals.resolutionRate ?? 0}%
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <p className="text-[11px] text-[#64748B]">Avg Resolution Time</p>
                  <p className="text-2xl font-bold text-[#102A43] tabular-nums">
                    {analytics?.totals.avgResolutionHours ?? 0}h
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <p className="text-[11px] text-[#64748B]">Avg Citizen Rating</p>
                  <p className="text-2xl font-bold text-[#102A43] tabular-nums">
                    {analytics?.totals.avgFeedbackRating ?? 0}/5
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <p className="text-[11px] text-[#64748B]">Feedback Count</p>
                  <p className="text-2xl font-bold text-[#102A43] tabular-nums">
                    {analytics?.totals.feedbackCount ?? 0}
                  </p>
                </div>
              </div>

              {isDeptHeadOrAdmin && (
                <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
                  <h3 className="text-sm font-bold text-[#102A43] flex items-center gap-2">
                    <Activity className="w-4 h-4 text-[#0D9488]" /> Administrative Audit Trail
                  </h3>
                  {auditLogs.length === 0 ? (
                    <p className="text-xs text-[#64748B]">No administrative actions logged yet.</p>
                  ) : (
                    <div className="max-h-96 overflow-y-auto divide-y divide-slate-100 text-xs">
                      {auditLogs.map((l) => (
                        <div key={String(l.id)} className="py-2.5 flex items-start justify-between gap-4">
                          <div>
                            <p className="font-semibold text-[#102A43]">{l.action}</p>
                            <p className="text-[11px] text-[#64748B]">
                              {l.actorName} ({l.actorRole.replace(/_/g, ' ')}) · {l.entityType} #
                              {l.entityId}
                            </p>
                          </div>
                          <span className="text-[11px] text-[#94A3B8] whitespace-nowrap tabular-nums">
                            {new Date(l.createdAt).toLocaleString()}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* CONSTITUENCY BUDGET */}
          {tab === 'budget' && <RepresentativeDashboard />}
        </div>
      </div>
    </div>
  );
};
