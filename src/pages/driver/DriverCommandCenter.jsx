import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import toast, { Toaster } from 'react-hot-toast';
import '../../styles/driver-app.css';
import {
  clearDriverSession,
  getDriverSession,
  resolveDriverAuthOnLaunch,
} from '../../lib/driver/driverSession.js';
import { applyDriverShiftInvite } from '../../lib/driver/applyDriverShiftInvite.js';
import { flushOfflineScanQueue } from '../../services/ticketingApi.js';
import { fetchDriverMe } from '../../services/driverPortalApi.js';
import MasterQrGate from '../../components/driver/MasterQrGate.jsx';
import { resolveSiteAssetUrl } from '../../services/siteAppearanceApi.js';
import DailyManifest from '../../components/driver/DailyManifest.jsx';
import Scanner from '../../components/driver/enterprise/Scanner.jsx';
import SOSButton from '../../components/driver/enterprise/SOSButton.jsx';
import TachographStrip from '../../components/driver/enterprise/TachographStrip.jsx';
import DaySummary from '../../components/driver/DaySummary.jsx';
import DriverShiftTelemetry from '../../components/driver/DriverShiftTelemetry.jsx';
import DriverOfficeChat from '../../components/driver/DriverOfficeChat.jsx';
import DriverPushPanel from '../../components/driver/DriverPushPanel.jsx';
import useTachograph from '../../hooks/useTachograph.js';
import { useDriverDeviceForm } from '../../hooks/useDriverDeviceForm.js';
import {
  clearDriverShiftLaunchState,
  useDriverShiftSession,
} from '../../lib/driver/useDriverShiftSession.js';
import {
  clearDriverNotifications,
  resetDriverEntryAlerts,
} from '../../lib/driver/clearDriverNotifications.js';
import { clearNativeRoleHome } from '../../lib/capacitor/nativeRoleHome.js';
import { isNativeApp, isNativeDriverApp } from '../../lib/capacitor/isNativeApp.js';

const TABS = [
  { id: 'home', icon: 'home', label: 'Αρχική', short: 'Αρχική' },
  { id: 'chat', icon: 'chat', label: 'Chat', short: 'Chat' },
  { id: 'gps', icon: 'share_location', label: 'Θέση', short: 'Θέση' },
  { id: 'scan', icon: 'qr_code_scanner', label: 'Scan', short: 'Scan', primary: true },
  { id: 'sos', icon: 'emergency', label: 'SOS', short: 'SOS', danger: true },
  { id: 'summary', icon: 'event_seat', label: 'Κρατήσεις', short: 'Κρατ.' },
];

function driverInitials(name) {
  return (name || 'Ο')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase();
}

