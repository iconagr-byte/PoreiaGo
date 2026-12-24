/** SoftOne/Impact activation wizard guards. */

export function isProsvasisConfigured(settings) {
  return String(settings?.provider || '').trim().toLowerCase() === 'prosvasis';
}

/** Hide the SoftOne/Impact «Ξεκίνα wizard» banner when the office is already on Prosvasis GO. */
export function shouldShowYpahesActivationBanner({ provider, providerReady }) {
  const id = String(provider || '').trim().toLowerCase();
  if (id === 'prosvasis') return false;
  if (id === 'softone' || id === 'impact') return !providerReady;
  return true;
}

export function ypahesProviderLabel(providerId) {
  const id = String(providerId || '').trim().toLowerCase();
  if (id === 'impact') return 'Impact';
  if (id === 'softone') return 'SoftOne';
  return 'SoftOne / Impact';
}
