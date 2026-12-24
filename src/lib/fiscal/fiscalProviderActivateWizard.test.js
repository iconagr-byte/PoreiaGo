import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const wizard = readFileSync(
  join(here, '../../components/admin/FiscalProviderActivateWizard.jsx'),
  'utf8',
);
const panel = readFileSync(join(here, '../../components/admin/FiscalSettingsPanel.jsx'), 'utf8');
const setup = readFileSync(join(here, '../../components/admin/OfficeSetupWizard.jsx'), 'utf8');

describe('FiscalProviderActivateWizard contracts', () => {
  it('keeps step 5 visible until the finish button calls onActivated', () => {
    expect(wizard).toContain('setStep(4)');
    expect(wizard).toContain('onClick={finish}');
    expect(wizard).not.toMatch(/setStep\(4\);\s*onActivated/);
    expect(panel).toContain('onActivated={async () => {');
    expect(setup).toContain('onActivated={() => {');
  });

  it('shows the selected provider name during the login check', () => {
    expect(wizard).toContain('ypahesProviderLabel(providerId)');
    expect(wizard).not.toContain('Σύνδεση με EliseCore');
  });

  it('enforces 9-digit AFM input and ERP overwrite confirmation', () => {
    expect(wizard).toContain('slice(0, 9)');
    expect(wizard).toContain('isValidGreekAfm');
    expect(wizard).toContain('replaceErpChannel');
    expect(wizard).toContain('erpChannelRequiringWizardConfirm');
    expect(panel).toContain('shouldShowYpahesActivationBanner');
  });

  it('validates issuer AFM and hides global series on ERP channels', () => {
    expect(panel).toContain('isValidGreekAfm');
    expect(panel).toContain('maxLength={9}');
    expect(panel).toContain('shouldHideGlobalFiscalSeries');
    expect(panel).toContain('Beta / Πειραματικό');
    expect(panel).not.toContain('Ocp-Apim-Subscription-Key');
  });
});