function DriverHeader({
  session,
  telemetryOnline,
  onLogout,
  kicker,
  title,
  chatUnread = 0,
  onOpenChat,
  onStartShift,
  allowStartShift = true,
}) {
  const name = String(session?.driverName || '').trim() || 'Οδηγός';
  const plate = String(session?.vehiclePlate || session?.vehicleCode || '').trim();
  const photoUrl = session?.photoUrl ? resolveSiteAssetUrl(session.photoUrl) : '';
  const unread = Math.max(0, Number(chatUnread) || 0);
  // Name as title (readable); plate / status as short kicker — avoids ΔΑ… / Ε… truncation.
  const displayKicker =
    kicker || plate || (session?.tripId ? `Βάρδια #${session.tripId}` : 'Βάρδια');
  const displayTitle = title || name;
  const logoutLabel = kicker === 'Pre-trip' ? 'Έξοδος' : 'Αποσύνδεση';

  return (
    <header className="driver-header driver-shell">
      <div className="driver-header-row">
        <div className="driver-brand min-w-0">
          <div
            className="driver-header-avatars"
            aria-label={`${name}${plate ? ` · ${plate}` : ''}`}
          >
            {photoUrl ? (
              <img src={photoUrl} alt="" className="driver-avatar" />
            ) : (
              <div className="driver-avatar driver-avatar--initials" aria-hidden>
                {driverInitials(name)}
              </div>
            )}
          </div>
          <div className="driver-header-copy min-w-0" title={`${displayTitle} · ${displayKicker}`}>
            <p className="driver-header-kicker truncate">{displayKicker}</p>
            <p className="driver-header-title truncate">{displayTitle}</p>
          </div>
        </div>
        <div className="driver-header-actions">
          <button
            type="button"
            onClick={onOpenChat}
            className={`driver-notif-btn${unread > 0 ? ' has-unread' : ''}`}
            aria-label={
              unread > 0
                ? `Μηνύματα γραφείου, ${unread} μη αναγνωσμένα`
                : 'Μηνύματα γραφείου'
            }
            title="Μηνύματα γραφείου"
          >
            <span className="material-symbols-outlined" aria-hidden>
              notifications
            </span>
            {unread > 0 ? (
              <span className="driver-notif-badge">{unread > 99 ? '99+' : unread}</span>
            ) : null}
          </button>
          {telemetryOnline ? (
            <span
              className="driver-live-badge is-live"
              title="Ζωντανή μετάδοση GPS"
              aria-live="polite"
            >
              <span className="driver-live-label">LIVE</span>
            </span>
          ) : allowStartShift ? (
            <button
              type="button"
              className="driver-live-badge is-offline driver-live-badge--action"
              title="Πατήστε για έναρξη βάρδιας"
              aria-label="Έναρξη βάρδιας — ενεργοποίηση GPS"
              onClick={() => onStartShift?.()}
            >
              <span className="driver-live-label">Offline</span>
            </button>
          ) : (
            <span
              className="driver-live-badge is-offline"
              title="Βάρδια offline — το SOS δεν ξεκινά βάρδια"
              aria-label="Βάρδια offline"
            >
              <span className="driver-live-label">Offline</span>
            </span>
          )}
          <button
            type="button"
            onClick={onLogout}
            className="driver-account-btn shrink-0"
            aria-label={logoutLabel}
            title={logoutLabel}
          >
            <span className="material-symbols-outlined" aria-hidden>
              person
            </span>
          </button>
        </div>
      </div>
    </header>
  );
}

const toastOptions = {
  duration: 3500,
  style: {
    background: '#ffffff',
    color: '#0f172a',
    fontSize: '0.9375rem',
    fontWeight: 600,
    border: '1px solid rgba(15,23,42,0.08)',
    borderRadius: '12px',
    boxShadow: '0 8px 24px rgba(15,23,42,0.12)',
  },
  success: {
    iconTheme: { primary: '#1d4ed8', secondary: '#ffffff' },
  },
};

