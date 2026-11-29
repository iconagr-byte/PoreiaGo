import { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  ReferenceLine,
} from 'recharts';

function speedTone(kmh) {
  const n = Number(kmh) || 0;
  if (n < 3) return { label: 'Στάση', color: '#64748b', bg: 'bg-slate-100 text-slate-700' };
  if (n < 30) return { label: 'Αργά', color: '#16a34a', bg: 'bg-emerald-50 text-emerald-800' };
  if (n < 60) return { label: 'Κίνηση', color: '#ca8a04', bg: 'bg-amber-50 text-amber-900' };
  if (n < 90) return { label: 'Γρήγορα', color: '#ea580c', bg: 'bg-orange-50 text-orange-900' };
  return { label: 'Υψηλή', color: '#dc2626', bg: 'bg-rose-50 text-rose-800' };
}

function sourceChips(vehicle) {
  const sources = Array.isArray(vehicle?.gps_sources)
    ? vehicle.gps_sources
    : [vehicle?.source].filter(Boolean);
  const chips = [];
  const joined = sources.map((s) => String(s || '').toLowerCase()).join(' ');
  if (joined.includes('teltonika') || joined.includes('device') || joined.includes('tracker')) {
    chips.push({ id: 'hw', label: 'Teltonika', tone: 'bg-sky-50 text-sky-800 ring-sky-100' });
  }
  if (joined.includes('app') || joined.includes('driver') || joined.includes('phone')) {
    chips.push({ id: 'app', label: 'App', tone: 'bg-violet-50 text-violet-800 ring-violet-100' });
  }
  if (!chips.length) {
    chips.push({ id: 'gps', label: 'GPS', tone: 'bg-slate-50 text-slate-700 ring-slate-100' });
  }
  return chips;
}

function formatClock(iso) {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleTimeString('el-GR', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '—';
  }
}

function formatHeading(deg) {
  const n = Number(deg);
  if (!Number.isFinite(n)) return null;
  return `${Math.round(((n % 360) + 360) % 360)}°`;
}

function trackingAgeLabel(iso) {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return null;
  const mins = Math.max(0, Math.round((Date.now() - t) / 60000));
  if (mins < 60) return `${mins}λ online`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m ? `${h}ώ ${m}λ online` : `${h}ώ online`;
}

function downsample(points, maxSamples = 96) {
  const list = Array.isArray(points) ? points : [];
  if (list.length <= maxSamples) return list;
  const step = list.length / maxSamples;
  const out = [];
  for (let i = 0; i < maxSamples; i += 1) {
    out.push(list[Math.min(list.length - 1, Math.floor(i * step))]);
  }
  if (out[out.length - 1] !== list[list.length - 1]) out.push(list[list.length - 1]);
  return out;
}

