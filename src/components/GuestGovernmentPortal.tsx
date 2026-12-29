import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  ClipboardList,
  IndianRupee,
  LayoutDashboard,
  LogIn,
  RotateCcw,
  Search,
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
import { useApp } from '../context/AppContext';
import { usePlatform } from '../context/PlatformContext';
import {
  buildGuestDemoAnalytics,
  GUEST_DEMO_INTELLIGENCE,
} from '../data/guestDemoData';
import { GRIEVANCE_CATEGORY_LIST, GRIEVANCE_STATUS_LIST } from '../types';
import { BudgetTransparency } from './BudgetTransparency';
import { GuestGrievanceDetailView } from './GuestGrievanceDetailView';

type GuestGovTab = 'overview' | 'grievances' | 'departments' | 'intelligence' | 'budget';

const LAT_MIN = 12.6;
const LAT_MAX = 19.2;
const LNG_MIN = 76.7;
const LNG_MAX = 84.8;

function projectToSvg(lat: number, lng: number): { x: number; y: number } {
  const x = 40 + ((lng - LNG_MIN) / (LNG_MAX - LNG_MIN)) * 520;
  const y = 30 + ((LAT_MAX - lat) / (LAT_MAX - LAT_MIN)) * 320;
  return {
    x: Math.max(25, Math.min(575, x)),
    y: Math.max(25, Math.min(355, y)),
  };
}

