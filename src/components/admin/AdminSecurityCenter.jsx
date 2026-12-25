import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import QRCode from 'react-qr-code';
import toast from 'react-hot-toast';
import { useUiLang } from '../../hooks/useUiLang.js';
import {
  changeOwnPassword,
  confirmMfaEnroll,
  disableMfa,
  fetchSecurityActivity,
  fetchSecurityOverview,
  regenerateMfaBackupCodes,
  revokeAllSecuritySessions,
  revokeSecuritySession,
  startMfaEnroll,
} from '../../services/adminSecurityApi.js';
import '../../styles/admin-account-security.css';

const TABS = [
  { id: 'password', icon: 'lock', labelKey: 'security_change_password' },
  { id: 'mfa', icon: 'phonelink_lock', labelKey: 'security_mfa_title' },
  { id: 'sessions', icon: 'devices', labelKey: 'sessions_devices' },
  { id: 'activity', icon: 'history', labelKey: 'security_activity' },
];

function scorePassword(password) {
  const pwd = String(password || '');
  const checks = {
    length: pwd.length >= 8,
    letter: /[A-Za-zΑ-Ωα-ω]/.test(pwd),
    digit: /\d/.test(pwd),
    mixed: /[a-zα-ω]/.test(pwd) && /[A-ZΑ-Ω]/.test(pwd),
    symbol: /[^A-Za-zΑ-Ωα-ω0-9]/.test(pwd),
  };
  const score = Object.values(checks).filter(Boolean).length;
  const label = score <= 2 ? 'weak' : score <= 3 ? 'fair' : 'strong';
  return { score, label, checks };
}

function activityLabel(kind, isEn) {
  const key = String(kind || '');
  const el = {
    login: 'Σύνδεση',
    login_success: 'Επιτυχής σύνδεση',
    login_failed: 'Αποτυχημένη σύνδεση',
    logout: 'Αποσύνδεση',
    logout_all: 'Αποσύνδεση από όλες τις συσκευές',
    revoke_other_sessions: 'Ανάκληση άλλων συνεδριών',
    session_revoked: 'Ανάκληση συνεδρίας',
    password_change: 'Αλλαγή κωδικού',
    mfa_enroll_started: 'Έναρξη ρύθμισης 2FA',
    mfa_enabled: 'Ενεργοποίηση 2FA',
    mfa_disabled: 'Απενεργοποίηση 2FA',
    mfa_backup_regenerated: 'Νέοι κωδικοί ανάκτησης',
  };
  const en = {
    login: 'Sign-in',
    login_success: 'Successful sign-in',
    login_failed: 'Failed sign-in',
    logout: 'Sign-out',
    logout_all: 'Signed out of all devices',
    revoke_other_sessions: 'Other sessions revoked',
    session_revoked: 'Session revoked',
    password_change: 'Password changed',
    mfa_enroll_started: '2FA setup started',
    mfa_enabled: '2FA enabled',
    mfa_disabled: '2FA disabled',
    mfa_backup_regenerated: 'Recovery codes regenerated',
  };
  return (isEn ? en : el)[key] || key;
}

