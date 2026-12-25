import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import {
  canAccessPlatformOperatorUi,
  decodeJwtPayload,
  getSaasRoles,
  isImpersonating,
} from '../../lib/saasJwt.js';
import { resolveAccountUser } from '../../lib/admin/resolveAccountUser.js';
import {
  getSaasTenantId,
  getSaasToken,
  getSaasUserEmail,
} from '../../services/saasApi.js';
import {
  fetchPlatformUsers,
  sendAdminPasswordResetByEmail,
  sendPlatformUserPasswordReset,
  updatePlatformUser,
} from '../../services/platformApi.js';
import { useUiLang } from '../../hooks/useUiLang.js';
import '../../styles/admin-header-icons.css';

function roleLabel(t) {
  if (isImpersonating()) return t('role_impersonation');
  if (canAccessPlatformOperatorUi()) return t('role_super');
  const roles = getSaasRoles();
  if (roles.includes('tenant_admin')) return t('role_office_admin');
  if (roles.includes('agent')) return t('role_agent');
  return t('role_admin');
}

function displayNameFromEmail(email) {
  const local = String(email || '').split('@')[0] || '';
  if (!local) return '';
  return local
    .replace(/[._-]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim();
}

function sessionExpiryLabel() {
  const payload = decodeJwtPayload(getSaasToken());
  if (!payload?.exp) return null;
  try {
    return new Date(payload.exp * 1000).toLocaleString('el-GR', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return null;
  }
}

/**
 * Inline account profile form for the header dropdown.
 * Password / 2FA / sessions live in the Security Center.
 */
export default function AdminAccountInlinePanel({
  open,
  focus = 'account',
  onBack,
  onProfileSaved,
  onOpenSecurity,
}) {
  const { t } = useUiLang();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [userId, setUserId] = useState('');
  const [accountEmail, setAccountEmail] = useState('');
  const [name, setName] = useState('');
  const [savedName, setSavedName] = useState('');

  const sessionEmail = getSaasUserEmail();
  const tenantId = getSaasTenantId();
  const payload = decodeJwtPayload(getSaasToken());
  const jwtSub = payload?.sub ? String(payload.sub) : '';
  const expires = sessionExpiryLabel();
  const role = roleLabel(t);
  const isSuper = canAccessPlatformOperatorUi();
  const impersonating = isImpersonating();
  const displayEmail = accountEmail || sessionEmail;

  useEffect(() => {
    if (!open) return undefined;
    let cancelled = false;
    setLoading(true);
    (async () => {
      try {
        const list = await fetchPlatformUsers({ allOffices: isSuper });
        const users = Array.isArray(list) ? list : list?.users || [];
        const me = resolveAccountUser(users, {
          jwtSub,
          email: sessionEmail,
          impersonating,
        });
        if (cancelled) return;
        const nextEmail = String(me?.email || sessionEmail || '').trim();
        const nextName = String(
          me?.name || displayNameFromEmail(nextEmail || sessionEmail) || '',
        ).trim();
        setUserId(me?.id ? String(me.id) : impersonating ? '' : jwtSub);
        setAccountEmail(nextEmail);
        setName(nextName);
        setSavedName(nextName);
      } catch {
        if (!cancelled) {
          const nextName = displayNameFromEmail(sessionEmail);
          setUserId(impersonating ? '' : jwtSub);
          setAccountEmail(sessionEmail || '');
          setName(nextName);
          setSavedName(nextName);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, sessionEmail, jwtSub, isSuper, impersonating, focus]);

  if (!open) return null;

  const saveProfile = async () => {
    const nextName = name.trim();
    const uid = userId || (!impersonating ? jwtSub : '');
    if (!uid) {
      toast.error(impersonating ? t('security_no_office_admin') : t('security_reset_unavailable'));
      return;
    }
    if (nextName.length < 2) {
      toast.error(t('account_name_short'));
      return;
    }
    if (nextName === savedName.trim()) {
      toast.success(t('account_nothing_to_save'));
      return;
    }
    setBusy(true);
    try {
      await updatePlatformUser(uid, { name: nextName });
      setSavedName(nextName);
      onProfileSaved?.(nextName);
      toast.success(t('account_saved'));
    } catch (err) {
      toast.error(err.message || t('account_save_failed'));
    } finally {
      setBusy(false);
    }
  };

  const requestPasswordReset = async () => {
    const uid = userId || (!impersonating ? jwtSub : '');
    const resetEmail = displayEmail;
    if (!resetEmail && !uid) {
      toast.error(t('security_no_email'));
      return;
    }
    setBusy(true);
    try {
      if (impersonating) {
        if (!uid) throw new Error(t('security_no_office_admin'));
        await sendPlatformUserPasswordReset(uid);
      } else if (isSuper) {
        await sendAdminPasswordResetByEmail({
          email: resetEmail,
          tenantId: tenantId || undefined,
        });
      } else if (uid) {
        await sendPlatformUserPasswordReset(uid);
      } else {
        throw new Error(t('security_reset_unavailable'));
      }
      toast.success(t('security_reset_sent'));
    } catch (err) {
      toast.error(err.message || t('security_reset_failed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="admin-acct-panel" role="group" aria-label={t('my_account')}>
      <div className="admin-acct-panel-head">
        <button
          type="button"
          className="admin-acct-panel-back"
          onClick={onBack}
          aria-label={t('close')}
        >
          <span className="material-symbols-outlined" aria-hidden>
            chevron_left
          </span>
          <span>{t('account')}</span>
        </button>
        <p className="admin-acct-panel-title">{t('my_account')}</p>
      </div>

      <div className="admin-acct-panel-body">
        {loading ? (
          <p className="admin-acct-panel-loading">{t('loading')}</p>
        ) : (
          <>
            <div className="admin-acct-panel-card">
              <p className="admin-acct-panel-card-label">{t('security_signed_in')}</p>
              <p className="admin-acct-panel-card-value">
                {displayEmail || t('signed_in_admin')}
              </p>
              <p className="admin-acct-panel-card-meta">{role}</p>
              {impersonating ? (
                <p className="admin-acct-panel-card-meta">{t('security_impersonation_target')}</p>
              ) : null}
              {expires ? (
                <p className="admin-acct-panel-card-meta">
                  {t('security_session_until')}: {expires}
                </p>
              ) : null}
            </div>

            <label className="admin-acct-field">
              <span className="admin-acct-field-label">{t('account_display_name')}</span>
              <input
                className="admin-acct-input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t('account_display_name_ph')}
                disabled={busy}
                autoComplete="name"
              />
            </label>

            <div className="admin-acct-panel-actions">
              <button
                type="button"
                className="admin-acct-btn is-primary"
                disabled={busy}
                onClick={saveProfile}
              >
                <span className="material-symbols-outlined" aria-hidden>
                  save
                </span>
                {busy ? t('saving') : t('save_account')}
              </button>
              <button
                type="button"
                className="admin-acct-btn is-ghost"
                disabled={busy}
                onClick={() => onOpenSecurity?.()}
              >
                <span className="material-symbols-outlined" aria-hidden>
                  shield_lock
                </span>
                {t('security_center')}
              </button>
              <button
                type="button"
                className="admin-acct-btn is-ghost"
                disabled={busy}
                onClick={requestPasswordReset}
              >
                <span className="material-symbols-outlined" aria-hidden>
                  mail
                </span>
                {t('security_email_reset')}
              </button>
              <p className="admin-acct-field-hint">{t('account_password_hint')}</p>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