/** Rich live fleet cards for Route History. */
export function ActiveFleetPanel({ vehicles = [], selected, onSelect }) {
  const summary = useMemo(() => {
    let moving = 0;
    let idle = 0;
    for (const v of vehicles) {
      const speed = Number(v.speed) || 0;
      if (speed >= 3) moving += 1;
      else idle += 1;
    }
    return { total: vehicles.length, moving, idle };
  }, [vehicles]);

  if (!vehicles.length) {
    return (
      <div className="rounded-[24px] border border-slate-200/80 bg-gradient-to-br from-slate-50 via-white to-sky-50/40 px-5 py-5">
        <div className="flex items-start gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white shadow-sm ring-1 ring-black/[0.04]">
            <span className="material-symbols-outlined text-[22px] text-slate-400">directions_bus</span>
          </span>
          <div>
            <p className="text-sm font-bold text-slate-900">Κανένα ενεργό λεωφορείο τώρα</p>
            <p className="mt-1 text-sm text-slate-500 leading-snug">
              Μόλις ανοίξει βάρδια ή σταλεί Teltonika GPS, εμφανίζεται εδώ με ταχύτητα, πηγή και
              κατάσταση για άμεση φόρτωση ιστορικού.
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <section className="rounded-[24px] border border-emerald-100/80 bg-gradient-to-br from-emerald-50/90 via-white to-sky-50/50 p-4 sm:p-5 shadow-sm overflow-hidden">
      <div className="flex flex-wrap items-end justify-between gap-3 mb-4">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-emerald-700/80">
            Ενεργός στόλος
          </p>
          <h3 className="mt-1 text-lg font-bold tracking-tight text-slate-900">
            Στον live χάρτη τώρα
          </h3>
        </div>
        <div className="flex flex-wrap gap-2">
          <span className="rounded-full bg-white px-3 py-1 text-xs font-bold text-slate-800 ring-1 ring-black/[0.06]">
            {summary.total} online
          </span>
          <span className="rounded-full bg-emerald-600/10 px-3 py-1 text-xs font-bold text-emerald-800">
            {summary.moving} σε κίνηση
          </span>
          <span className="rounded-full bg-slate-900/5 px-3 py-1 text-xs font-bold text-slate-600">
            {summary.idle} στάση
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
        {vehicles.map((v) => {
          const active =
            selected?.vehicle_id === v.vehicle_id ||
            (selected?.plate && v.plate && selected.plate === v.plate) ||
            (selected?.trip_id && v.trip_id && String(selected.trip_id) === String(v.trip_id));
          const tone = speedTone(v.speed);
          const chips = sourceChips(v);
          const heading = formatHeading(v.heading);
          const online = trackingAgeLabel(v.tracking_started_at);
          const idleMin =
            Number.isFinite(Number(v.idle_seconds)) && Number(v.idle_seconds) >= 60
              ? Math.round(Number(v.idle_seconds) / 60)
              : null;
          return (
            <button
              key={v.key}
              type="button"
              onClick={() => onSelect?.(v)}
              className={`group text-left rounded-[22px] border px-4 py-3.5 transition shadow-sm ${
                active
                  ? 'border-emerald-600 bg-emerald-700 text-white shadow-emerald-900/10'
                  : 'border-black/[0.05] bg-white/90 hover:border-emerald-300 hover:shadow-md'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className={`text-base font-bold tracking-tight truncate ${active ? 'text-white' : 'text-slate-900'}`}>
                    {v.plate || v.name || 'Όχημα'}
                  </p>
                  <p className={`mt-0.5 text-xs truncate ${active ? 'text-white/75' : 'text-slate-500'}`}>
                    {v.title || v.name || 'Χωρίς ενεργή εκδρομή'}
                  </p>
                </div>
                <span
                  className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                    active ? 'bg-white/15 text-white' : tone.bg
                  }`}
                >
                  {tone.label}
                </span>
              </div>

              <div className="mt-3 flex items-end justify-between gap-2">
                <div>
                  <p className={`text-[10px] font-bold uppercase tracking-wide ${active ? 'text-white/55' : 'text-slate-400'}`}>
                    Ταχύτητα
                  </p>
                  <p className={`text-2xl font-bold tabular-nums leading-none ${active ? 'text-white' : 'text-slate-900'}`}>
                    {Math.round(Number(v.speed) || 0)}
                    <span className={`ml-1 text-xs font-semibold ${active ? 'text-white/70' : 'text-slate-400'}`}>
                      km/h
                    </span>
                  </p>
                </div>
                <div className="text-right">
                  <p className={`text-[10px] font-bold uppercase tracking-wide ${active ? 'text-white/55' : 'text-slate-400'}`}>
                    Κατεύθυνση
                  </p>
                  <p className={`text-sm font-bold tabular-nums ${active ? 'text-white' : 'text-slate-800'}`}>
                    {heading || '—'}
                  </p>
                </div>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-1.5">
                {chips.map((chip) => (
                  <span
                    key={chip.id}
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold ring-1 ${
                      active ? 'bg-white/10 text-white ring-white/15' : chip.tone
                    }`}
                  >
                    {chip.label}
                  </span>
                ))}
                {v.trip_id ? (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      active ? 'bg-white/10 text-white' : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    #{v.trip_id}
                  </span>
                ) : null}
                {idleMin != null && Number(v.speed) < 3 ? (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      active ? 'bg-white/10 text-white' : 'bg-amber-50 text-amber-800'
                    }`}
                  >
                    ρελαντί {idleMin}λ
                  </span>
                ) : null}
              </div>

              <div
                className={`mt-3 flex flex-wrap items-center justify-between gap-2 border-t pt-2 text-[11px] ${
                  active ? 'border-white/15 text-white/70' : 'border-black/[0.05] text-slate-500'
                }`}
              >
                <span>{online || 'Ζωντανό σήμα'}</span>
                <span className="tabular-nums">
                  {v.timestamp ? `ενημ. ${formatClock(v.timestamp)}` : 'πάτα για ιστορικό'}
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}

/** Speed + distance graphics for the loaded route. */
export function RouteAnalyticsCharts({
  points = [],
  index = 0,
  totalKm = 0,
  maxSpeed = 0,
  movingAvg = 0,
  durationMin = null,
  onSelectIndex,
  /** 'stats' | 'charts' | 'all' — keep KPIs above the map, charts below */
  section = 'all',
}) {
  const [chartsOpen, setChartsOpen] = useState(false);

  const chartData = useMemo(() => {
    const sampled = downsample(points, 100);
    let cumKm = 0;
    return sampled.map((p, i) => {
      if (i > 0) {
        const prev = sampled[i - 1];
        const a = Number(prev?.lat);
        const b = Number(prev?.lng);
        const c = Number(p?.lat);
        const d = Number(p?.lng);
        if ([a, b, c, d].every(Number.isFinite)) {
          const toRad = (x) => (x * Math.PI) / 180;
          const dLat = toRad(c - a);
          const dLng = toRad(d - b);
          const h =
            Math.sin(dLat / 2) ** 2 +
            Math.cos(toRad(a)) * Math.cos(toRad(c)) * Math.sin(dLng / 2) ** 2;
          cumKm += (2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h))));
        }
      }
      const t = p?.recorded_at ? new Date(p.recorded_at) : null;
      const label =
        t && Number.isFinite(t.getTime())
          ? t.toLocaleTimeString('el-GR', { hour: '2-digit', minute: '2-digit' })
          : `${i + 1}`;
      // Map chart point back to nearest original index for scrubbing.
      const origIdx = Math.min(
        points.length - 1,
        Math.round((i / Math.max(1, sampled.length - 1)) * Math.max(0, points.length - 1)),
      );
      return {
        i: origIdx,
        label,
        speed: Math.round(Number(p?.speed_kmh) || 0),
        km: Number(cumKm.toFixed(2)),
      };
    });
  }, [points]);

  const playheadLabel = useMemo(() => {
    const p = points[index];
    if (!p?.recorded_at) return null;
    try {
      return new Date(p.recorded_at).toLocaleTimeString('el-GR', {
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return null;
    }
  }, [points, index]);

  const playheadKm = useMemo(() => {
    if (!chartData.length) return 0;
    const hit = chartData.find((row) => row.i >= index) || chartData[chartData.length - 1];
    return hit?.km ?? 0;
  }, [chartData, index]);

  const showStats = section === 'all' || section === 'stats';
  const showCharts = section === 'all' || section === 'charts';

  if (!chartData.length && !showStats) return null;

  const statsBlock = showStats ? (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
      <StatTile label="Απόσταση" value={`${Number.isFinite(totalKm) ? (totalKm < 10 ? totalKm.toFixed(1) : Math.round(totalKm)) : '—'} km`} icon="straighten" />
      <StatTile label="Μέγ. ταχύτητα" value={`${Math.round(maxSpeed || 0)} km/h`} icon="speed" />
      <StatTile label="Μέση κίνηση" value={`${Math.round(movingAvg || 0)} km/h`} icon="trending_flat" />
      <StatTile
        label="Διάρκεια"
        value={
          Number.isFinite(durationMin)
            ? durationMin >= 60
              ? `${Math.floor(durationMin / 60)}ώ ${Math.round(durationMin % 60)}λ`
              : `${Math.round(durationMin)}λ`
            : '—'
        }
        icon="timelapse"
      />
    </div>
  ) : null;

  if (!showCharts) {
    return statsBlock;
  }

  if (!chartData.length) {
    return showStats ? statsBlock : null;
  }

  const chartsBlock = (
    <div className="rounded-[18px] border border-black/[0.05] bg-white/90 shadow-sm overflow-hidden">
      <button
        type="button"
        onClick={() => setChartsOpen((v) => !v)}
        className="w-full flex items-center justify-between gap-3 px-3.5 py-2.5 text-left hover:bg-slate-50/80 transition-colors"
        aria-expanded={chartsOpen}
      >
        <span className="flex items-center gap-2 min-w-0">
          <span className="material-symbols-outlined text-[18px] text-slate-400">show_chart</span>
          <span className="text-sm font-bold text-slate-800 truncate">Γραφήματα διαδρομής</span>
          <span className="text-[11px] font-semibold text-slate-400 tabular-nums hidden sm:inline">
            {playheadLabel ? `· ${playheadLabel}` : ''}
            {` · ${playheadKm.toFixed(1)}/${(Number(totalKm) || 0).toFixed(1)} km`}
          </span>
        </span>
        <span className="material-symbols-outlined text-[20px] text-slate-400 shrink-0">
          {chartsOpen ? 'expand_less' : 'expand_more'}
        </span>
      </button>
      {chartsOpen ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2 px-2.5 pb-2.5 pt-0.5">
          <ChartCard
            title="Ταχύτητα"
            subtitle={playheadLabel ? `Τώρα · ${playheadLabel}` : 'km/h'}
          >
            <ResponsiveContainer width="100%" height={96}>
              <AreaChart
                data={chartData}
                margin={{ top: 4, right: 6, left: -22, bottom: 0 }}
                onClick={(state) => {
                  const idx = state?.activePayload?.[0]?.payload?.i;
                  if (Number.isFinite(idx)) onSelectIndex?.(idx);
                }}
              >
                <defs>
                  <linearGradient id="routeSpeedFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#0040df" stopOpacity={0.35} />
                    <stop offset="100%" stopColor="#0040df" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 9, fill: '#94a3b8' }} axisLine={false} tickLine={false} minTickGap={32} height={18} />
                <YAxis tick={{ fontSize: 9, fill: '#94a3b8' }} axisLine={false} tickLine={false} width={28} />
                <Tooltip
                  contentStyle={{
                    borderRadius: 12,
                    border: '1px solid rgba(0,0,0,0.06)',
                    fontSize: 12,
                  }}
                  formatter={(value) => [`${value} km/h`, 'Ταχύτητα']}
                />
                {playheadLabel ? (
                  <ReferenceLine x={playheadLabel} stroke="#0040df" strokeDasharray="4 4" />
                ) : null}
                <Area
                  type="monotone"
                  dataKey="speed"
                  stroke="#0040df"
                  strokeWidth={2}
                  fill="url(#routeSpeedFill)"
                  isAnimationActive={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </ChartCard>

          <ChartCard
            title="Απόσταση"
            subtitle={`${playheadKm.toFixed(1)} / ${(Number(totalKm) || 0).toFixed(1)} km`}
          >
            <ResponsiveContainer width="100%" height={96}>
              <AreaChart
                data={chartData}
                margin={{ top: 4, right: 6, left: -22, bottom: 0 }}
                onClick={(state) => {
                  const idx = state?.activePayload?.[0]?.payload?.i;
                  if (Number.isFinite(idx)) onSelectIndex?.(idx);
                }}
              >
                <defs>
                  <linearGradient id="routeKmFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#0f766e" stopOpacity={0.35} />
                    <stop offset="100%" stopColor="#0f766e" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 9, fill: '#94a3b8' }} axisLine={false} tickLine={false} minTickGap={32} height={18} />
                <YAxis tick={{ fontSize: 9, fill: '#94a3b8' }} axisLine={false} tickLine={false} width={28} />
                <Tooltip
                  contentStyle={{
                    borderRadius: 12,
                    border: '1px solid rgba(0,0,0,0.06)',
                    fontSize: 12,
                  }}
                  formatter={(value) => [`${value} km`, 'Απόσταση']}
                />
                {playheadLabel ? (
                  <ReferenceLine x={playheadLabel} stroke="#0f766e" strokeDasharray="4 4" />
                ) : null}
                <Area
                  type="monotone"
                  dataKey="km"
                  stroke="#0f766e"
                  strokeWidth={2}
                  fill="url(#routeKmFill)"
                  isAnimationActive={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </ChartCard>
        </div>
      ) : null}
    </div>
  );

  if (section === 'charts') return chartsBlock;

  return (
    <div className="space-y-3">
      {statsBlock}
      {chartsBlock}
    </div>
  );
}

function StatTile({ label, value, icon }) {
  return (
    <div className="rounded-[20px] border border-black/[0.05] bg-white px-3.5 py-3 shadow-sm">
      <div className="flex items-center gap-1.5 text-slate-400">
        <span className="material-symbols-outlined text-[15px]">{icon}</span>
        <p className="text-[10px] font-bold uppercase tracking-wide">{label}</p>
      </div>
      <p className="mt-1.5 text-lg font-bold tabular-nums text-slate-900 leading-tight">{value}</p>
    </div>
  );
}

function ChartCard({ title, subtitle, children }) {
  return (
    <div className="rounded-[14px] border border-black/[0.04] bg-slate-50/60 px-2.5 pt-2 pb-1">
      <div className="flex items-center justify-between gap-2 px-0.5 mb-0.5">
        <p className="text-xs font-bold text-slate-800">{title}</p>
        <p className="text-[10px] font-semibold text-slate-400 tabular-nums">{subtitle}</p>
      </div>
      {children}
    </div>
  );
}
