/**
 * Self-service admin security APIs — sessions, password, MFA, activity.
 */
import { saasFetch, setSaasSession, getSaasTenantId, getSaasUserEmail } from './saasApi.js';

function applyReplacementToken(data) {
  if (data?.access_token) {
    setSaasSession({
      accessToken: data.access_token,
      tenantId: getSaasTenantId(),
      email: getSaasUserEmail(),
    });
  }
  return data;
}

export async function fetchSecurityOverview() {
  return saasFetch('/api/v1/auth/security/overview');
}

export async function fetchSecuritySessions() {
  return saasFetch('/api/v1/auth/security/sessions');
}

export async function revokeSecuritySession(sessionId) {
  return saasFetch(`/api/v1/auth/security/sessions/${encodeURIComponent(sessionId)}`, {
    method: 'DELETE',
  });
}

export async function revokeAllSecuritySessions({ keepCurrent = true } = {}) {
  const data = await saasFetch('/api/v1/auth/security/sessions/revoke-all', {
    method: 'POST',
    body: JSON.stringify({ keep_current: keepCurrent }),
  });
  return applyReplacementToken(data);
}

export async function fetchSecurityActivity() {
  return saasFetch('/api/v1/auth/security/activity');
}

export async function changeOwnPassword({ currentPassword, newPassword, revokeOthers = true }) {
  const data = await saasFetch('/api/v1/auth/security/password', {
    method: 'POST',
    body: JSON.stringify({
      current_password: currentPassword,
      new_password: newPassword,
      revoke_others: revokeOthers,
    }),
  });
  return applyReplacementToken(data);
}

export async function fetchPasswordStrength(password) {
  return saasFetch('/api/v1/auth/security/password/strength', {
    method: 'POST',
    body: JSON.stringify({ password: password || '' }),
  });
}

export async function fetchMfaStatus() {
  return saasFetch('/api/v1/auth/mfa/status');
}

export async function startMfaEnroll() {
  return saasFetch('/api/v1/auth/mfa/enroll', { method: 'POST' });
}

export async function confirmMfaEnroll(code) {
  return saasFetch('/api/v1/auth/mfa/confirm', {
    method: 'POST',
    body: JSON.stringify({ code }),
  });
}

export async function disableMfa({ password, code }) {
  return saasFetch('/api/v1/auth/mfa/disable', {
    method: 'POST',
    body: JSON.stringify({ password, code }),
  });
}

export async function regenerateMfaBackupCodes(code) {
  return saasFetch('/api/v1/auth/mfa/backup-codes', {
    method: 'POST',
    body: JSON.stringify({ code }),
  });
}

export async function logoutCurrentSession() {
  try {
    await saasFetch('/api/v1/auth/logout', { method: 'POST' });
  } catch {
    // Client logout still proceeds if the token is already invalid.
  }
}
