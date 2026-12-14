import { useMemo } from 'react';
import {
  formatRouteClock,
  formatRouteDaySpan,
  groupSessionsByRouteDay,
} from '../../lib/admin/fleetVehicleHistory.js';

function formatKm(km) {
  if (!Number.isFinite(km)) return '—';
  return `${km < 10 ? km.toFixed(1) : Math.round(km)} km`;
}

function formatDuration(min) {
  if (!Number.isFinite(min)) return '—';
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  if (h <= 0) return `${m}λ`;
  return `${h}ώ ${String(m).padStart(2, '0')}λ`;
}

function legMeta(session) {
  const bits = [formatDuration(session.durationMin)];
  if (session.tripId) bits.push(`#${session.tripId}`);
  if (Number.isFinite(session.avgSpeed) && session.avgSpeed > 0) {
    bits.push(`μέση ${Math.round(session.avgSpeed)} km/h`);
  }
  return bits.filter(Boolean).join(' · ');
}

/**
 * Saved GPS legs as a route-day sheet: one heading per calendar day,
 * each leg as departure → arrival.
 */
export default function RouteDayBoard({
  sessions = [],
  allPoints = [],
  allRouteKm = 0,
  plate = '',
  selectedSessionId = 'all',
  onSelect,
}) {
  const days = useMemo(() => groupSessionsByRouteDay(sessions), [sessions]);
  const multiDay = days.length > 1;
  const span = formatRouteDaySpan(days);
  const from = formatRouteClock(allPoints[0]?.recorded_at);
  const to = formatRouteClock(allPoints[allPoints.length - 1]?.recorded_at);
  const allSelected = selectedSessionId === 'all';

  return (
    <aside className="order-2 xl:order-2 rounded-2xl border border-black/[0.06] bg-white shadow-sm overflow-hidden flex flex-col max-h-[min(42vh,380px)] xl:max-h-[min(78vh,720px)]">
      <div className="px-4 py-3 border-b border-black/[0.06] bg-slate-50/80">
        <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">
          {multiDay ? 'Ημέρες δρομολογίου' : 'Ημέρα δρομολογίου'}
        </p>
        <p className="text-sm font-bold text-slate-900 mt-0.5">{span || 'Δρομολόγιο'}</p>
        <p className="text-xs text-slate-500 mt-0.5">
          {plate ? `${plate} · ` : ''}
          {sessions.length} {sessions.length === 1 ? 'τμήμα' : 'τμήματα'} · πάτα για τον χάρτη
        </p>
      </div>

      <div className="flex-1 overflow-y-auto p-2 space-y-3">
        <button
          type="button"
          onClick={() => onSelect?.('all')}
          className={`w-full text-left rounded-2xl px-3 py-3 border transition ${
            allSelected
              ? 'bg-slate-900 text-white border-slate-900'
              : 'bg-white text-slate-800 border-black/[0.06] hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-bold">{multiDay ? 'Όλες οι ημέρες' : 'Όλη η ημέρα'}</span>
            <span className="text-[11px] font-semibold tabular-nums opacity-80">{formatKm(allRouteKm)}</span>
          </div>
          <p className={`text-xs mt-1 tabular-nums ${allSelected ? 'text-white/70' : 'text-slate-500'}`}>
            {from} → {to}
          </p>
        </button>

        {days.map((day) => (
          <section key={day.dayKey}>
            {multiDay ? (
              <div className="px-1 pb-1.5 flex items-baseline justify-between gap-2">
                <h3 className="text-[12px] font-bold text-slate-800">{day.title}</h3>
                <span className="text-[10px] font-semibold text-slate-400">
                  {day.sessions.length} {day.sessions.length === 1 ? 'τμήμα' : 'τμήματα'}
                </span>
              </div>
            ) : null}
            <ol className="space-y-1.5">
              {day.sessions.map((session) => {
                const selected = selectedSessionId === session.id;
                return (
                  <li key={session.id}>
                    <button
                      type="button"
                      onClick={() => onSelect?.(session.id)}
                      className={`w-full text-left rounded-2xl px-3 py-2.5 border transition ${
                        selected
                          ? 'bg-[#0040df] text-white border-[#0040df]'
                          : 'bg-white text-slate-800 border-black/[0.06] hover:border-sky-300'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[12px] font-bold">Τμήμα {session.index}</span>
                        {session.active ? (
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                              selected ? 'bg-white/20 text-white' : 'bg-emerald-50 text-emerald-700'
                            }`}
                          >
                            Ενεργό
                          </span>
                        ) : (
                          <span
                            className={`text-[11px] font-semibold tabular-nums ${
                              selected ? 'text-white/80' : 'text-slate-500'
                            }`}
                          >
                            {formatKm(session.km)}
                          </span>
                        )}
                      </div>
                      <div className="mt-1.5 grid grid-cols-[1fr_auto_1fr] items-end gap-2">
                        <div>
                          <p className={`text-[10px] ${selected ? 'text-white/60' : 'text-slate-400'}`}>
                            Αναχώρηση
                          </p>
                          <p className="text-sm font-bold tabular-nums leading-tight">
                            {formatRouteClock(session.enteredAt)}
                          </p>
                        </div>
                        <span className={`pb-0.5 text-xs ${selected ? 'text-white/50' : 'text-slate-300'}`}>→</span>
                        <div className="text-right">
                          <p className={`text-[10px] ${selected ? 'text-white/60' : 'text-slate-400'}`}>
                            {session.active ? 'Τώρα' : 'Άφιξη'}
                          </p>
                          <p className="text-sm font-bold tabular-nums leading-tight">
                            {session.active ? 'στον χάρτη' : formatRouteClock(session.exitedAt)}
                          </p>
                        </div>
                      </div>
                      <p className={`mt-1.5 text-[11px] ${selected ? 'text-white/70' : 'text-slate-500'}`}>
                        {legMeta(session)}
                      </p>
                    </button>
                  </li>
                );
              })}
            </ol>
          </section>
        ))}
      </div>
    </aside>
  );
}
