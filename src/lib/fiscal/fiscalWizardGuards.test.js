import { describe, expect, it } from 'vitest';
import {
  erpChannelRequiringWizardConfirm,
  isEpsilonConfigured,
  isProsvasisConfigured,
  shouldHideGlobalFiscalSeries,
  shouldShowYpahesActivationBanner,
  ypahesProviderLabel,
} from './fiscalWizardGuards.js';

describe('fiscal wizard guards', () => {
  it('hides the SoftOne/Impact banner for Prosvasis GO offices', () => {
    expect(shouldShowYpahesActivationBanner({ provider: 'prosvasis', providerReady: true })).toBe(
      false,
    );
    expect(shouldShowYpahesActivationBanner({ provider: 'prosvasis', providerReady: false })).toBe(
      false,
    );
    expect(isProsvasisConfigured({ provider: 'prosvasis' })).toBe(true);
  });

  it('hides the SoftOne/Impact banner for Epsilon Smart offices', () => {
    expect(shouldShowYpahesActivationBanner({ provider: 'epsilon', providerReady: true })).toBe(
      false,
    );
    expect(shouldShowYpahesActivationBanner({ provider: 'epsilon', providerReady: false })).toBe(
      false,
    );
    expect(isEpsilonConfigured({ provider: 'epsilon' })).toBe(true);
    expect(erpChannelRequiringWizardConfirm({ provider: 'epsilon' })).toBe('epsilon');
    expect(erpChannelRequiringWizardConfirm({ provider: 'prosvasis' })).toBe('prosvasis');
    expect(erpChannelRequiringWizardConfirm({ provider: 'softone' })).toBe(null);
  });

  it('still shows the banner for native AADE and incomplete SoftOne', () => {
    expect(shouldShowYpahesActivationBanner({ provider: 'native_aade', providerReady: true })).toBe(
      true,
    );
    expect(shouldShowYpahesActivationBanner({ provider: 'softone', providerReady: false })).toBe(
      true,
    );
    expect(shouldShowYpahesActivationBanner({ provider: 'softone', providerReady: true })).toBe(
      false,
    );
  });

  it('hides global ΑΠΥ/ΤΠΥ series for ERP channels', () => {
    expect(shouldHideGlobalFiscalSeries('prosvasis')).toBe(true);
    expect(shouldHideGlobalFiscalSeries('epsilon')).toBe(true);
    expect(shouldHideGlobalFiscalSeries('native_aade')).toBe(false);
    expect(shouldHideGlobalFiscalSeries('softone')).toBe(false);
  });

  it('labels the selected ΥΠΑΗΕΣ provider', () => {
    expect(ypahesProviderLabel('impact')).toBe('Impact');
    expect(ypahesProviderLabel('softone')).toBe('SoftOne');
  });
});