function formatWhen(value, locale) {
  if (!value) return '—';
  try {
    return new Date(value).toLocaleString(locale, {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return String(value);
  }
}

export default function AdminSecurityCenter({
  open,
  initialTab = 'password',
  onClose,
  onSignedOut,
}) {
  const { t, dateLocale, isEn } = useUiLang();
  const [tab, setTab] = useState(initialTab || 'password');
  const [loading, setLoading] = useState(true);
  const [overview, setOverview] = useState(null);
  const [activity, setActivity] = useState([]);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [revokeOthers, setRevokeOthers] = useState(true);
  const [busy, setBusy] = useState(false);
  const [enroll, setEnroll] = useState(null);
  const [mfaCode, setMfaCode] = useState('');
  const [disablePassword, setDisablePassword] = useState('');
  const [backupCodes, setBackupCodes] = useState(null);
  const [confirmAll, setConfirmAll] = useState(false);

  const strength = useMemo(() => scorePassword(newPassword), [newPassword]);

  const reload = async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    try {
      const [nextOverview, nextActivity] = await Promise.all([
        fetchSecurityOverview(),
        fetchSecurityActivity(),
      ]);
      setOverview(nextOverview);
      setActivity(Array.isArray(nextActivity?.events) ? nextActivity.events : []);
    } catch (err) {
      toast.error(err.message || t('account_save_failed'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!open) return undefined;
    let cancelled = false;
    Promise.all([fetchSecurityOverview(), fetchSecurityActivity()])
      .then(([nextOverview, nextActivity]) => {
        if (cancelled) return;
        setOverview(nextOverview);
        setActivity(Array.isArray(nextActivity?.events) ? nextActivity.events : []);
      })
      .catch((err) => {
        if (!cancelled) toast.error(err.message || t('account_save_failed'));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      cancelled = true;
      document.removeEventListener('keydown', onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open || typeof document === 'undefined') return null;

  const savePassword = async () => {
    if (!currentPassword) {
      toast.error(t('security_current_password'));
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error(t('account_password_mismatch'));
      return;
    }
    setBusy(true);
    try {
      await changeOwnPassword({
        currentPassword,
        newPassword,
        revokeOthers,
      });
      toast.success(t('account_saved_with_password'));
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      await reload();
    } catch (err) {
      toast.error(err.message || t('account_save_failed'));
    } finally {
      setBusy(false);
    }
  };

  const beginEnroll = async () => {
    setBusy(true);
    try {
      const data = await startMfaEnroll();
      setEnroll(data);
      setMfaCode('');
    } catch (err) {
      toast.error(err.message || t('account_save_failed'));
    } finally {
      setBusy(false);
    }
  };

  const finishEnroll = async () => {
    setBusy(true);
    try {
      const data = await confirmMfaEnroll(mfaCode);
      setBackupCodes(data.backup_codes || []);
      setEnroll(null);
      setMfaCode('');
      toast.success(t('security_status_2fa_on'));
      await reload();
    } catch (err) {
      toast.error(err.message || t('account_save_failed'));
    } finally {
      setBusy(false);
    }
  };

  const turnOffMfa = async () => {
    setBusy(true);
    try {
      await disableMfa({ password: disablePassword, code: mfaCode });
      setDisablePassword('');
      setMfaCode('');
      toast.success(t('security_status_2fa_off'));
      await reload();
    } catch (err) {
      toast.error(err.message || t('account_save_failed'));
    } finally {
      setBusy(false);
    }
  };

  const regenCodes = async () => {
    setBusy(true);
    try {
      const data = await regenerateMfaBackupCodes(mfaCode);
      setBackupCodes(data.backup_codes || []);
      setMfaCode('');
      await reload();
    } catch (err) {
      toast.error(err.message || t('account_save_failed'));
    } finally {
      setBusy(false);
    }
  };

  const revokeOne = async (sessionId) => {
    setBusy(true);
    try {
      await revokeSecuritySession(sessionId);
      await reload();
    } catch (err) {
      toast.error(err.message || t('account_save_failed'));
    } finally {
      setBusy(false);
    }
  };

  const revokeOthersNow = async () => {
    setBusy(true);
    try {
      await revokeAllSecuritySessions({ keepCurrent: true });
      await reload();
    } catch (err) {
      toast.error(err.message || t('account_save_failed'));
    } finally {
      setBusy(false);
    }
  };

  const revokeEverything = async () => {
    setBusy(true);
    try {
      await revokeAllSecuritySessions({ keepCurrent: false });
      toast.success(t('logout_all_done'));
      onSignedOut?.();
    } catch (err) {
      toast.error(err.message || t('account_save_failed'));
    } finally {
      setBusy(false);
    }
  };

  const sessions = Array.isArray(overview?.sessions) ? overview.sessions : [];
  const mfaOn = Boolean(overview?.mfa_enabled);

  return createPortal(
    <div className="admin-sec-overlay" role="presentation" onMouseDown={onClose}>
      <div
        className="admin-sec-modal"
        role="dialog"
        aria-modal="true"
        aria-label={t('security_center')}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <header className="admin-sec-head">
          <div>
            <p className="admin-sec-kicker">{t('security_center')}</p>
            <h2>{t('security_center')}</h2>
            <p className="admin-sec-sub">
              {mfaOn ? t('security_status_2fa_on') : t('security_status_2fa_off')}
              {overview?.session_count
                ? ` · ${t('security_sessions_n', { n: overview.session_count })}`
                : ''}
            </p>
          </div>
          <button type="button" className="admin-sec-close" onClick={onClose} aria-label={t('close')}>
            <span className="material-symbols-outlined">close</span>
          </button>
        </header>

        <nav className="admin-sec-tabs" aria-label={t('security_center')}>
          {TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`admin-sec-tab${tab === item.id ? ' is-active' : ''}`}
              onClick={() => setTab(item.id)}
            >
              <span className="material-symbols-outlined" aria-hidden>
                {item.icon}
              </span>
              {t(item.labelKey)}
            </button>
          ))}
        </nav>

        <div className="admin-sec-body">
          {loading ? <p className="admin-acct-panel-loading">{t('loading')}</p> : null}

          {tab === 'password' ? (
            <section className="admin-sec-section">
              <label className="admin-acct-field">
                <span className="admin-acct-field-label">{t('security_current_password')}</span>
                <input
                  className="admin-acct-input"
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  autoComplete="current-password"
                  disabled={busy}
                />
              </label>
              <label className="admin-acct-field">
                <span className="admin-acct-field-label">{t('account_new_password')}</span>
                <input
                  className="admin-acct-input"
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  autoComplete="new-password"
                  disabled={busy}
                />
              </label>
              {newPassword ? (
                <div className={`admin-sec-strength is-${strength.label}`}>
                  <span />
                  <span />
                  <span />
                  <em>{t(`security_strength_${strength.label}`)}</em>
                </div>
              ) : null}
              <label className="admin-acct-field">
                <span className="admin-acct-field-label">{t('account_confirm_password')}</span>
                <input
                  className="admin-acct-input"
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  autoComplete="new-password"
                  disabled={busy}
                />
              </label>
              <p className="admin-acct-field-hint">{t('security_password_policy')}</p>
              <label className="admin-sec-check">
                <input
                  type="checkbox"
                  checked={revokeOthers}
                  onChange={(e) => setRevokeOthers(e.target.checked)}
                />
                {t('security_revoke_others')}
              </label>
              <button
                type="button"
                className="admin-acct-btn is-primary"
                disabled={busy}
                onClick={savePassword}
              >
                {busy ? t('saving') : t('security_change_password')}
              </button>
            </section>
          ) : null}

          {tab === 'mfa' ? (
            <section className="admin-sec-section">
              <p className="admin-sec-lead">
                {mfaOn ? t('security_mfa_on_hint') : t('security_mfa_off_hint')}
              </p>
              {!mfaOn && !enroll ? (
                <button
                  type="button"
                  className="admin-acct-btn is-primary"
                  disabled={busy}
                  onClick={beginEnroll}
                >
                  {t('security_mfa_enable')}
                </button>
              ) : null}
              {enroll ? (
                <div className="admin-sec-enroll">
                  <div className="admin-sec-qr">
                    <QRCode value={enroll.provisioning_uri} size={148} />
                  </div>
                  <p className="admin-acct-field-hint">
                    {t('security_mfa_secret')}: <code>{enroll.secret}</code>
                  </p>
                  <label className="admin-acct-field">
                    <span className="admin-acct-field-label">{t('security_mfa_code')}</span>
                    <input
                      className="admin-acct-input"
                      value={mfaCode}
                      onChange={(e) => setMfaCode(e.target.value)}
                      inputMode="numeric"
                      autoComplete="one-time-code"
                    />
                  </label>
                  <button
                    type="button"
                    className="admin-acct-btn is-primary"
                    disabled={busy}
                    onClick={finishEnroll}
                  >
                    {t('security_mfa_confirm')}
                  </button>
                </div>
              ) : null}
              {backupCodes?.length ? (
                <div className="admin-sec-backup">
                  <p className="admin-acct-field-label">{t('security_backup_codes')}</p>
                  <p className="admin-acct-field-hint">{t('security_backup_hint')}</p>
                  <ul>
                    {backupCodes.map((code) => (
                      <li key={code}>
                        <code>{code}</code>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {mfaOn ? (
                <>
                  <p className="admin-acct-field-hint">
                    {t('security_backup_codes')}: {overview?.backup_codes_remaining ?? 0}
                  </p>
                  <label className="admin-acct-field">
                    <span className="admin-acct-field-label">{t('security_mfa_code')}</span>
                    <input
                      className="admin-acct-input"
                      value={mfaCode}
                      onChange={(e) => setMfaCode(e.target.value)}
                      autoComplete="one-time-code"
                    />
                  </label>
                  <button
                    type="button"
                    className="admin-acct-btn is-ghost"
                    disabled={busy}
                    onClick={regenCodes}
                  >
                    {t('security_backup_regen')}
                  </button>
                  <label className="admin-acct-field">
                    <span className="admin-acct-field-label">{t('security_current_password')}</span>
                    <input
                      className="admin-acct-input"
                      type="password"
                      value={disablePassword}
                      onChange={(e) => setDisablePassword(e.target.value)}
                    />
                  </label>
                  <button
                    type="button"
                    className="admin-acct-btn is-danger"
                    disabled={busy}
                    onClick={turnOffMfa}
                  >
                    {t('security_mfa_disable')}
                  </button>
                </>
              ) : null}
            </section>
          ) : null}

          {tab === 'sessions' ? (
            <section className="admin-sec-section">
              {sessions.length === 0 ? (
                <p className="admin-acct-field-hint">{t('security_sessions_empty')}</p>
              ) : (
                <ul className="admin-sec-list">
                  {sessions.map((row) => (
                    <li key={row.id}>
                      <div>
                        <strong>{row.device || '—'}</strong>
                        <span>
                          {row.ip || '—'} · {formatWhen(row.last_seen_at, dateLocale)}
                          {row.current ? ` · ${t('security_this_device')}` : ''}
                        </span>
                      </div>
                      {row.current ? null : (
                        <button
                          type="button"
                          className="admin-sec-link"
                          disabled={busy}
                          onClick={() => revokeOne(row.id)}
                        >
                          {t('security_revoke')}
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              <button
                type="button"
                className="admin-acct-btn is-ghost"
                disabled={busy}
                onClick={revokeOthersNow}
              >
                {t('security_revoke_others_now')}
              </button>
              {confirmAll ? (
                <div className="admin-acct-confirm">
                  <p>{t('logout_all_confirm')}</p>
                  <div className="admin-acct-confirm-actions">
                    <button
                      type="button"
                      className="admin-acct-btn is-ghost"
                      onClick={() => setConfirmAll(false)}
                    >
                      {t('cancel')}
                    </button>
                    <button
                      type="button"
                      className="admin-acct-btn is-danger"
                      disabled={busy}
                      onClick={revokeEverything}
                    >
                      {t('confirm')}
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  className="admin-acct-btn is-danger"
                  onClick={() => setConfirmAll(true)}
                >
                  {t('logout_all')}
                </button>
              )}
            </section>
          ) : null}

          {tab === 'activity' ? (
            <section className="admin-sec-section">
              {activity.length === 0 ? (
                <p className="admin-acct-field-hint">{t('security_activity_empty')}</p>
              ) : (
                <ul className="admin-sec-list">
                  {activity.map((row) => (
                    <li key={`${row.id}-${row.at}`}>
                      <div>
                        <strong>{activityLabel(row.kind, isEn)}</strong>
                        <span>
                          {formatWhen(row.at, dateLocale)} · {row.device || '—'} · {row.ip || '—'}
                          {row.success === false ? ` · ${isEn ? 'Failed' : 'Αποτυχία'}` : ''}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ) : null}
        </div>
      </div>
    </div>,
    document.body,
  );
}
