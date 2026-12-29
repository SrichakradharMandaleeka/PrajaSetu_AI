import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpDown,
  BarChart3,
  Loader2,
  RotateCcw,
  Search,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { BUDGET_SECTORS } from '../data/demoData';
import { AnalyticsInsightsResponse, PriorityLevel, TicketStatus } from '../types';
import {
  computeClientInsights,
  formatDateShort,
  priorityTextClass,
  statusTextClass,
} from '../utils/format';
import { BudgetTransparency } from './BudgetTransparency';
import { TicketDetailsDrawer } from './TicketDetailsDrawer';

type DashboardView = 'all' | 'complaints' | 'budget';
type SortField = 'createdAt' | 'priority' | 'id' | 'status';

const PRIORITY_RANK: Record<PriorityLevel, number> = {
  Critical: 3,
  High: 2,
  Normal: 1,
};

const STATUS_RANK: Record<TicketStatus, number> = {
  Pending: 1,
  'In Progress': 2,
  Resolved: 3,
};

export const RepresentativeDashboard: React.FC = () => {
  const {
    tickets,
    metrics,
    selectedTicketId,
    setSelectedTicketId,
    resetDemoData,
    analyticsInsights,
    setAnalyticsInsights,
  } = useApp();

  const [view, setView] = useState<DashboardView>('all');
  const [confirmReset, setConfirmReset] = useState(false);

  // Table filters
  const [searchQuery, setSearchQuery] = useState('');
  const [deptFilter, setDeptFilter] = useState('all');
  const [wardFilter, setWardFilter] = useState('all');
  const [priorityFilter, setPriorityFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [sortField, setSortField] = useState<SortField>('createdAt');
  const [sortAsc, setSortAsc] = useState(false);

  // Immediate attention filters
  const [urgentLocationFilter, setUrgentLocationFilter] = useState('all');
  const [urgentDeptFilter, setUrgentDeptFilter] = useState('all');

  // AI Analytics state
  const [isGeneratingInsights, setIsGeneratingInsights] = useState(false);
  const [insightsError, setInsightsError] = useState<string | null>(null);

  const calculated = useMemo(() => computeClientInsights(tickets), [tickets]);

  const departments = useMemo(
    () => [...new Set(tickets.map((t) => t.department))].sort(),
    [tickets]
  );
  const wards = useMemo(() => [...new Set(tickets.map((t) => t.ward))].sort(), [tickets]);
  const locations = useMemo(
    () => [...new Set(tickets.map((t) => t.location))].sort(),
    [tickets]
  );

  const urgentTickets = useMemo(() => {
    return tickets
      .filter((t) => t.status !== 'Resolved' && (t.priority === 'Critical' || t.priority === 'High'))
      .filter((t) => urgentLocationFilter === 'all' || t.location === urgentLocationFilter)
      .filter((t) => urgentDeptFilter === 'all' || t.department === urgentDeptFilter)
      .sort((a, b) => {
        const diff = PRIORITY_RANK[b.priority] - PRIORITY_RANK[a.priority];
        if (diff !== 0) return diff;
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      });
  }, [tickets, urgentLocationFilter, urgentDeptFilter]);

  const filteredTickets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tickets
      .filter((t) => {
        if (deptFilter !== 'all' && t.department !== deptFilter) return false;
        if (wardFilter !== 'all' && t.ward !== wardFilter) return false;
        if (priorityFilter !== 'all' && t.priority !== priorityFilter) return false;
        if (statusFilter !== 'all' && t.status !== statusFilter) return false;
        if (q) {
          const hay = `${t.id} ${t.description} ${t.location} ${t.ward} ${t.constituency ?? ''} ${t.district ?? ''} ${t.department}`.toLowerCase();
          return hay.includes(q);
        }
        return true;
      })
      .sort((a, b) => {
        let cmp = 0;
        if (sortField === 'createdAt') {
          cmp = new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
        } else if (sortField === 'priority') {
          cmp = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
        } else if (sortField === 'status') {
          cmp = STATUS_RANK[a.status] - STATUS_RANK[b.status];
        } else {
          cmp = a.id.localeCompare(b.id);
        }
        return sortAsc ? cmp : -cmp;
      });
  }, [tickets, searchQuery, deptFilter, wardFilter, priorityFilter, statusFilter, sortField, sortAsc]);

  const selectedTicket = useMemo(
    () => tickets.find((t) => t.id === selectedTicketId) ?? null,
    [tickets, selectedTicketId]
  );

  const hasActiveFilters =
    searchQuery.trim() !== '' ||
    deptFilter !== 'all' ||
    wardFilter !== 'all' ||
    priorityFilter !== 'all' ||
    statusFilter !== 'all';

  const clearFilters = () => {
    setSearchQuery('');
    setDeptFilter('all');
    setWardFilter('all');
    setPriorityFilter('all');
    setStatusFilter('all');
  };

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortAsc((prev) => !prev);
    } else {
      setSortField(field);
      setSortAsc(field === 'id');
    }
  };

  const handleGenerateInsights = async () => {
    if (isGeneratingInsights) return;
    setIsGeneratingInsights(true);
    setInsightsError(null);
    try {
      const response = await fetch('/api/analytics/insights', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tickets: tickets.map(({ photoDataUrl: _omit, ...rest }) => rest),
          budgetSectors: BUDGET_SECTORS,
        }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data || !Array.isArray(data.constituency_recommendations)) {
        throw new Error(data?.error || 'Could not generate AI constituency insights.');
      }
      setAnalyticsInsights(data as AnalyticsInsightsResponse);
    } catch (err) {
      setInsightsError(
        err instanceof Error ? err.message : 'Network error while generating AI insights.'
      );
    } finally {
      setIsGeneratingInsights(false);
    }
  };

  const handleConfirmReset = () => {
    resetDemoData();
    setConfirmReset(false);
    clearFilters();
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10 space-y-10">
      {/* Header & Controls */}
      <section className="flex flex-col lg:flex-row lg:items-end justify-between gap-5">
        <div>
          <p className="text-xs font-medium text-[#0D9488] mb-1.5">
            Andhra Pradesh · Constituency-wide complaint management · Preloaded records are demo data
          </p>
          <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-[#102A43]">
            Constituency Command Center
          </h1>
          <p className="mt-2 text-sm sm:text-base text-[#64748B] max-w-2xl">
            One unified view of citizen problems, department priorities, and constituency resources.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Sub-view switcher */}
          <div className="inline-flex p-1 bg-slate-200/80 rounded-lg" role="tablist" aria-label="Dashboard sections">
            {(
              [
                { id: 'all', label: 'Full View' },
                { id: 'complaints', label: 'Complaints' },
                { id: 'budget', label: 'Budget' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={view === tab.id}
                onClick={() => setView(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors ${
                  view === tab.id
                    ? 'bg-white text-[#102A43] font-semibold shadow-xs'
                    : 'text-slate-600 hover:text-[#102A43]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Inline-confirmed Reset Demo Data */}
          {confirmReset ? (
            <div className="inline-flex items-center gap-2 text-xs bg-amber-50 border border-amber-300 rounded-lg px-3 py-1.5">
              <span className="text-amber-900 font-medium">Reset to 8 demo tickets?</span>
              <button
                type="button"
                onClick={handleConfirmReset}
                className="font-semibold text-red-700 hover:underline"
              >
                Confirm
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="text-slate-600 hover:underline"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#102A43] bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              Reset Demo Data
            </button>
          )}
        </div>
      </section>

      {/* 4 Primary KPI Cards */}
      <section aria-label="Key complaint metrics" className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-[#64748B]">Total Complaints</p>
          <p className="mt-2 font-display text-3xl sm:text-4xl font-bold text-[#102A43] tabular-nums">
            {metrics.total}
          </p>
          <p className="mt-1 text-xs text-[#64748B] tabular-nums">
            {metrics.pending} pending review
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-[#64748B]">Critical / High Priority</p>
          <p className="mt-2 font-display text-3xl sm:text-4xl font-bold text-red-700 tabular-nums">
            {metrics.criticalOrHigh}
          </p>
          <p className="mt-1 text-xs text-[#64748B] tabular-nums">
            {calculated.criticalUnresolvedCount} critical unresolved
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-[#64748B]">In Progress</p>
          <p className="mt-2 font-display text-3xl sm:text-4xl font-bold text-[#B45309] tabular-nums">
            {metrics.inProgress}
          </p>
          <p className="mt-1 text-xs text-[#64748B]">Active departmental action</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-[#64748B]">Resolved</p>
          <p className="mt-2 font-display text-3xl sm:text-4xl font-bold text-[#0D9488] tabular-nums">
            {metrics.resolved}
          </p>
          <p className="mt-1 text-xs text-[#64748B] tabular-nums">
            {calculated.resolutionRate}% resolution rate
          </p>
        </div>
      </section>

      {view !== 'budget' && (
        <>
          {/* Priority Monitoring & AI Insights side-by-side on desktop */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Complaints Requiring Immediate Attention */}
            <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 sm:p-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200">
                <div>
                  <h2 className="font-display text-lg font-bold text-[#102A43]">
                    Complaints Requiring Immediate Attention
                  </h2>
                  <p className="text-xs text-[#64748B] mt-0.5 tabular-nums">
                    {urgentTickets.length} unresolved Critical or High priority ticket
                    {urgentTickets.length === 1 ? '' : 's'}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Filter urgent tickets by location"
                    value={urgentLocationFilter}
                    onChange={(e) => setUrgentLocationFilter(e.target.value)}
                    className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-[#172B4D]"
                  >
                    <option value="all">All locations</option>
                    {locations.map((loc) => (
                      <option key={loc} value={loc}>
                        {loc}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Filter urgent tickets by department"
                    value={urgentDeptFilter}
                    onChange={(e) => setUrgentDeptFilter(e.target.value)}
                    className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-[#172B4D]"
                  >
                    <option value="all">All departments</option>
                    {departments.map((dept) => (
                      <option key={dept} value={dept}>
                        {dept}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {urgentTickets.length === 0 ? (
                <p className="py-8 text-center text-sm text-[#64748B]">
                  No unresolved Critical or High priority complaints match the current filter.
                </p>
              ) : (
                <ul className="divide-y divide-slate-200 mt-1">
                  {urgentTickets.map((ticket) => (
                    <li
                      key={ticket.id}
                      className={`py-3.5 px-2 -mx-2 rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                        ticket.priority === 'Critical' ? 'bg-red-50/50' : ''
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-x-2 text-xs text-[#64748B]">
                          <span className="font-mono font-semibold text-[#102A43] tabular-nums">
                            {ticket.id}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className={`inline-flex items-center gap-1 ${priorityTextClass(ticket.priority)}`}>
                            {ticket.priority === 'Critical' && (
                              <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                            )}
                            {ticket.priority}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{ticket.location}</span>
                          <span aria-hidden="true">·</span>
                          <span>{ticket.department}</span>
                        </div>
                        <p className="mt-1 text-sm font-medium text-[#172B4D] truncate">
                          {ticket.description}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => setSelectedTicketId(ticket.id)}
                        className="px-3 py-1.5 text-xs font-semibold text-[#102A43] bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0 self-start sm:self-center"
                      >
                        Review
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* AI Constituency Insights */}
            <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 sm:p-6">
              <div className="flex items-start justify-between gap-3 pb-4 border-b border-slate-200">
                <div>
                  <h2 className="font-display text-lg font-bold text-[#102A43]">
                    AI Constituency Insights
                  </h2>
                  <p className="text-xs text-[#64748B] mt-0.5">
                    Calculated facts separated from AI recommendations
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleGenerateInsights}
                  disabled={isGeneratingInsights}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#102A43] rounded-md hover:bg-[#173B5E] transition-colors disabled:opacity-60 whitespace-nowrap shrink-0"
                >
                  {isGeneratingInsights ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                      Analyzing...
                    </>
                  ) : (
                    <>
                      <BarChart3 className="w-3.5 h-3.5" aria-hidden="true" />
                      {analyticsInsights ? 'Refresh AI' : 'Analyze with AI'}
                    </>
                  )}
                </button>
              </div>

              {/* Calculated Metrics */}
              <div className="mt-4">
                <h3 className="text-xs font-semibold text-[#0D9488] mb-2.5">
                  Calculated insights (live records)
                </h3>
                <dl className="grid grid-cols-1 gap-2 text-sm">
                  <div className="flex justify-between gap-3 py-1 border-b border-slate-100">
                    <dt className="text-[#64748B]">Highest-volume ward</dt>
                    <dd className="font-semibold text-[#102A43] text-right tabular-nums">
                      {calculated.topWard.name} ({calculated.topWard.count})
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3 py-1 border-b border-slate-100">
                    <dt className="text-[#64748B]">Most affected department</dt>
                    <dd className="font-semibold text-[#102A43] text-right tabular-nums">
                      {calculated.topDepartment.name} ({calculated.topDepartment.count})
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3 py-1 border-b border-slate-100">
                    <dt className="text-[#64748B]">Most frequent issue</dt>
                    <dd className="font-semibold text-[#102A43] text-right tabular-nums">
                      {calculated.topCategory.name} ({calculated.topCategory.count})
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3 py-1">
                    <dt className="text-[#64748B]">Unresolved Critical / High</dt>
                    <dd className="font-semibold text-red-700 text-right tabular-nums">
                      {calculated.criticalUnresolvedCount} Critical · {calculated.highUnresolvedCount} High
                    </dd>
                  </div>
                </dl>
              </div>

              {/* AI-Generated Recommendations */}
              <div className="mt-5 pt-4 border-t border-slate-200">
                <h3 className="text-xs font-semibold text-[#102A43] mb-2">
                  AI-generated recommendations
                </h3>

                {insightsError && (
                  <div role="alert" className="text-xs text-red-800 bg-red-50 border border-red-200 rounded-lg p-3 flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 text-red-700 mt-0.5" aria-hidden="true" />
                    <span>{insightsError}</span>
                  </div>
                )}

                {analyticsInsights ? (
                  <div className="space-y-3 text-sm text-[#172B4D]">
                    <p className="leading-relaxed">{analyticsInsights.executive_summary}</p>
                    <ul className="space-y-1.5 list-disc pl-5 text-sm leading-snug text-[#172B4D]">
                      {analyticsInsights.constituency_recommendations.map((rec, idx) => (
                        <li key={idx}>{rec}</li>
                      ))}
                    </ul>
                  </div>
                ) : (
                  <p className="text-xs text-[#64748B] leading-relaxed">
                    Run the Representative Analytics Agent to generate prioritized inspection
                    recommendations grounded in the {tickets.length} tickets currently in state.
                  </p>
                )}
              </div>
            </section>
          </div>

          {/* Complaint Management Table */}
          <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-5 border-b border-slate-200">
              <div>
                <h2 className="font-display text-lg font-bold text-[#102A43]">
                  Complaint Management
                </h2>
                <p className="text-xs text-[#64748B] mt-0.5 tabular-nums">
                  Showing {filteredTickets.length} of {tickets.length} ticket
                  {tickets.length === 1 ? '' : 's'}
                </p>
              </div>

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={clearFilters}
                  className="text-xs font-semibold text-[#0D9488] hover:underline self-start md:self-auto"
                >
                  Clear all filters
                </button>
              )}
            </div>

            {/* Search & Filters */}
            <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <div className="relative lg:col-span-1">
                <Search
                  className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search ID or issue..."
                  aria-label="Search complaints by ticket ID or description"
                  className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2 text-sm text-[#172B4D] placeholder:text-slate-400 focus:border-[#102A43] focus:outline-none"
                />
              </div>

              <select
                aria-label="Filter by department"
                value={deptFilter}
                onChange={(e) => setDeptFilter(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#172B4D]"
              >
                <option value="all">All departments</option>
                {departments.map((dept) => (
                  <option key={dept} value={dept}>
                    {dept}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by ward"
                value={wardFilter}
                onChange={(e) => setWardFilter(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#172B4D]"
              >
                <option value="all">All wards</option>
                {wards.map((ward) => (
                  <option key={ward} value={ward}>
                    {ward}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by urgency"
                value={priorityFilter}
                onChange={(e) => setPriorityFilter(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#172B4D]"
              >
                <option value="all">All priorities</option>
                <option value="Critical">Critical</option>
                <option value="High">High</option>
                <option value="Normal">Normal</option>
              </select>

              <select
                aria-label="Filter by status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#172B4D]"
              >
                <option value="all">All statuses</option>
                <option value="Pending">Pending</option>
                <option value="In Progress">In Progress</option>
                <option value="Resolved">Resolved</option>
              </select>
            </div>

            {/* Table */}
            <div className="mt-5 overflow-x-auto -mx-5 sm:mx-0">
              <div className="inline-block min-w-full align-middle px-5 sm:px-0">
                <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                  <thead>
                    <tr className="text-xs font-semibold text-[#64748B]">
                      <th scope="col" className="py-3 pr-4 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleSort('id')}
                          className="inline-flex items-center gap-1 hover:text-[#102A43]"
                        >
                          Ticket ID
                          <ArrowUpDown className="w-3 h-3" aria-hidden="true" />
                        </button>
                      </th>
                      <th scope="col" className="py-3 px-3 whitespace-nowrap">Location</th>
                      <th scope="col" className="py-3 px-3 whitespace-nowrap hidden xl:table-cell">Ward</th>
                      <th scope="col" className="py-3 px-3">Complaint</th>
                      <th scope="col" className="py-3 px-3 whitespace-nowrap">Department</th>
                      <th scope="col" className="py-3 px-3 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleSort('priority')}
                          className="inline-flex items-center gap-1 hover:text-[#102A43]"
                        >
                          Priority
                          <ArrowUpDown className="w-3 h-3" aria-hidden="true" />
                        </button>
                      </th>
                      <th scope="col" className="py-3 px-3 whitespace-nowrap hidden md:table-cell">
                        <button
                          type="button"
                          onClick={() => handleSort('createdAt')}
                          className="inline-flex items-center gap-1 hover:text-[#102A43]"
                        >
                          Date
                          <ArrowUpDown className="w-3 h-3" aria-hidden="true" />
                        </button>
                      </th>
                      <th scope="col" className="py-3 px-3 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleSort('status')}
                          className="inline-flex items-center gap-1 hover:text-[#102A43]"
                        >
                          Status
                          <ArrowUpDown className="w-3 h-3" aria-hidden="true" />
                        </button>
                      </th>
                      <th scope="col" className="py-3 pl-3 text-right whitespace-nowrap">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredTickets.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="py-10 text-center text-sm text-[#64748B]">
                          No complaints match your current search or filter criteria.
                          {hasActiveFilters && (
                            <button
                              type="button"
                              onClick={clearFilters}
                              className="ml-2 font-semibold text-[#0D9488] hover:underline"
                            >
                              Clear filters
                            </button>
                          )}
                        </td>
                      </tr>
                    ) : (
                      filteredTickets.map((ticket) => (
                        <tr
                          key={ticket.id}
                          className="hover:bg-[#F5F7FA]/80 transition-colors"
                        >
                          <td className="py-3 pr-4 font-mono text-xs font-semibold text-[#102A43] whitespace-nowrap tabular-nums">
                            {ticket.id}
                            {!ticket.isDemo && (
                              <span className="ml-1.5 font-sans text-[11px] font-semibold text-[#0D9488]">
                                New
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-3 text-[#172B4D] whitespace-nowrap">
                            {ticket.location}
                          </td>
                          <td className="py-3 px-3 text-xs text-[#64748B] whitespace-nowrap hidden xl:table-cell">
                            {ticket.ward}
                          </td>
                          <td className="py-3 px-3 text-[#172B4D] max-w-xs truncate">
                            {ticket.description}
                          </td>
                          <td className="py-3 px-3 text-[#172B4D] whitespace-nowrap">
                            {ticket.department}
                          </td>
                          <td className={`py-3 px-3 text-xs whitespace-nowrap ${priorityTextClass(ticket.priority)}`}>
                            {ticket.priority}
                          </td>
                          <td className="py-3 px-3 text-xs text-[#64748B] whitespace-nowrap tabular-nums hidden md:table-cell">
                            {formatDateShort(ticket.createdAt)}
                          </td>
                          <td className={`py-3 px-3 text-xs whitespace-nowrap ${statusTextClass(ticket.status)}`}>
                            {ticket.status}
                          </td>
                          <td className="py-3 pl-3 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => setSelectedTicketId(ticket.id)}
                              className="text-xs font-semibold text-[#102A43] hover:text-[#0D9488] transition-colors whitespace-nowrap"
                            >
                              View Details
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        </>
      )}

      {view !== 'complaints' && (
        <BudgetTransparency
          tickets={tickets}
          analyticsInsights={analyticsInsights}
          onGenerateInsights={handleGenerateInsights}
          isGeneratingInsights={isGeneratingInsights}
        />
      )}

      <TicketDetailsDrawer
        ticket={selectedTicket}
        onClose={() => setSelectedTicketId(null)}
      />
    </div>
  );
};
