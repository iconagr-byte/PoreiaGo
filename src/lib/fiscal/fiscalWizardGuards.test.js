import { describe, expect, it } from 'vitest';
import {
  isProsvasisConfigured,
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

  it('labels the selected ΥΠΑΗΕΣ provider', () => {
    expect(ypahesProviderLabel('impact')).toBe('Impact');
    expect(ypahesProviderLabel('softone')).toBe('SoftOne');
  });
});
