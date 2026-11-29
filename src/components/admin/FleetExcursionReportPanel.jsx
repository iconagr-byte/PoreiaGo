import { useEffect, useMemo, useState } from 'react';
import {
  buildExcursionReport,
  enrichExcursionStops,
  exportExcursionReportHtml,
  formatDurationMin,
} from '../../lib/admin/fleetExcursionReport.js';

function Stat({ label, value, hint }) {
  return (
    <div className="rounded-2xl border border-black/[0.05] bg-white/80 px-3.5 py-3 shadow-sm">
      <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">{label}</p>
      <p className="mt-1 text-xl font-bold tracking-tight text-slate-900 tabular-nums">{value}</p>
      {hint ? <p className="mt-0.5 text-xs text-slate-500">{hint}</p> : null}
    </div>
  );
}

/**
 * On-screen preview of the driver excursion GPS report + print/share CTA.
 */
export default function FleetExcursionReportPanel({
  points = [],
  plate = '',
  driverName = '',
  tripId = null,
  tripTitle = '',
  dateLabel = '',
  sessionLabel = '',
  officeName = '',
  officeLogoUrl = '',
  onError,
}) {
  const report = useMemo(
    () =>
      buildExcursionReport(points, {
        plate,
        driverName,
        tripId,
        tripTitle,
        dateLabel,
        sessionLabel,
        officeName,
        officeLogoUrl,
      }),
    [
      points,
      plate,
      driverName,
      tripId,
      tripTitle,
      dateLabel,
      sessionLabel,
      officeName,
      officeLogoUrl,
    ],
  );
  const [stops, setStops] = useState(report.stops || []);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const ac = new AbortController();
    setStops(report.stops || []);
    if (!report.stops?.length) return undefined;
    enrichExcursionStops(report.stops, { signal: ac.signal })
      .then((rows) => {
        if (!cancelled && rows?.length) setStops(rows);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      ac.abort();
    };
  }, [report]);

  if (!report.pointCount) return null;

  const alt = report.altitude;
  const runExport = async (opts) => {
    setExporting(true);
    try {
      const result = await exportExcursionReportHtml(
        { ...report, stops: stops.length ? stops : report.stops },
        opts,
      );
      if (result?.mode === 'download') {
        onError?.(
          'Άνοιξε η λήψη HTML — άνοιξέ την και επίλεξε «Εκτύπωση» / Save as PDF στον browser.',
        );
      }
      if (result?.report?.stops) setStops(result.report.stops);
      return result;
    } catch (err) {
      onError?.(err?.message || 'Αποτυχία έκθεσης');
      return null;
    } finally {
      setExporting(false);
    }
  };

  return (
    <section className="overflow-hidden rounded-[28px] border border-sky-100/90 bg-gradient-to-br from-sky-50/90 via-white to-slate-50 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-sky-100/80 px-5 py-4">
        <div className="min-w-0">
          {(officeLogoUrl || officeName) && (
            <div className="mb-3 flex items-center gap-3">
              {officeLogoUrl ? (
                <img
                  src={officeLogoUrl}
                  alt={officeName || 'Λογότυπο γραφείου'}
                  className="h-11 w-auto max-w-[160px] rounded-xl border border-sky-100 bg-white object-contain p-1 shadow-sm"
                />
              ) : null}
              <div className="min-w-0">
                <p className="text-base font-bold tracking-tight text-slate-900">
                  {officeName || 'Γραφείο'}
                </p>
                <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-sky-700/80">
                  Έκθεση οδηγού
                </p>
              </div>
            </div>
          )}
          {!officeLogoUrl && !officeName ? (
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-sky-700/80">
              Έκθεση οδηγού
            </p>
          ) : null}
          <h3 className="mt-1 text-lg font-bold tracking-tight text-slate-900">
            Πλήρης διαδρομή εκδρομής
          </h3>
          <p className="mt-1 max-w-xl text-sm leading-snug text-slate-500">
            Μέση/μέγιστη ταχύτητα, υψόμετρα, στάσεις GPS, χρόνος κίνησης vs στάσης — για να δώσει το
            γραφείο αναφορά στον οδηγό.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={exporting}
            onClick={() => runExport({ autoPrint: true })}
            className="inline-flex items-center gap-1.5 rounded-2xl bg-[#0040df] px-4 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-[#0036bf] disabled:opacity-60"
          >
            <span className="material-symbols-outlined text-[18px]">
              {exporting ? 'progress_activity' : 'print'}
            </span>
            {exporting ? 'Ετοιμάζεται…' : 'Εκτύπωση / PDF'}
          </button>
          <button
            type="button"
            disabled={exporting}
            onClick={() => runExport({ autoPrint: false, downloadOnly: true })}
            className="inline-flex items-center gap-1.5 rounded-2xl border border-sky-200 bg-white px-3.5 py-2.5 text-sm font-bold text-slate-800 hover:bg-sky-50 disabled:opacity-60"
            title="Λήψη HTML αν ο browser μπλοκάρει popup"
          >
            <span className="material-symbols-outlined text-[18px]">download</span>
            Λήψη
          </button>
        </div>
      </div>

      <div className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Απόσταση" value={`${report.distanceKm.toFixed(1)} χλμ`} hint={sessionLabel || 'διαδρομή'} />
        <Stat
          label="Μέση · Μέγιστη"
          value={`${Math.round(report.movingAvgKmh)} · ${Math.round(report.maxSpeedKmh)}`}
          hint="km/h σε κίνηση"
        />
        <Stat
          label="Στάσεις GPS"
          value={String(report.stopCount)}
          hint={
            report.longestStopMin
              ? `μεγ. ${formatDurationMin(report.longestStopMin)}`
              : 'χωρίς μακριά στάση'
          }
        />
        <Stat
          label="Υψόμετρο"
          value={
            alt.available
              ? `${Math.round(alt.minM)}–${Math.round(alt.maxM)} m`
              : '—'
          }
          hint={
            alt.available
              ? `+${Math.round(alt.gainM)} / −${Math.round(alt.lossM)} m`
              : 'χωρίς υψόμετρο στο GPS'
          }
        />
      </div>

      {report.series.length >= 2 ? (
        <div className="border-t border-sky-100/70 px-4 py-3">
          <div className="overflow-hidden rounded-2xl bg-gradient-to-br from-slate-50 to-sky-50/60 p-3 ring-1 ring-black/[0.04]">
            <div className="mb-2 flex items-center justify-between gap-2">
              <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">
                Προεπισκόπηση ταχύτητας
              </p>
              <p className="text-[11px] font-semibold tabular-nums text-slate-500">
                0 – {Math.round(report.maxSpeedKmh)} km/h
              </p>
            </div>
            <svg viewBox="0 0 320 56" className="h-14 w-full" aria-hidden>
              <defs>
                <linearGradient id="exSpeedFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#0040df" stopOpacity="0.28" />
                  <stop offset="100%" stopColor="#0040df" stopOpacity="0.02" />
                </linearGradient>
              </defs>
              {(() => {
                const vals = report.series.map((p) => p.speed);
                const max = Math.max(...vals, 1);
                const step = 320 / Math.max(vals.length - 1, 1);
                const pts = vals.map((v, i) => {
                  const x = i * step;
                  const y = 48 - (v / max) * 40;
                  return [x, y];
                });
                const line = pts
                  .map((p, i) => `${i === 0 ? 'M' : 'L'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`)
                  .join(' ');
                const area = `${line} L${pts[pts.length - 1][0].toFixed(1)} 52 L0 52 Z`;
                return (
                  <>
                    <path d={area} fill="url(#exSpeedFill)" />
                    <path
                      d={line}
                      fill="none"
                      stroke="#0040df"
                      strokeWidth="2.4"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </>
                );
              })()}
            </svg>
            <p className="mt-1 text-[11px] text-slate-500">
              Στην εκτύπωση: πραγματικός χάρτης + γραφήματα ταχύτητας / υψομέτρου
            </p>
          </div>
        </div>
      ) : null}

      <div className="grid gap-3 border-t border-sky-100/70 px-4 py-4 sm:grid-cols-3">
        <div className="rounded-2xl bg-white/70 px-3.5 py-3 ring-1 ring-black/[0.04]">
          <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">Κίνηση</p>
          <p className="mt-1 text-sm font-bold text-slate-900">
            {formatDurationMin(report.movingMin)}
          </p>
        </div>
        <div className="rounded-2xl bg-white/70 px-3.5 py-3 ring-1 ring-black/[0.04]">
          <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">Στάση</p>
          <p className="mt-1 text-sm font-bold text-slate-900">
            {formatDurationMin(report.stoppedMin)}
          </p>
        </div>
        <div className="rounded-2xl bg-white/70 px-3.5 py-3 ring-1 ring-black/[0.04]">
          <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">
            ≥ {report.overspeedThresholdKmh} km/h
          </p>
          <p className="mt-1 text-sm font-bold text-slate-900">
            {report.overspeedPct.toFixed(1)}% χρόνου
          </p>
        </div>
      </div>

      {stops.length ? (
        <div className="border-t border-sky-100/70 px-4 pb-4">
          <p className="mb-2 text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">
            Χρονολόγιο στάσεων
          </p>
          <ul className="space-y-1.5">
            {stops.slice(0, 8).map((s) => (
              <li
                key={s.index}
                className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-white/80 px-3 py-2 text-sm ring-1 ring-black/[0.04]"
              >
                <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-slate-900 text-[11px] font-bold text-white">
                  {s.index}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-slate-800">
                    {new Date(s.startedAt).toLocaleTimeString('el-GR', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                    {' – '}
                    {new Date(s.endedAt).toLocaleTimeString('el-GR', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                    <span className="ml-2 font-normal text-slate-500">
                      {formatDurationMin(s.dwellMin)}
                    </span>
                  </p>
                  <p className="truncate text-xs text-slate-600">
                    {s.placeLabel || s.placeName || 'Εντοπισμός μέρους…'}
                    {s.placeDetail ? ` · ${s.placeDetail}` : ''}
                  </p>
                </div>
                <span className="ml-auto font-mono text-[11px] text-slate-400">
                  {s.lat.toFixed(4)}, {s.lng.toFixed(4)}
                </span>
              </li>
            ))}
            {stops.length > 8 ? (
              <li className="px-1 text-xs text-slate-500">
                +{stops.length - 8} ακόμη στην εκτύπωση
              </li>
            ) : null}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
