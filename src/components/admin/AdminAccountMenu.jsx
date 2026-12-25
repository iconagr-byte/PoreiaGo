import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  canAccessPlatformOperatorUi,
  decodeJwtPayload,
  getSaasRoles,
  isImpersonating,
} from '../../lib/saasJwt.js';
import {
  clearSaasSession,
  exitImpersonationSession,
  getSaasToken,
  getSaasUserEmail,
  hasImpersonationBackup,
} from '../../services/saasApi.js';
import {
  fetchSecurityOverview,
  logoutCurrentSession,
  revokeAllSecuritySessions,
} from '../../services/adminSecurityApi.js';
import toast from 'react-hot-toast';
import { useUiLang } from '../../hooks/useUiLang.js';
import AdminAccountInlinePanel from './AdminAccountSecurityModal.jsx';
import AdminSecurityCenter from './AdminSecurityCenter.jsx';
import '../../styles/admin-header-icons.css';
import '../../styles/admin-account-security.css';

function initialsFromEmail(email) {
  const local = String(email || '')
    .split('@')[0]
    .replace(/[^a-zA-Z0-9α-ωΑ-Ω]/g, ' ')
    .trim();
  if (!local) return 'AD';
  const parts = local.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return local.slice(0, 2).toUpperCase();
}