export const GuestGovernmentPortal: React.FC = () => {
  const {
    guestGrievances,
    guestDepartments,
    guestOfficers,
    selectedGrievanceId,
    setSelectedGrievanceId,
    resetGuestDemoData,
    exitGuestToAuth,
  } = usePlatform();
  const { tickets } = useApp();

  const [tab, setTab] = useState<GuestGovTab>('overview');
  const [search, setSearch] = useState('');
  const [filterCat, setFilterCat] = useState('');
  const [filterDept, setFilterDept] = useState('');
  const [filterPriority, setFilterPriority] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [selectedDistrict, setSelectedDistrict] = useState<string | null>('Visakhapatnam');

  const analytics = useMemo(() => buildGuestDemoAnalytics(guestGrievances), [guestGrievances]);

  const filteredGrievances = useMemo(() => {
    const q = search.trim().toLowerCase();
    return guestGrievances.filter((g) => {
      if (filterCat && g.category !== filterCat) return false;
      if (filterDept && String(g.departmentId ?? '') !== filterDept) return false;
      if (filterPriority && g.priority !== filterPriority) return false;
      if (filterStatus && g.status !== filterStatus) return false;
      if (
        q &&
        !g.id.toLowerCase().includes(q) &&
        !g.title.toLowerCase().includes(q) &&
        !(g.district || '').toLowerCase().includes(q) &&
        !(g.locality || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [guestGrievances, search, filterCat, filterDept, filterPriority, filterStatus]);

  const districtClusters = useMemo(() => {
    const grouped = new Map<
      string,
      { district: string; lat: number; lng: number; count: number; critical: number }
    >();
    for (const pt of GUEST_DEMO_INTELLIGENCE.mapPoints) {
      const cur = grouped.get(pt.district) ?? {
        district: pt.district,
        lat: pt.latitude,
        lng: pt.longitude,
        count: 0,
        critical: 0,
      };
      cur.count += 1;
      if (pt.priority === 'Critical' || pt.priority === 'High') cur.critical += 1;
      grouped.set(pt.district, cur);
    }
    return [...grouped.values()];
  }, []);

  const activeDistrictPoints = useMemo(() => {
    if (!selectedDistrict) return [];
    return GUEST_DEMO_INTELLIGENCE.mapPoints.filter((p) => p.district === selectedDistrict);
  }, [selectedDistrict]);

  const activeGrievance = useMemo(
    () => guestGrievances.find((g) => g.id === selectedGrievanceId) ?? null,
    [guestGrievances, selectedGrievanceId]
  );

  if (activeGrievance) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
        <GuestGrievanceDetailView
          grievance={activeGrievance}
          mode="government"
          onBack={() => setSelectedGrievanceId(null)}
        />
      </div>
    );
  }

  const sideItems: Array<{ id: GuestGovTab; label: string; icon: React.ReactNode }> = [
    { id: 'overview', label: 'Command Dashboard', icon: <LayoutDashboard className="w-4 h-4" /> },
    { id: 'grievances', label: 'Grievance Management', icon: <ClipboardList className="w-4 h-4" /> },
    { id: 'departments', label: 'Department Overview', icon: <Building2 className="w-4 h-4" /> },
    { id: 'intelligence', label: 'AI Governance Intel', icon: <Sparkles className="w-4 h-4" /> },
    { id: 'budget', label: 'Constituency Budget', icon: <IndianRupee className="w-4 h-4" /> },
  ];

  // Ensure BUDGET_SECTORS are consumed cleanly in budget tab
  const demoBudgetTickets = useMemo(() => {
    return tickets.filter((t) => t.isDemo !== false);
  }, [tickets]);

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-6">
      <div className="flex flex-col lg:flex-row gap-6 items-start">
        {/* Government Sidebar */}
        <aside className="w-full lg:w-64 shrink-0 bg-[#102A43] text-white rounded-2xl p-4 space-y-4">
          <div className="px-2 pb-3 border-b border-white/15">
            <p className="text-[10px] uppercase tracking-wider text-teal-300 font-semibold">
              Guest Demo Mode
            </p>
            <p className="text-sm font-bold mt-0.5">Government Portal Preview</p>
            <p className="text-[11px] text-slate-300">
              Sample AP Records · Simulated Actions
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
                    active ? 'bg-[#0D9488] text-white font-semibold' : 'text-slate-200 hover:bg-white/10'
                  }`}
                >
                  {item.icon}
                  {item.label}
                </button>
              );
            })}
          </nav>
          <div className="pt-3 border-t border-white/15 space-y-2.5">
            <p className="text-[10px] uppercase tracking-wider text-teal-300 font-semibold px-1">
              Official Access
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => exitGuestToAuth('government', 'signin')}
                className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-2 rounded-xl bg-[#0D9488] hover:bg-[#0F766E] text-xs font-bold text-white text-center cursor-pointer shadow-xs transition-colors"
              >
                <LogIn className="w-3.5 h-3.5" />
                Login
              </button>
              <button
                type="button"
                onClick={() => exitGuestToAuth('government', 'signup')}
                className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-2 rounded-xl bg-white/15 hover:bg-white/25 text-xs font-bold text-white text-center border border-white/20 cursor-pointer transition-colors"
              >
                <UserPlus className="w-3.5 h-3.5 text-teal-300" />
                Create Account
              </button>
            </div>
            <button
              type="button"
              onClick={resetGuestDemoData}
              className="w-full flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-[11px] text-slate-300 cursor-pointer transition-colors"
            >
              <RotateCcw className="w-3 h-3" />
              Reset Sample Data
            </button>
          </div>
        </aside>

        {/* Main Content */}
        <div className="flex-1 min-w-0 w-full space-y-6">
          {/* Government Portal Official Access Banner with Login & Create an Account */}
          <div className="rounded-2xl bg-gradient-to-r from-[#102A43] via-[#16365C] to-[#1E3A8A] text-white p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-sm border border-slate-700">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-teal-500/20 text-teal-300 text-[11px] font-semibold">
                <Building2 className="w-3.5 h-3.5" />
                <span>Government Administrative Portal</span>
              </div>
              <h2 className="text-base sm:text-lg font-bold">
                Government Officer &amp; Administrative Access
              </h2>
              <p className="text-xs text-slate-200 max-w-xl leading-relaxed">
                You are currently exploring in <strong>Guest Demo Mode</strong> with sample data. Authorized officials can log in to manage real citizen grievances, or create an official account.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => exitGuestToAuth('government', 'signin')}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0D9488] hover:bg-[#0F766E] text-white text-xs sm:text-sm font-bold shadow-xs cursor-pointer transition-colors"
              >
                <LogIn className="w-4 h-4" />
                Login
              </button>
              <button
                type="button"
                onClick={() => exitGuestToAuth('government', 'signup')}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white hover:bg-slate-100 text-[#102A43] text-xs sm:text-sm font-bold shadow-xs cursor-pointer transition-colors"
              >
                <UserPlus className="w-4 h-4 text-[#0D9488]" />
                Create an Account
              </button>
            </div>
          </div>

          {/* Sample Data Security Notice */}
          <div className="rounded-xl bg-teal-50 border border-teal-200 px-4 py-3 text-xs text-teal-900 flex flex-wrap items-center justify-between gap-2">
            <span>
              <strong>Sample Data (Guest Demo Mode):</strong> Exploring fictional Andhra Pradesh
              cases, AI summaries, department queues, and simulated officer assignment. Real
              government records and administrative permissions remain restricted.
            </span>
          </div>

          {/* OVERVIEW */}
          {tab === 'overview' && (
            <div className="space-y-6">
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                {[
                  { label: 'Sample Cases', value: analytics.totals.total, tone: 'text-[#102A43]' },
                  { label: 'New', value: analytics.totals.newSubmitted, tone: 'text-sky-700' },
                  { label: 'Pending', value: analytics.totals.pending, tone: 'text-amber-700' },
                  { label: 'In Progress', value: analytics.totals.inProgress, tone: 'text-indigo-700' },
                  { label: 'Resolved', value: analytics.totals.resolved, tone: 'text-[#0D9488]' },
                  { label: 'Overdue SLA', value: analytics.totals.overdue, tone: 'text-red-700' },
                ].map((kpi) => (
                  <div key={kpi.label} className="bg-white border border-slate-200 rounded-xl p-4">
                    <p className="text-[11px] font-medium text-[#64748B]">{kpi.label}</p>
                    <p className={`text-2xl font-bold mt-1 tabular-nums ${kpi.tone}`}>{kpi.value}</p>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="bg-white border border-slate-200 rounded-2xl p-5">
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="text-sm font-bold text-[#102A43]">7-Day Grievance Trend</h3>
                    <span className="text-[11px] text-[#64748B]">Sample data</span>
                  </div>
                  <div className="h-60">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={analytics.trendData}>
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
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="text-sm font-bold text-[#102A43]">Grievances by Department</h3>
                    <span className="text-[11px] text-[#64748B]">Sample data</span>
                  </div>
                  <div className="h-60">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={analytics.departmentStats}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                        <XAxis dataKey="code" tick={{ fontSize: 11 }} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                        <Tooltip />
                        <Bar dataKey="pending" fill="#f59e0b" name="Pending" />
                        <Bar dataKey="inProgress" fill="#102A43" name="In Progress" />
                        <Bar dataKey="resolved" fill="#0D9488" name="Resolved" />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>

              {/* Priority Cases & AI Case Summaries Preview */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-[#102A43]">Priority Cases (Sample)</h3>
                    <button
                      type="button"
                      onClick={() => setTab('grievances')}
                      className="text-xs font-semibold text-[#0D9488] hover:underline cursor-pointer"
                    >
                      Manage all
                    </button>
                  </div>
                  {analytics.urgentCases.map((g) => (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => setSelectedGrievanceId(g.id)}
                      className="w-full text-left p-3.5 rounded-xl bg-red-50/40 border border-red-200 hover:border-red-400 cursor-pointer space-y-1"
                    >
                      <p className="text-xs font-bold text-[#102A43]">
                        <span className="font-mono text-red-700 mr-2 tabular-nums">{g.id}</span>
                        {g.title}
                      </p>
                      <p className="text-[11px] text-[#64748B]">
                        {g.priority} · {g.category} · {g.status} · {g.district}
                      </p>
                      {g.aiSummary && (
                        <p className="text-[11px] text-[#334155] line-clamp-2 pt-0.5">{g.aiSummary}</p>
                      )}
                    </button>
                  ))}
                </div>

                <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
                  <h3 className="text-sm font-bold text-[#102A43]">AI Case Summaries &amp; Queue</h3>
                  {analytics.recentSubmissions.map((g) => (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => setSelectedGrievanceId(g.id)}
                      className="w-full text-left p-3.5 rounded-xl bg-slate-50 border border-slate-200 hover:border-[#0D9488] cursor-pointer space-y-1"
                    >
                      <p className="text-xs font-bold text-[#102A43]">
                        <span className="font-mono text-[#0D9488] mr-2 tabular-nums">{g.id}</span>
                        {g.title}
                      </p>
                      <p className="text-[11px] text-[#64748B]">
                        {g.departmentName || 'Unassigned'} · {g.status} ·{' '}
                        {g.assignedOfficerName || 'Pending Officer'}
                      </p>
                      {g.aiSummary && (
                        <p className="text-[11px] text-[#334155] line-clamp-2">{g.aiSummary}</p>
                      )}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* GRIEVANCE MANAGEMENT */}
          {tab === 'grievances' && (
            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-lg font-bold text-[#102A43]">
                    Grievance Management (Sample Data)
                  </h2>
                  <p className="text-xs text-[#64748B]">
                    Click any sample case to inspect its AI summary, 7-step timeline, or test simulated
                    officer assignment and status updates.
                  </p>
                </div>
                <span className="text-xs font-semibold text-[#64748B] tabular-nums">
                  {filteredGrievances.length} of {guestGrievances.length} records
                </span>
              </div>

              <div className="flex flex-wrap gap-2.5 items-center">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search ID, issue title, district, locality…"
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
                  {guestDepartments.map((d) => (
                    <option key={d.id} value={String(d.id)}>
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
                      <th className="py-2.5 pr-3 font-semibold">Sample ID</th>
                      <th className="py-2.5 pr-3 font-semibold">Issue &amp; AI Summary</th>
                      <th className="py-2.5 pr-3 font-semibold">Department</th>
                      <th className="py-2.5 pr-3 font-semibold">District</th>
                      <th className="py-2.5 pr-3 font-semibold">Priority</th>
                      <th className="py-2.5 pr-3 font-semibold">Status</th>
                      <th className="py-2.5 font-semibold">Demo Officer</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredGrievances.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-8 text-center text-[#64748B]">
                          No sample grievances match these filters.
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
                          <td className="py-3 pr-3 text-[#475569] max-w-[160px] truncate">
                            {g.departmentName || 'Unassigned'}
                          </td>
                          <td className="py-3 pr-3 text-[#64748B] whitespace-nowrap">
                            {g.district || '—'}
                          </td>
                          <td className="py-3 pr-3 whitespace-nowrap font-semibold text-[#102A43]">
                            {g.priority}
                          </td>
                          <td className="py-3 pr-3 whitespace-nowrap font-medium text-[#102A43]">
                            {g.status}
                          </td>
                          <td className="py-3 text-[#475569] whitespace-nowrap">
                            {g.assignedOfficerName || 'Unassigned'}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* DEPARTMENT OVERVIEW */}
          {tab === 'departments' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {guestDepartments.map((dept) => {
                  const stat = analytics.departmentStats.find((s) => s.departmentId === dept.id);
                  return (
                    <div
                      key={dept.id}
                      className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3"
                    >
                      <div>
                        <p className="text-[11px] font-bold uppercase tracking-wider text-[#0D9488]">
                          {dept.code} · SLA {dept.slaHours}h
                        </p>
                        <h3 className="text-sm font-bold text-[#102A43] mt-0.5">{dept.name}</h3>
                        <p className="text-xs text-[#64748B] mt-1">{dept.description}</p>
                      </div>
                      <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100 text-xs">
                        <div>
                          <p className="text-[10px] text-[#64748B]">Total</p>
                          <p className="font-bold text-[#102A43] tabular-nums">{stat?.total ?? 0}</p>
                        </div>
                        <div>
                          <p className="text-[10px] text-[#64748B]">Active</p>
                          <p className="font-bold text-amber-700 tabular-nums">
                            {(stat?.pending ?? 0) + (stat?.inProgress ?? 0)}
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] text-[#64748B]">Resolved</p>
                          <p className="font-bold text-[#0D9488] tabular-nums">
                            {stat?.resolved ?? 0}
                          </p>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
                <h3 className="text-sm font-bold text-[#102A43] flex items-center gap-2">
                  <Users className="w-4 h-4 text-[#0D9488]" /> Fictional Sample Officers (Demo Only)
                </h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 text-[#64748B]">
                      <tr>
                        <th className="py-2 pr-3 font-semibold">Officer Name</th>
                        <th className="py-2 pr-3 font-semibold">Department</th>
                        <th className="py-2 pr-3 font-semibold">District</th>
                        <th className="py-2 pr-3 font-semibold">Assigned Cases</th>
                        <th className="py-2 font-semibold">Resolved</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {guestOfficers.map((off) => {
                        const wl = analytics.officerWorkload.find((w) => w.officerId === off.id);
                        return (
                          <tr key={off.id}>
                            <td className="py-2.5 pr-3 font-semibold text-[#102A43]">{off.fullName}</td>
                            <td className="py-2.5 pr-3 text-[#475569]">{off.departmentName}</td>
                            <td className="py-2.5 pr-3 text-[#64748B]">{off.district}</td>
                            <td className="py-2.5 pr-3 tabular-nums font-medium">{wl?.assigned ?? 0}</td>
                            <td className="py-2.5 tabular-nums font-semibold text-[#0D9488]">
                              {wl?.resolved ?? 0}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* AI GOVERNANCE INTELLIGENCE */}
          {tab === 'intelligence' && (
            <div className="space-y-6">
              <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-2">
                <p className="text-xs font-semibold text-[#0D9488] flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5" /> AI Governance Intelligence (Sample Advisory)
                </p>
                <p className="text-sm text-[#172B4D] leading-relaxed">
                  {GUEST_DEMO_INTELLIGENCE.executive_overview}
                </p>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-[#102A43]">
                      Andhra Pradesh Sample Cluster Map ({GUEST_DEMO_INTELLIGENCE.mapPoints.length} cases)
                    </h3>
                    <span className="text-[11px] text-[#64748B]">Click a marker</span>
                  </div>
                  <div className="rounded-xl bg-[#F0F6FA] border border-slate-200 overflow-hidden">
                    <svg viewBox="0 0 600 380" className="w-full h-auto" role="img" aria-label="Andhra Pradesh sample grievance cluster map">
                      {[80, 160, 240, 320].map((y) => (
                        <line key={`hy-${y}`} x1="20" y1={y} x2="580" y2={y} stroke="#dbe7f0" strokeWidth="1" strokeDasharray="3 4" />
                      ))}
                      {[120, 240, 360, 480].map((x) => (
                        <line key={`vx-${x}`} x1={x} y1="20" x2={x} y2="360" stroke="#dbe7f0" strokeWidth="1" strokeDasharray="3 4" />
                      ))}
                      <path
                        d="M 85 280 L 140 240 L 195 205 L 250 185 L 330 160 L 420 120 L 505 70 L 545 85 L 520 135 L 445 190 L 385 235 L 340 280 L 295 320 L 210 340 L 125 320 Z"
                        fill="#e2eef6"
                        stroke="#94b8d0"
                        strokeWidth="2"
                      />
                      <text x="190" y="362" fill="#64748B" fontSize="10" fontWeight="600">
                        ANDHRA PRADESH — SAMPLE DEMO CLUSTERS
                      </text>
                      {districtClusters.map((cl) => {
                        const { x, y } = projectToSvg(cl.lat, cl.lng);
                        const r = Math.min(26, 10 + cl.count * 3);
                        const fill = cl.critical > 0 ? '#dc2626' : '#0D9488';
                        const isSelected = selectedDistrict === cl.district;
                        return (
                          <g
                            key={cl.district}
                            onClick={() => setSelectedDistrict(cl.district)}
                            className="cursor-pointer"
                          >
                            <circle
                              cx={x}
                              cy={y}
                              r={r + (isSelected ? 5 : 2)}
                              fill={fill}
                              fillOpacity={isSelected ? 0.3 : 0.16}
                            />
                            <circle cx={x} cy={y} r={r} fill={fill} stroke="#ffffff" strokeWidth="2" />
                            <text x={x} y={y + 4} textAnchor="middle" fill="#ffffff" fontSize="11" fontWeight="700">
                              {cl.count}
                            </text>
                            <text x={x} y={y + r + 12} textAnchor="middle" fill="#102A43" fontSize="9" fontWeight="600">
                              {cl.district}
                            </text>
                          </g>
                        );
                      })}
                    </svg>
                  </div>
                </div>

                <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
                  <h3 className="text-sm font-bold text-[#102A43]">
                    {selectedDistrict ? `${selectedDistrict} Sample Cases` : 'Cluster Details'}
                  </h3>
                  {activeDistrictPoints.length === 0 ? (
                    <p className="text-xs text-[#64748B] py-4">
                      Select a district marker on the map to inspect sample cases.
                    </p>
                  ) : (
                    <div className="space-y-2 max-h-80 overflow-y-auto">
                      {activeDistrictPoints.map((pt) => (
                        <button
                          key={pt.id}
                          type="button"
                          onClick={() => setSelectedGrievanceId(pt.id)}
                          className="w-full text-left rounded-xl bg-slate-50 border border-slate-200 p-3 hover:border-[#0D9488] cursor-pointer"
                        >
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="font-mono font-bold text-[#0D9488]">{pt.id}</span>
                            <span className="font-semibold text-[#102A43]">{pt.priority}</span>
                          </div>
                          <p className="text-xs font-semibold text-[#102A43] mt-0.5">{pt.title}</p>
                          <p className="text-[11px] text-[#64748B]">
                            {pt.category} · {[pt.locality, pt.ward].filter(Boolean).join(', ')}
                          </p>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {GUEST_DEMO_INTELLIGENCE.consolidated_clusters.map((cluster, idx) => (
                  <div key={idx} className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-[#0D9488]">
                          {cluster.category} · {cluster.area_label}
                        </span>
                        <h4 className="text-sm font-bold text-[#102A43] mt-0.5">
                          {cluster.cluster_title}
                        </h4>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                          cluster.severity === 'Critical'
                            ? 'bg-red-100 text-red-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {cluster.severity}
                      </span>
                    </div>
                    <p className="text-xs text-[#334155]">
                      <strong>Root Cause Hypothesis:</strong> {cluster.root_cause_hypothesis}
                    </p>
                    <p className="text-xs text-[#334155]">
                      <strong>Recommended Dept:</strong> {cluster.recommended_department}
                    </p>
                    <p className="text-xs text-[#334155]">
                      <strong>Inspection Action:</strong> {cluster.recommended_inspection}
                    </p>
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {cluster.grievance_ids.map((id) => (
                        <button
                          key={id}
                          type="button"
                          onClick={() => setSelectedGrievanceId(id)}
                          className="px-2 py-0.5 rounded bg-slate-100 hover:bg-teal-100 font-mono text-[11px] font-semibold text-[#102A43] cursor-pointer"
                        >
                          {id}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>

              <div className="bg-amber-50/70 border border-amber-200 rounded-2xl p-5 space-y-2">
                <h3 className="text-xs font-bold text-amber-900 flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4" /> Systemic Preventive Recommendations (Sample)
                </h3>
                <ul className="list-disc list-inside text-xs text-amber-950 space-y-1">
                  {GUEST_DEMO_INTELLIGENCE.systemic_recommendations.map((rec, i) => (
                    <li key={i}>{rec}</li>
                  ))}
                </ul>
              </div>
            </div>
          )}

          {/* CONSTITUENCY BUDGET */}
          {tab === 'budget' && (
            <BudgetTransparency
              tickets={demoBudgetTickets}
              analyticsInsights={null}
              onGenerateInsights={() => undefined}
              isGeneratingInsights={false}
            />
          )}
        </div>
      </div>
    </div>
  );
};