export default function DriverCommandCenter() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  // Always show login when reopening the app (no sticky localStorage session).
  const [authenticated, setAuthenticated] = useState(() => resolveDriverAuthOnLaunch());
  const [profileTick, setProfileTick] = useState(0);
  const tab = params.get('tab') || 'home';
  const session = useMemo(() => getDriverSession(), [authenticated, profileTick]);
  const device = useDriverDeviceForm();
  const deviceClass = [
    device.isTablet ? 'is-tablet' : 'is-phone',
    device.isLandscape ? 'is-landscape' : 'is-portrait',
  ].join(' ');

  useEffect(() => {
    // Login / logout never inherits a previous shift — GPS starts only via button.
    clearDriverShiftLaunchState();
  }, [authenticated]);

  const [onBreak, setOnBreak] = useState(false);
  const [chatUnread, setChatUnread] = useState(0);
  const shift = useDriverShiftSession({
    driverName: session?.driverName || 'Οδηγός',
    enabled: authenticated,
  });
  const telemetryOnline = shift.online;

  // Unified native app: unauthenticated /driver → central /login (not driver-only gate).
  useEffect(() => {
    if (authenticated) return;
    if (!isNativeApp() || isNativeDriverApp()) return;
    navigate('/login', { replace: true });
  }, [authenticated, navigate]);
  // Duty clock starts only on GPS «Έναρξη βάρδιας», not on login.
  const tachograph = useTachograph({
    active: telemetryOnline,
    onBreak,
  });

  useEffect(() => {
    document.documentElement.classList.add('driver-route');
    let viewport = document.querySelector('meta[name="viewport"]');
    const prevContent = viewport?.getAttribute('content') || '';
    if (viewport) {
      viewport.setAttribute(
        'content',
        'width=device-width, initial-scale=1, viewport-fit=cover, maximum-scale=1',
      );
    }
    return () => {
      document.documentElement.classList.remove('driver-route');
      if (viewport && prevContent) {
        viewport.setAttribute('content', prevContent);
      }
    };
  }, []);

  useEffect(() => {
    if ('serviceWorker' in navigator) {
      let refreshing = false;
      const onControllerChange = () => {
        if (refreshing) return;
        refreshing = true;
        window.location.reload();
      };
      navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);

      import('../../services/driverPushNotificationApi.js')
        .then(({ registerDriverServiceWorker }) => registerDriverServiceWorker())
        .then((reg) => {
          reg.update().catch(() => {});
          const askWaitingToActivate = () => {
            if (reg.waiting) {
              reg.waiting.postMessage({ type: 'SKIP_WAITING' });
            }
          };
          askWaitingToActivate();
          reg.addEventListener('updatefound', () => {
            const installing = reg.installing;
            if (!installing) return;
            installing.addEventListener('statechange', () => {
              if (installing.state === 'installed') askWaitingToActivate();
            });
          });
        })
        .catch(() => {});

      return () => {
        navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
      };
    }
    return undefined;
  }, []);

  useEffect(() => {
    const manifest = document.querySelector('link[rel="manifest"][href*="driver-telemetry"]');
    if (!manifest) {
      const link = document.createElement('link');
      link.rel = 'manifest';
      link.href = '/driver-telemetry-manifest.webmanifest';
      document.head.appendChild(link);
    }
    let theme = document.querySelector('meta[name="theme-color"]');
    if (!theme) {
      theme = document.createElement('meta');
      theme.name = 'theme-color';
      document.head.appendChild(theme);
    }
    theme.content = '#ffffff';
    if (!document.querySelector('link[rel="apple-touch-icon"]')) {
      const apple = document.createElement('link');
      apple.rel = 'apple-touch-icon';
      apple.href = '/icons/driver-pwa-192.png';
      document.head.appendChild(apple);
    }
    const iosMeta = [
      ['apple-mobile-web-app-capable', 'yes'],
      ['apple-mobile-web-app-status-bar-style', 'default'],
      ['apple-mobile-web-app-title', 'GPS Οδηγού'],
      ['format-detection', 'telephone=no'],
    ];
    iosMeta.forEach(([name, content]) => {
      if (!document.querySelector(`meta[name="${name}"]`)) {
        const meta = document.createElement('meta');
        meta.name = name;
        meta.content = content;
        document.head.appendChild(meta);
      }
    });
    document.documentElement.lang = 'el';
    flushOfflineScanQueue().catch(() => {});
  }, []);

  useEffect(() => {
    if (!authenticated) return undefined;
    let cancelled = false;
    fetchDriverMe().then(() => {
      if (!cancelled) setProfileTick((n) => n + 1);
    });
    return () => {
      cancelled = true;
    };
  }, [authenticated]);

  // Only clear *stale* tray noise on open — never wipe a fresh «Άνοιξε βάρδια» push
  // the moment the driver brings the app to the foreground.
  useEffect(() => {
    clearDriverNotifications({ onlyStale: true }).catch(() => {});

    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        clearDriverNotifications({ onlyStale: true }).catch(() => {});
      }
    };

    let inviteBusy = false;
    const onSwMessage = (event) => {
      const data = event?.data;
      if (!data || typeof data !== 'object') return;

      if (data.type === 'DRIVER_NOTIFICATION_OPENED') {
        clearDriverNotifications({ onlyStale: false }).catch(() => {});
      }

      if (data.type !== 'DRIVER_SHIFT_INVITE') return;
      if (inviteBusy) return;
      inviteBusy = true;
      clearDriverNotifications({ onlyStale: false }).catch(() => {});
      applyDriverShiftInvite(data)
        .then((session) => {
          resetDriverEntryAlerts().catch(() => {});
          clearDriverShiftLaunchState();
          setAuthenticated(true);
          setProfileTick((n) => n + 1);
          setParams({ tab: 'home' });
          if (session?.tripId) {
            window.dispatchEvent(
              new CustomEvent('driver-manifest-updated', {
                detail: { tripId: session.tripId },
              }),
            );
          }
          const label =
            session?.tripTitle ||
            (session?.tripId ? `Εκδρομή #${session.tripId}` : 'Εκδρομή');
          toast.success(`${label} φορτώθηκε — πατήστε Έναρξη βάρδιας`, {
            id: 'driver-shift-invite',
            duration: 4200,
          });
        })
        .catch((err) => {
          toast.error(err?.message || 'Αποτυχία φόρτωσης εκδρομής από Push', {
            id: 'driver-shift-invite-err',
            duration: 5000,
          });
        })
        .finally(() => {
          inviteBusy = false;
        });
    };

    document.addEventListener('visibilitychange', onVisible);
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', onSwMessage);
    }
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('message', onSwMessage);
      }
    };
  }, [setParams]);

  useEffect(() => {
    if (tachograph.limitReached && authenticated && safetyOk) {
      toast('Required Rest Stop in 15 minutes', { icon: '⏱️', duration: 8000 });
    }
  }, [tachograph.limitReached, authenticated, safetyOk]);

  const setTab = (id) => {
    setParams({ tab: id });
  };

  useEffect(() => {
    if (tab === 'logs') setParams({ tab: 'home' }, { replace: true });
  }, [tab, setParams]);

  const logout = async () => {
    resetDriverEntryAlerts().catch(() => {});
    // Await shift/end (+ office push) while the access token is still present.
    try {
      await shift.goOffline({ silent: true });
    } catch {
      /* still clear local session */
    }
    clearDriverSession();
    clearNativeRoleHome();
    setAuthenticated(false);
    // Unified app → central login for customer / driver / rent (not driver-only gate).
    navigate('/login', { replace: true });
  };

  // Web / PWA / legacy driver APK: login in-place on /driver.
  // Unified Capacitor app redirects to /login (see effect above).
  let body = null;
  if (!authenticated) {
    if (isNativeApp() && !isNativeDriverApp()) {
      body = null;
    } else {
      body = (
        <MasterQrGate
          onAuthenticated={() => {
            resetDriverEntryAlerts().catch(() => {});
            // Login never starts a shift — clear any stale flag before shell mounts.
            clearDriverShiftLaunchState();
            setAuthenticated(true);
            setProfileTick((n) => n + 1);
            window.setTimeout(() => {
              toast.success('Συνδεθήκατε — πατήστε Έναρξη βάρδιας', {
                id: 'driver-shift-login',
                duration: 3200,
              });
            }, 80);
          }}
        />
      );
    }
  } else {
    const startShiftNow = () => {
      setTab('gps');
      if (!shift.online) {
        void shift.goOnline({ resume: false });
      }
    };

    body = (
      <div
        className={`driver-app ${deviceClass}`}
        data-device-form={device.form}
        data-orientation={device.orientation}
      >
        <div className="driver-app-body">
          <DriverHeader
            session={session}
            telemetryOnline={telemetryOnline}
            onLogout={logout}
            chatUnread={chatUnread}
            onOpenChat={() => setTab('chat')}
            onStartShift={startShiftNow}
            allowStartShift={tab !== 'sos'}
          />

          {tab !== 'home' && tab !== 'chat' && tab !== 'summary' ? (
            <div className="driver-shell">
              <TachographStrip
                drivingLabel={tachograph.drivingLabel}
                limitReached={tachograph.limitReached}
                progressPct={tachograph.progressPct}
                isCounting={tachograph.isCounting}
                onBreak={onBreak}
              />

              <div className="driver-break-bar">
                <button
                  type="button"
                  onClick={() => {
                    if (onBreak) {
                      setOnBreak(false);
                      tachograph.resetBreak();
                    } else {
                      setOnBreak(true);
                    }
                  }}
                  className={`driver-touch w-full rounded-xl font-bold border transition-colors ${
                    onBreak
                      ? 'border-[var(--driver-success)] text-[var(--driver-success)] bg-green-50'
                      : 'border-[var(--driver-accent)]/40 text-[var(--driver-accent)] bg-[var(--driver-accent-soft)]'
                  }`}
                >
                  {onBreak ? 'Τέλος διαλείμματος' : 'Έναρξη διαλείμματος'}
                </button>
              </div>
            </div>
          ) : null}

          <main className={`driver-shell driver-main ${tab === 'chat' ? 'driver-main--chat' : ''}`}>
            {tab === 'home' && (
              <div className="driver-home">
                <div className="driver-home-hero">
                  <p className="driver-home-hello">
                    Γεια σου,{' '}
                    <span className="driver-home-hello-name">
                      {(session?.driverName || 'οδηγέ').split(/\s+/)[0]}
                    </span>
                  </p>
                  <p className="driver-home-hello-sub">
                    {telemetryOnline
                      ? 'Η βάρδια τρέχει · GPS στο γραφείο'
                      : 'Ξεκίνα βάρδια όταν είσαι έτοιμος'}
                  </p>
                </div>

                {!telemetryOnline ? (
                  <>
                  <p className="driver-home-hello-sub" style={{ marginBottom: 12 }}>
                    Η έναρξη βάρδιας χρησιμοποιεί την τοποθεσία της συσκευής όσο η βάρδια είναι ανοιχτή
                    και τη στέλνει στο γραφείο για τον χάρτη.{' '}
                    <a href="/privacy" className="underline">Πολιτική απορρήτου</a>
                  </p>
                  <button
                    type="button"
                    onClick={startShiftNow}
                    className="driver-home-start"
                    aria-label="Έναρξη βάρδιας — ενεργοποίηση GPS"
                  >
                    <span className="driver-home-start-icon" aria-hidden>
                      <span className="material-symbols-outlined">play_circle</span>
                    </span>
                    <span className="driver-home-start-copy">
                      <span className="driver-home-start-title">Έναρξη βάρδιας</span>
                      <span className="driver-home-start-sub">
                        Ένα πάτημα · GPS στο γραφείο αμέσως
                      </span>
                    </span>
                    <span className="material-symbols-outlined driver-home-start-chevron" aria-hidden>
                      chevron_right
                    </span>
                  </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => setTab('gps')}
                    className="driver-home-live"
                    aria-label="Βάρδια ενεργή — άνοιγμα θέσης GPS"
                  >
                    <span className="driver-home-live-dot" aria-hidden />
                    <span className="min-w-0 flex-1 text-left">
                      <span className="block font-extrabold text-base text-emerald-900">
                        Βάρδια ενεργή
                      </span>
                      <span className="block text-xs text-emerald-800/80 mt-0.5">
                        GPS στον χάρτη · πάτα για λεπτομέρειες
                      </span>
                    </span>
                    <span className="material-symbols-outlined text-emerald-700">share_location</span>
                  </button>
                )}

                <div className="driver-quick-grid" role="navigation" aria-label="Γρήγορες ενέργειες">
                  <button
                    type="button"
                    className="driver-quick-tile driver-quick-tile--scan"
                    onClick={() => setTab('scan')}
                  >
                    <span className="driver-quick-icon" aria-hidden>
                      <span className="material-symbols-outlined">qr_code_scanner</span>
                    </span>
                    <span className="driver-quick-label">Σάρωση</span>
                    <span className="driver-quick-hint">Εισιτήρια</span>
                  </button>
                  <button
                    type="button"
                    className="driver-quick-tile driver-quick-tile--chat"
                    onClick={() => setTab('chat')}
                    aria-label={
                      chatUnread > 0
                        ? `Chat γραφείου, ${chatUnread} νέα`
                        : 'Chat γραφείου'
                    }
                  >
                    <span className="driver-quick-icon relative" aria-hidden>
                      <span className="material-symbols-outlined">forum</span>
                      {chatUnread > 0 ? (
                        <span className="driver-inline-badge">
                          {chatUnread > 99 ? '99+' : chatUnread}
                        </span>
                      ) : null}
                    </span>
                    <span className="driver-quick-label">Chat</span>
                    <span className="driver-quick-hint">
                      {chatUnread > 0 ? `${chatUnread} νέα` : 'Γραφείο'}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="driver-quick-tile"
                    onClick={() => setTab('gps')}
                  >
                    <span className="driver-quick-icon" aria-hidden>
                      <span className="material-symbols-outlined">share_location</span>
                    </span>
                    <span className="driver-quick-label">Θέση</span>
                    <span className="driver-quick-hint">GPS</span>
                  </button>
                  <button
                    type="button"
                    className="driver-quick-tile"
                    onClick={() => setTab('summary')}
                  >
                    <span className="driver-quick-icon" aria-hidden>
                      <span className="material-symbols-outlined">event_seat</span>
                    </span>
                    <span className="driver-quick-label">Κρατήσεις</span>
                    <span className="driver-quick-hint">Ημέρα</span>
                  </button>
                </div>

                {/* Must be mounted — without this the phone never registers for Web Push. */}
                <DriverPushPanel />
                <DailyManifest />
              </div>
            )}
            {/* Keep GPS panel mounted so tab switches never remount shift UI. */}
            <div hidden={tab !== 'gps'} aria-hidden={tab !== 'gps'}>
              <DriverShiftTelemetry shift={shift} />
            </div>
            <div hidden={tab !== 'chat'} aria-hidden={tab !== 'chat'}>
              <DriverOfficeChat isActive={tab === 'chat'} onUnreadChange={setChatUnread} />
            </div>
            {tab === 'scan' && <Scanner />}
            {tab === 'sos' && <SOSButton />}
            {tab === 'summary' && <DaySummary />}
          </main>
        </div>

        <nav className="driver-nav" aria-label="Μενού οδηγού">
          <div className="driver-nav-inner">
            {TABS.map((t) => {
              const isActive = tab === t.id;
              const showChatBadge = t.id === 'chat' && chatUnread > 0;
              const classes = [
                isActive ? 'active' : '',
                t.primary ? 'driver-nav-item--primary' : '',
                t.danger ? 'driver-nav-item--sos' : '',
              ]
                .filter(Boolean)
                .join(' ');
              return (
                <button
                  key={t.id}
                  type="button"
                  className={classes}
                  onClick={() => {
                    // Tab enter (Αρχική / Θέση / Scan / Chat / SOS / Ημέρα) never starts shift.
                    setTab(t.id);
                  }}
                  aria-label={
                    showChatBadge ? `${t.label}, ${chatUnread} νέα` : t.label
                  }
                  aria-current={isActive ? 'page' : undefined}
                >
                  <span className="driver-nav-icon-wrap">
                    <span className="material-symbols-outlined" aria-hidden>
                      {t.icon}
                    </span>
                    {showChatBadge ? (
                      <span className="driver-nav-badge">
                        {chatUnread > 99 ? '99+' : chatUnread}
                      </span>
                    ) : null}
                  </span>
                  <span className="driver-nav-label">
                    {device.isTablet ? t.label : t.short}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>
      </div>
    );
  }

  return (
    <>
      {body}
      <Toaster
        position="bottom-center"
        containerClassName="driver-toast"
        toastOptions={toastOptions}
      />
    </>
  );
}
