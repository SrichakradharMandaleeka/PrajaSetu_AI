import React, { useMemo } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BUDGET_SECTORS } from '../data/demoData';
import { AnalyticsInsightsResponse, Ticket } from '../types';
import { countSectorComplaints, formatLakhs } from '../utils/format';

interface BudgetTransparencyProps {
  tickets: Ticket[];
  analyticsInsights: AnalyticsInsightsResponse | null;
  onGenerateInsights: () => void;
  isGeneratingInsights: boolean;
}

export const BudgetTransparency: React.FC<BudgetTransparencyProps> = ({
  tickets,
  analyticsInsights,
  onGenerateInsights,
  isGeneratingInsights,
}) => {
  const sectorRows = useMemo(() => {
    return BUDGET_SECTORS.map((sector) => {
      const remainingLakhs = sector.allocatedLakhs - sector.utilizedLakhs;
      const utilizationPct = Math.round((sector.utilizedLakhs / sector.allocatedLakhs) * 100);
      const counts = countSectorComplaints(sector, tickets);
      return {
        ...sector,
        shortName: sector.name.replace(' & Buildings', '').replace('Streetlights & ', ''),
        remainingLakhs,
        utilizationPct,
        complaintCount: counts.total,
        unresolvedCount: counts.unresolved,
      };
    });
  }, [tickets]);

  const totals = useMemo(() => {
    const allocated = sectorRows.reduce((sum, s) => sum + s.allocatedLakhs, 0);
    const utilized = sectorRows.reduce((sum, s) => sum + s.utilizedLakhs, 0);
    const remaining = allocated - utilized;
    const pct = allocated > 0 ? Math.round((utilized / allocated) * 100) : 0;
    return { allocated, utilized, remaining, pct };
  }, [sectorRows]);

  const highestBudgetSector = sectorRows[0];
  const highestComplaintSector = [...sectorRows].sort((a, b) => b.complaintCount - a.complaintCount)[0];

  return (
    <section aria-labelledby="budget-heading" className="space-y-8">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-5 border-b border-slate-200">
        <div>
          <p className="text-xs font-medium text-[#B45309] mb-1">
            Generic illustrative constituency budget data for 2026–27 · Not verified government expenditure
          </p>
          <h2 id="budget-heading" className="font-display text-2xl sm:text-3xl font-bold text-[#102A43]">
            2026–27 Constituency Budget & Utilization
          </h2>
          <p className="mt-1.5 text-sm sm:text-base text-[#64748B]">
            Understand how allocated resources compare with utilized expenditure.
          </p>
        </div>

        <div className="text-left md:text-right shrink-0">
          <p className="text-xs text-[#64748B]">Total illustrative allocation</p>
          <p className="font-display text-2xl font-bold text-[#102A43] tabular-nums">
            {formatLakhs(totals.allocated)}
          </p>
          <p className="text-xs text-[#0D9488] font-medium tabular-nums">
            {formatLakhs(totals.utilized)} utilized ({totals.pct}%) · {formatLakhs(totals.remaining)} remaining
          </p>
        </div>
      </div>

      {/* 4 Sector Budget Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {sectorRows.map((sector) => (
          <div
            key={sector.id}
            className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between"
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-[#102A43]">{sector.name}</h3>
                <span
                  aria-hidden="true"
                  className="w-2.5 h-2.5 rounded-xs shrink-0"
                  style={{ backgroundColor: sector.color }}
                />
              </div>

              <p className="mt-3 font-display text-2xl font-bold text-[#102A43] tabular-nums">
                {formatLakhs(sector.allocatedLakhs)}
              </p>
              <p className="text-xs text-[#64748B]">Allocated (FY 2026–27)</p>

              <dl className="mt-4 pt-3 border-t border-slate-100 space-y-1.5 text-xs">
                <div className="flex justify-between gap-2">
                  <dt className="text-[#64748B]">Utilized</dt>
                  <dd className="font-semibold text-[#172B4D] tabular-nums">
                    {formatLakhs(sector.utilizedLakhs)} ({sector.utilizationPct}%)
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-[#64748B]">Remaining</dt>
                  <dd className="font-semibold text-[#0D9488] tabular-nums">
                    {formatLakhs(sector.remainingLakhs)}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-[#64748B]">Related complaints</dt>
                  <dd className="font-semibold text-[#102A43] tabular-nums">
                    {sector.complaintCount} ({sector.unresolvedCount} open)
                  </dd>
                </div>
              </dl>
            </div>

            <div className="mt-4">
              <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                <div
                  className="h-full rounded-full transition-all"
                  style={{ width: `${sector.utilizationPct}%`, backgroundColor: sector.color }}
                />
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Recharts Visualizations */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* 1. Budget Allocation Pie Chart */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6">
          <h3 className="font-display text-base font-semibold text-[#102A43]">
            Budget Allocation Share
          </h3>
          <p className="text-xs text-[#64748B] mt-0.5">Distribution of {formatLakhs(totals.allocated)} across core sectors</p>
          <div className="mt-4 h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={sectorRows}
                  dataKey="allocatedLakhs"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius={52}
                  outerRadius={88}
                  paddingAngle={2}
                >
                  {sectorRows.map((entry) => (
                    <Cell key={entry.id} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip
                  formatter={(value: unknown) => formatLakhs(Number(value ?? 0))}
                  contentStyle={{ borderRadius: 8, borderColor: '#CBD5E1', fontSize: 12 }}
                />
                <Legend wrapperStyle={{ fontSize: 12 }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* 2. Allocated vs Utilized Bar Chart */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6">
          <h3 className="font-display text-base font-semibold text-[#102A43]">
            Allocated vs Utilized (₹ Lakhs)
          </h3>
          <p className="text-xs text-[#64748B] mt-0.5">Side-by-side expenditure comparison by sector</p>
          <div className="mt-4 h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={sectorRows} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="shortName" tick={{ fontSize: 11, fill: '#475569' }} />
                <YAxis tick={{ fontSize: 11, fill: '#475569' }} />
                <Tooltip
                  formatter={(value: unknown) => formatLakhs(Number(value ?? 0))}
                  contentStyle={{ borderRadius: 8, borderColor: '#CBD5E1', fontSize: 12 }}
                />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="allocatedLakhs" name="Allocated" fill="#102A43" radius={[4, 4, 0, 0]} />
                <Bar dataKey="utilizedLakhs" name="Utilized" fill="#0D9488" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* 3. Sector-wise Utilization Progress Bars */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6">
          <h3 className="font-display text-base font-semibold text-[#102A43]">
            Sector-Wise Utilization Progress
          </h3>
          <p className="text-xs text-[#64748B] mt-0.5">Percentage of illustrative allocation spent to date</p>
          <div className="mt-6 space-y-5">
            {sectorRows.map((sector) => (
              <div key={sector.id}>
                <div className="flex items-baseline justify-between gap-2 text-sm mb-1.5">
                  <span className="font-medium text-[#172B4D]">{sector.name}</span>
                  <span className="text-xs text-[#64748B] tabular-nums">
                    <span className="font-semibold text-[#102A43]">{sector.utilizationPct}%</span>
                    {' · '}
                    {formatLakhs(sector.utilizedLakhs)} / {formatLakhs(sector.allocatedLakhs)}
                  </span>
                </div>
                <div className="w-full h-3 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className="h-full rounded-full"
                    style={{ width: `${sector.utilizationPct}%`, backgroundColor: sector.color }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* 4. Complaint Count by Sector Chart */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6">
          <h3 className="font-display text-base font-semibold text-[#102A43]">
            Live Complaints by Budget Sector
          </h3>
          <p className="text-xs text-[#64748B] mt-0.5">Updates immediately as citizens submit new tickets</p>
          <div className="mt-4 h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={sectorRows} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="shortName" tick={{ fontSize: 11, fill: '#475569' }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#475569' }} />
                <Tooltip contentStyle={{ borderRadius: 8, borderColor: '#CBD5E1', fontSize: 12 }} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="complaintCount" name="Total tickets" fill="#173B5E" radius={[4, 4, 0, 0]} />
                <Bar dataKey="unresolvedCount" name="Unresolved" fill="#F59E0B" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Budget & Complaint Correlation Insights */}
      <div className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200">
          <div>
            <h3 className="font-display text-lg font-bold text-[#102A43]">
              Budget & Complaint Correlation
            </h3>
            <p className="text-xs text-[#64748B] mt-0.5">
              Advisory comparison only. PrajaSetu AI cannot authorize government spending or automatically allocate funds.
            </p>
          </div>
          {!analyticsInsights && (
            <button
              type="button"
              onClick={onGenerateInsights}
              disabled={isGeneratingInsights}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#102A43] rounded-lg hover:bg-[#173B5E] transition-colors disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              {isGeneratingInsights ? 'Generating AI notes...' : 'Generate AI Correlation Notes'}
            </button>
          )}
        </div>

        <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-6 text-sm">
          <div>
            <h4 className="text-xs font-semibold text-[#0D9488] mb-2">
              Calculated from current records
            </h4>
            <ul className="space-y-2 text-[#172B4D] list-disc pl-5 leading-relaxed">
              {highestBudgetSector && (
                <li>
                  <span className="font-semibold">{highestBudgetSector.name}</span> holds the largest
                  illustrative allocation ({formatLakhs(highestBudgetSector.allocatedLakhs)},{' '}
                  {formatLakhs(highestBudgetSector.remainingLakhs)} remaining) with{' '}
                  <span className="tabular-nums font-medium">{highestBudgetSector.unresolvedCount}</span>{' '}
                  unresolved complaint{highestBudgetSector.unresolvedCount === 1 ? '' : 's'}.
                </li>
              )}
              {highestComplaintSector && (
                <li>
                  <span className="font-semibold">{highestComplaintSector.name}</span> currently has
                  the highest linked ticket count ({highestComplaintSector.complaintCount} total,{' '}
                  {highestComplaintSector.utilizationPct}% illustrative budget utilized).
                </li>
              )}
              <li>
                Across all four listed sectors,{' '}
                <span className="font-semibold tabular-nums">{formatLakhs(totals.remaining)}</span>{' '}
                remains unutilized out of{' '}
                <span className="tabular-nums">{formatLakhs(totals.allocated)}</span> in the
                illustrative 2026–27 model.
              </li>
            </ul>
          </div>

          <div>
            <h4 className="text-xs font-semibold text-[#102A43] mb-2">
              AI-generated advisory notes
            </h4>
            {analyticsInsights ? (
              <ul className="space-y-2 text-[#172B4D] list-disc pl-5 leading-relaxed">
                {analyticsInsights.budget_correlation_notes.map((note, idx) => (
                  <li key={idx}>{note}</li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-[#64748B] leading-relaxed">
                Click <span className="font-medium text-[#102A43]">Generate AI Correlation Notes</span>{' '}
                to have the Representative Analytics Agent compare live complaint concentrations
                against these illustrative 2026–27 sector balances.
              </p>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};
