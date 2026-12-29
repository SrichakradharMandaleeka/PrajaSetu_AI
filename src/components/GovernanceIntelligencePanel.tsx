import React, { useMemo, useState } from 'react';
import { AlertTriangle, MapPin, RefreshCw, Sparkles } from 'lucide-react';
import type { GovernanceIntelligenceDTO } from '../types';
import { apiFetch } from '../utils/api';

// Andhra Pradesh bounding box for accurate relative SVG projection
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

export const GovernanceIntelligencePanel: React.FC<{ onOpenGrievance: (id: string) => void }> = ({
  onOpenGrievance,
}) => {
  const [data, setData] = useState<GovernanceIntelligenceDTO | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedDistrict, setSelectedDistrict] = useState<string | null>(null);

  const runAnalysis = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<GovernanceIntelligenceDTO>('/api/gov/intelligence', {
        method: 'POST',
      });
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not run governance intelligence.');
    } finally {
      setLoading(false);
    }
  };

  const districtClusters = useMemo(() => {
    if (!data?.mapPoints) return [];
    const grouped = new Map<
      string,
      { district: string; lat: number; lng: number; count: number; critical: number; ids: string[] }
    >();
    for (const pt of data.mapPoints) {
      const key = pt.district;
      const cur = grouped.get(key) ?? {
        district: pt.district,
        lat: pt.latitude,
        lng: pt.longitude,
        count: 0,
        critical: 0,
        ids: [],
      };
      cur.count += 1;
      if (pt.priority === 'Critical' || pt.priority === 'High') cur.critical += 1;
      cur.ids.push(pt.id);
      grouped.set(key, cur);
    }
    return [...grouped.values()];
  }, [data?.mapPoints]);

  const activeDistrictPoints = useMemo(() => {
    if (!data?.mapPoints || !selectedDistrict) return [];
    return data.mapPoints.filter((p) => p.district === selectedDistrict);
  }, [data?.mapPoints, selectedDistrict]);

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="text-xs font-semibold text-[#0D9488] flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5" /> AI Governance Intelligence
          </p>
          <h2 className="font-display text-xl font-bold text-[#102A43] mt-0.5">
            Recurring Issue Detection &amp; District Cluster Map
          </h2>
          <p className="text-xs text-[#64748B] mt-1">
            Groups related citizen complaints across shared localities and generates consolidated
            inspection reports without ever auto-merging or closing individual grievances.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void runAnalysis()}
          disabled={loading}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#102A43] hover:bg-[#1B3A57] text-white text-xs font-semibold shrink-0 cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          {loading ? 'Analyzing Live Data…' : data ? 'Refresh Intelligence' : 'Run Governance Intelligence'}
        </button>
      </div>

      {error && (
        <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-xs text-red-800">
          {error}
        </div>
      )}

      {!data ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center space-y-3">
          <MapPin className="w-8 h-8 text-[#0D9488] mx-auto" />
          <p className="text-sm font-bold text-[#102A43]">Ready to scan live PostgreSQL grievances</p>
          <p className="text-xs text-[#64748B] max-w-md mx-auto">
            Click &ldquo;Run Governance Intelligence&rdquo; to detect geographic clusters, systemic
            infrastructure issues, and preventive action plans across Andhra Pradesh.
          </p>
        </div>
      ) : (
        <>
          <div className="bg-white border border-slate-200 rounded-2xl p-5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#64748B] mb-1.5">
              Executive Overview (Advisory)
            </h3>
            <p className="text-sm text-[#172B4D] leading-relaxed">{data.executive_overview}</p>
          </div>

          {/* Interactive Geospatial Cluster Map */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-[#102A43]">
                  Interactive Andhra Pradesh Grievance Map ({data.mapPoints.length} geolocated cases)
                </h3>
                <span className="text-[11px] text-[#64748B]">Click a marker to inspect</span>
              </div>
              <div className="rounded-xl bg-[#F0F6FA] border border-slate-200 overflow-hidden">
                <svg viewBox="0 0 600 380" className="w-full h-auto" role="img" aria-label="Andhra Pradesh grievance cluster map">
                  {/* Subtle lat/lng graticule */}
                  {[80, 160, 240, 320].map((y) => (
                    <line key={`hy-${y}`} x1="20" y1={y} x2="580" y2={y} stroke="#dbe7f0" strokeWidth="1" strokeDasharray="3 4" />
                  ))}
                  {[120, 240, 360, 480].map((x) => (
                    <line key={`vx-${x}`} x1={x} y1="20" x2={x} y2="360" stroke="#dbe7f0" strokeWidth="1" strokeDasharray="3 4" />
                  ))}
                  {/* Stylized AP coast & state contour */}
                  <path
                    d="M 85 280 L 140 240 L 195 205 L 250 185 L 330 160 L 420 120 L 505 70 L 545 85 L 520 135 L 445 190 L 385 235 L 340 280 L 295 320 L 210 340 L 125 320 Z"
                    fill="#e2eef6"
                    stroke="#94b8d0"
                    strokeWidth="2"
                  />
                  <text x="200" y="362" fill="#64748B" fontSize="10" fontWeight="600">
                    ANDHRA PRADESH — LIVE DISTRICT CLUSTERS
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
                        <circle
                          cx={x}
                          cy={y}
                          r={r}
                          fill={fill}
                          stroke="#ffffff"
                          strokeWidth="2"
                        />
                        <text
                          x={x}
                          y={y + 4}
                          textAnchor="middle"
                          fill="#ffffff"
                          fontSize="11"
                          fontWeight="700"
                        >
                          {cl.count}
                        </text>
                        <text
                          x={x}
                          y={y + r + 12}
                          textAnchor="middle"
                          fill="#102A43"
                          fontSize="9"
                          fontWeight="600"
                        >
                          {cl.district}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </div>
              {districtClusters.length === 0 && (
                <p className="text-xs text-[#64748B]">
                  No grievances have district location coordinates yet. Citizens selecting a district
                  during submission will appear here automatically.
                </p>
              )}
            </div>

            {/* Selected District Drill-down */}
            <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
              <h3 className="text-sm font-bold text-[#102A43]">
                {selectedDistrict ? `${selectedDistrict} District Cases` : 'Cluster Details'}
              </h3>
              {!selectedDistrict ? (
                <p className="text-xs text-[#64748B] py-4">
                  Select a district marker on the map to inspect individual complaints inside that area.
                </p>
              ) : (
                <div className="space-y-2 max-h-80 overflow-y-auto">
                  {activeDistrictPoints.map((pt) => (
                    <button
                      key={pt.id}
                      type="button"
                      onClick={() => onOpenGrievance(pt.id)}
                      className="w-full text-left rounded-xl bg-slate-50 border border-slate-200 p-3 hover:border-[#0D9488] cursor-pointer"
                    >
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-mono font-bold text-[#0D9488]">{pt.id}</span>
                        <span className="font-semibold text-[#102A43]">{pt.priority}</span>
                      </div>
                      <p className="text-xs font-semibold text-[#102A43] mt-0.5">{pt.title}</p>
                      <p className="text-[11px] text-[#64748B]">
                        {pt.category} · {[pt.locality, pt.ward].filter(Boolean).join(', ') || pt.district}
                      </p>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Consolidated AI Problem Clusters */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {data.consolidated_clusters.map((cluster, idx) => (
              <div key={idx} className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[#0D9488]">
                      {cluster.category} · {cluster.area_label}
                    </span>
                    <h4 className="text-sm font-bold text-[#102A43] mt-0.5">{cluster.cluster_title}</h4>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                      cluster.severity === 'Critical'
                        ? 'bg-red-100 text-red-800'
                        : cluster.severity === 'High'
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-slate-100 text-slate-700'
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
                      onClick={() => onOpenGrievance(id)}
                      className="px-2 py-0.5 rounded bg-slate-100 hover:bg-teal-100 font-mono text-[11px] font-semibold text-[#102A43] cursor-pointer"
                    >
                      {id}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>

          {data.systemic_recommendations.length > 0 && (
            <div className="bg-amber-50/70 border border-amber-200 rounded-2xl p-5 space-y-2">
              <h3 className="text-xs font-bold text-amber-900 flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4" /> Systemic Preventive Recommendations
              </h3>
              <ul className="list-disc list-inside text-xs text-amber-950 space-y-1">
                {data.systemic_recommendations.map((rec, i) => (
                  <li key={i}>{rec}</li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </div>
  );
};
