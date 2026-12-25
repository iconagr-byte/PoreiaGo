/**
 * Compact chat preview for admin dashboard — Clean SaaS panel.
 */
import { useEffect, useState } from 'react';
import { fetchDriverChatThreads, fetchDriverChatUnread } from '../../services/platformApi.js';
import { LIVE_REFRESH_MS } from '../../lib/liveRefresh.js';

function formatWhen(iso) {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleString('el-GR', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

function driverInitials(name) {
  const parts = String(name || 'Οδηγός')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!parts.length) return 'ΟΔ';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ''}${parts[1][0] || ''}`.toUpperCase();
}

export default function DriverChatDashboardWidget({ onOpenInbox, onOpenLiveMap }) {
  const [threads, setThreads] = useState([]);
  const [unread, setUnread] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const [t, u] = await Promise.all([
          fetchDriverChatThreads().catch(() => ({ threads: [] })),
          fetchDriverChatUnread().catch(() => ({ unread: 0 })),
        ]);
        if (cancelled) return;
        setThreads((t.threads || []).slice(0, 5));
        setUnread(Number(u.unread || 0));
      } catch {
        /* ignore */
      }
    };
    load();
    const id = window.setInterval(load, LIVE_REFRESH_MS);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, []);

  return (
    <section className="dash-apple-panel dash-apple-panel--compact">
      <div className="dash-apple-panel__head">
        <div>
          <h3 className="dash-apple-panel__title">
            Chat οδηγών
            {unread > 0 ? (
              <span className="ml-2 align-middle text-[11px] font-semibold text-[#b45309] tabular-nums">
                {unread} νέα
              </span>
            ) : null}
          </h3>
          <p className="dash-apple-panel__meta">Συνομιλία με την εφαρμογή κινητού</p>
        </div>
        <div className="dash-apple-pills">
          {typeof onOpenLiveMap === 'function' ? (
            <button type="button" onClick={onOpenLiveMap} className="dash-apple-pill">
              <span className="material-symbols-outlined">map</span>
              Χάρτης
            </button>
          ) : null}
          <button type="button" onClick={onOpenInbox} className="dash-apple-pill">
            Άνοιγμα
            <span className="material-symbols-outlined">chevron_right</span>
          </button>
        </div>
      </div>
      <ul className="dash-apple-chat-list">
        {threads.length === 0 ? (
          <li className="dash-apple-empty dash-apple-empty--compact">
            <span className="material-symbols-outlined">chat_bubble</span>
            <div>
              <p className="dash-apple-empty__title">Χωρίς μηνύματα ακόμα</p>
              <p className="dash-apple-empty__meta">Άνοιξε το chat για να γράψεις σε οδηγό.</p>
            </div>
            <button type="button" onClick={onOpenInbox} className="dash-apple-btn dash-apple-btn--ghost">
              Άνοιγμα chat
            </button>
          </li>
        ) : (
          threads.map((t) => (
            <li key={t.driver_id}>
              <button type="button" onClick={onOpenInbox} className="dash-apple-chat-row">
                <span className="dash-apple-avatar" aria-hidden>
                  {driverInitials(t.driver_name)}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="dash-apple-chat-name">
                    <span className="truncate">{t.driver_name || 'Οδηγός'}</span>
                    {t.vehicle_plate ? (
                      <span className="dash-apple-plate">{t.vehicle_plate}</span>
                    ) : null}
                  </div>
                  <div className="dash-apple-chat-preview">{t.last_message}</div>
                  <div className="dash-apple-chat-time">{formatWhen(t.last_at)}</div>
                </div>
                {t.unread_office > 0 ? (
                  <span className="dash-apple-unread">{t.unread_office}</span>
                ) : null}
              </button>
            </li>
          ))
        )}
      </ul>
    </section>
  );
}