function displayNameFromEmail(email, fallbackAdmin) {
  const local = String(email || '').split('@')[0] || '';
  if (!local) return fallbackAdmin;
  return local
    .replace(/[._-]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim();
}

function roleLabel(t) {
  if (isImpersonating()) return t('role_impersonation');
  if (canAccessPlatformOperatorUi()) return t('role_super');
  const roles = getSaasRoles();
  if (roles.includes('tenant_admin')) return t('role_office_admin');
  if (roles.includes('agent')) return t('role_agent');
  return t('role_admin');
}

function officeLabel() {
  const payload = decodeJwtPayload(getSaasToken());
  return String(payload?.tenant_slug || '').trim();
}

/**
 * Header account menu — modern popover with live security status and shortcuts.
 */
export default function AdminAccountMenu() {
  const { t } = useUiLang();
  const navigate = useNavigate();
  const rootRef = useRef(null);
  const firstItemRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [panel, setPanel] = useState(null);
  const [securityOpen, setSecurityOpen] = useState(false);
  const [securityTab, setSecurityTab] = useState('password');
  const [confirmAll, setConfirmAll] = useState(false);
  const [busyAll, setBusyAll] = useState(false);
  const [displayName, setDisplayName] = useState('');
  const [overview, setOverview] = useState(null);
  const email = getSaasUserEmail();
  const fallbackName = displayNameFromEmail(email, t('role_admin'));
  const name = displayName.trim() || overview?.name || fallbackName;
  const initials = initialsFromEmail(email);
  const role = roleLabel(t);
  const office = officeLabel();
  const impersonating = isImpersonating() && hasImpersonationBackup();
  const sessionCount = Number(overview?.session_count || 0);
  const mfaOn = Boolean(overview?.mfa_enabled);

  const closeMenu = () => {
    setOpen(false);
    setPanel(null);
    setConfirmAll(false);
  };

  const openSecurity = (tab = 'password') => {
    closeMenu();
    setSecurityTab(tab);
    setSecurityOpen(true);
  };

  useEffect(() => {
    if (!open) return undefined;
    let cancelled = false;
    fetchSecurityOverview()
      .then((data) => {
        if (!cancelled) setOverview(data);
      })
      .catch(() => {
        if (!cancelled) setOverview(null);
      });
    return () => {
      cancelled = true;
    };
  }, [open, securityOpen]);

  useEffect(() => {
    if (!open) return undefined;
    const onDoc = (e) => {
      if (!rootRef.current?.contains(e.target)) closeMenu();
    };
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      if (confirmAll) {
        setConfirmAll(false);
        return;
      }
      if (panel) {
        setPanel(null);
        return;
      }
      closeMenu();
    };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    const focusTimer = window.setTimeout(() => {
      if (!panel) firstItemRef.current?.focus?.();
    }, 30);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
      window.clearTimeout(focusTimer);
    };
  }, [open, panel, confirmAll]);

  const finishLocalLogout = () => {
    localStorage.removeItem('userRole');
    clearSaasSession();
    navigate('/admin/login');
  };

  const logout = async () => {
    closeMenu();
    await logoutCurrentSession();
    finishLocalLogout();
  };

  const logoutAll = async () => {
    setBusyAll(true);
    try {
      await revokeAllSecuritySessions({ keepCurrent: false });
      toast.success(t('logout_all_done'));
      finishLocalLogout();
    } catch (err) {
      toast.error(err.message || t('account_save_failed'));
    } finally {
      setBusyAll(false);
      setConfirmAll(false);
    }
  };

  const exitImpersonation = () => {
    closeMenu();
    if (exitImpersonationSession()) {
      toast.success(t('back_super'));
      window.location.assign('/admin?tab=settings&sub=tenants');
    }
  };

  const copyEmail = async () => {
    const value = String(email || '').trim();
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      toast.success(t('email_copied'));
    } catch {
      toast.error(value);
    }
  };

  return (
    <div className="admin-acct relative" ref={rootRef}>
      <button
        type="button"
        className={`admin-hdr-avatar-btn${open ? ' is-open' : ''}${impersonating ? ' is-impersonating' : ''}`}
        aria-label={`${t('account')} · ${name} · ${role}`}
        aria-expanded={open}
        aria-haspopup="menu"
        title={`${name} · ${role}`}
        onClick={() => {
          if (open) {
            closeMenu();
            return;
          }
          setPanel(null);
          setOpen(true);
        }}
      >
        <span className="admin-hdr-avatar-ring" aria-hidden>
          <span
            className={`admin-hdr-avatar-core${impersonating ? ' is-impersonating' : ''}`}
          >
            {initials}
          </span>
        </span>
        {!impersonating ? <span className="admin-hdr-online" aria-hidden /> : null}
      </button>

      {open ? (
        <div
          role="menu"
          className={`admin-acct-menu${panel ? ' is-panel' : ''}`}
          aria-label={t('account')}
        >
          {panel ? (
            <AdminAccountInlinePanel
              open
              focus={panel}
              onBack={() => setPanel(null)}
              onProfileSaved={(nextName) => {
                if (nextName) setDisplayName(nextName);
              }}
              onOpenSecurity={() => openSecurity('password')}
            />
          ) : (
            <>
              <div className="admin-acct-identity">
                <span
                  className={`admin-acct-avatar${impersonating ? ' is-impersonating' : ''}`}
                  aria-hidden
                >
                  {initials}
                </span>
                <div className="admin-acct-identity-text">
                  <p className="admin-acct-name">{name}</p>
                  {email ? (
                    <button
                      type="button"
                      className="admin-acct-email"
                      title={t('copy_email')}
                      onClick={copyEmail}
                    >
                      {email}
                    </button>
                  ) : (
                    <p className="admin-acct-email is-static">{t('signed_in_admin')}</p>
                  )}
                  <div className="admin-acct-pills">
                    <span
                      className={`admin-acct-role${impersonating ? ' is-impersonating' : ''}`}
                    >
                      <span className="material-symbols-outlined" aria-hidden>
                        {impersonating ? 'visibility' : 'verified_user'}
                      </span>
                      {role}
                    </span>
                    {office ? (
                      <span className="admin-acct-office">
                        {t('office_context')} · {office}
                      </span>
                    ) : null}
                  </div>
                  <div className="admin-acct-status" aria-live="polite">
                    <span className={`admin-acct-status-dot${mfaOn ? ' is-on' : ''}`} />
                    <span>
                      {mfaOn ? t('security_status_2fa_on') : t('security_status_2fa_off')}
                      {sessionCount
                        ? ` · ${t('security_sessions_n', { n: sessionCount })}`
                        : ''}
                    </span>
                  </div>
                </div>
              </div>

              <div className="admin-acct-section" role="group" aria-label={t('account')}>
                <button
                  ref={firstItemRef}
                  type="button"
                  role="menuitem"
                  className="admin-acct-item"
                  onClick={() => setPanel('account')}
                >
                  <span className="admin-acct-item-icon is-mint" aria-hidden>
                    <span className="material-symbols-outlined">manage_accounts</span>
                  </span>
                  <span className="admin-acct-item-body">
                    <span className="admin-acct-item-label">{t('my_account')}</span>
                    <span className="admin-acct-item-hint">{t('my_account_hint')}</span>
                  </span>
                  <span className="material-symbols-outlined admin-acct-chevron" aria-hidden>
                    chevron_right
                  </span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="admin-acct-item"
                  onClick={() => openSecurity('password')}
                >
                  <span className="admin-acct-item-icon" aria-hidden>
                    <span className="material-symbols-outlined">shield_lock</span>
                  </span>
                  <span className="admin-acct-item-body">
                    <span className="admin-acct-item-label">{t('security_center')}</span>
                    <span className="admin-acct-item-hint">{t('security_center_hint')}</span>
                  </span>
                  <span className="material-symbols-outlined admin-acct-chevron" aria-hidden>
                    chevron_right
                  </span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="admin-acct-item"
                  onClick={() => openSecurity('sessions')}
                >
                  <span className="admin-acct-item-icon is-slate" aria-hidden>
                    <span className="material-symbols-outlined">devices</span>
                  </span>
                  <span className="admin-acct-item-body">
                    <span className="admin-acct-item-label">{t('sessions_devices')}</span>
                    <span className="admin-acct-item-hint">
                      {sessionCount
                        ? t('security_sessions_n', { n: sessionCount })
                        : t('sessions_devices_hint')}
                    </span>
                  </span>
                  <span className="material-symbols-outlined admin-acct-chevron" aria-hidden>
                    chevron_right
                  </span>
                </button>
              </div>

              <div className="admin-acct-section" role="group" aria-label={t('settings')}>
                <p className="admin-acct-section-label">{t('settings')}</p>
                <button
                  type="button"
                  role="menuitem"
                  className="admin-acct-item"
                  onClick={() => {
                    closeMenu();
                    window.open('/', '_blank', 'noopener,noreferrer');
                  }}
                >
                  <span className="admin-acct-item-icon is-slate" aria-hidden>
                    <span className="material-symbols-outlined">storefront</span>
                  </span>
                  <span className="admin-acct-item-body">
                    <span className="admin-acct-item-label">{t('shortcut_storefront')}</span>
                    <span className="admin-acct-item-hint">{t('shortcut_storefront_hint')}</span>
                  </span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="admin-acct-item"
                  onClick={() => {
                    closeMenu();
                    navigate('/admin?tab=settings');
                  }}
                >
                  <span className="admin-acct-item-icon is-slate" aria-hidden>
                    <span className="material-symbols-outlined">tune</span>
                  </span>
                  <span className="admin-acct-item-body">
                    <span className="admin-acct-item-label">{t('shortcut_settings')}</span>
                    <span className="admin-acct-item-hint">{t('shortcut_settings_hint')}</span>
                  </span>
                </button>
              </div>

              {impersonating ? (
                <div className="admin-acct-section">
                  <button
                    type="button"
                    role="menuitem"
                    className="admin-acct-item is-warn"
                    onClick={exitImpersonation}
                  >
                    <span className="admin-acct-item-icon is-warn" aria-hidden>
                      <span className="material-symbols-outlined">switch_account</span>
                    </span>
                    <span className="admin-acct-item-body">
                      <span className="admin-acct-item-label">{t('exit_impersonation')}</span>
                      <span className="admin-acct-item-hint">{t('back_super')}</span>
                    </span>
                  </button>
                </div>
              ) : null}

              <div className="admin-acct-footer">
                {confirmAll ? (
                  <div className="admin-acct-confirm">
                    <p>{t('logout_all_confirm')}</p>
                    <div className="admin-acct-confirm-actions">
                      <button
                        type="button"
                        className="admin-acct-btn is-ghost"
                        disabled={busyAll}
                        onClick={() => setConfirmAll(false)}
                      >
                        {t('cancel')}
                      </button>
                      <button
                        type="button"
                        className="admin-acct-btn is-danger"
                        disabled={busyAll}
                        onClick={logoutAll}
                      >
                        {t('confirm')}
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    role="menuitem"
                    className="admin-acct-item"
                    onClick={() => setConfirmAll(true)}
                  >
                    <span className="admin-acct-item-icon is-warn" aria-hidden>
                      <span className="material-symbols-outlined">phonelink_erase</span>
                    </span>
                    <span className="admin-acct-item-body">
                      <span className="admin-acct-item-label">{t('logout_all')}</span>
                      <span className="admin-acct-item-hint">{t('logout_all_hint')}</span>
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  role="menuitem"
                  className="admin-acct-item is-danger"
                  onClick={logout}
                >
                  <span className="admin-acct-item-icon is-danger" aria-hidden>
                    <span className="material-symbols-outlined">logout</span>
                  </span>
                  <span className="admin-acct-item-body">
                    <span className="admin-acct-item-label">{t('logout')}</span>
                    <span className="admin-acct-item-hint">{t('logout_hint')}</span>
                  </span>
                </button>
              </div>
            </>
          )}
        </div>
      ) : null}

      {securityOpen ? (
        <AdminSecurityCenter
          key={securityTab}
          open
          initialTab={securityTab}
          onClose={() => setSecurityOpen(false)}
          onSignedOut={finishLocalLogout}
        />
      ) : null}
    </div>
  );
}
