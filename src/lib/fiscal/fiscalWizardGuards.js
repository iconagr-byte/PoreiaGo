/** SoftOne/Impact activation wizard guards. */

function providerId(settingsOrId) {
  if (settingsOrId && typeof settingsOrId === 'object') {
    return String(settingsOrId.provider || '').trim().toLowerCase();
  }
  return String(settingsOrId || '').trim().toLowerCase();
}

export function isProsvasisConfigured(settings) {
  return providerId(settings) === 'prosvasis';
}

export function isEpsilonConfigured(settings) {
  return providerId(settings) === 'epsilon';
}

/** ERP channels that the SoftOne/Impact wizard must not silently replace. */
export function erpChannelRequiringWizardConfirm(settings) {
  const id = providerId(settings);
  if (id === 'prosvasis' || id === 'epsilon') return id;
  return null;
}

export function erpChannelLabel(provider) {
  const id = providerId(provider);
  if (id === 'epsilon') return 'Epsilon Smart';
  if (id === 'prosvasis') return 'Prosvasis GO';
  return 'ERP κανάλι';
}

/** Hide the SoftOne/Impact «Ξεκίνα wizard» banner when the office is already on an ERP channel. */
export function shouldShowYpahesActivationBanner({ provider, providerReady }) {
  const id = providerId(provider);
  if (id === 'prosvasis' || id === 'epsilon') return false;
  if (id === 'softone' || id === 'impact') return !providerReady;
  return true;
}

/** Prosvasis uses its own numeric series; Epsilon series live inside Smart e-Shop settings. */
export function shouldHideGlobalFiscalSeries(provider) {
  const id = providerId(provider);
  return id === 'prosvasis' || id === 'epsilon';
}

export function ypahesProviderLabel(providerIdValue) {
  const id = providerId(providerIdValue);
  if (id === 'impact') return 'Impact';
  if (id === 'softone') return 'SoftOne';
  return 'SoftOne / Impact';
}
