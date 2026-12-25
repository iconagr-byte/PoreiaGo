/**
 * @vitest-environment node
 *
 * Page Designer redesign keeps preview URLs, Mini Logo Studio, and the 5 rent tabs.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = join(dirname(fileURLToPath(import.meta.url)), '../../../..');

function read(rel) {
  return readFileSync(join(root, rel), 'utf8');
}

describe('page designer editor shell', () => {
  it('uses a 2-column shell with rent tabs and Mini Logo Studio', () => {
    const panel = read('src/components/admin/HomepageSettingsPanel.jsx');
    expect(panel).toContain("label: 'Θέμα'");
    expect(panel).toContain("label: 'Λογότυπο'");
    expect(panel).toContain("label: 'Hero & Κείμενα'");
    expect(panel).toContain("label: 'Στόλος'");
    expect(panel).toContain("label: 'Ενότητες'");
    expect(panel).toContain('RentLogoStudioFields');
    expect(panel).toContain("previewSrc: '/rent?preview=1'");
    expect(panel).toContain("previewSrc: '/wallet?preview=1'");

    const shell = read('src/components/admin/homepage/PageDesignWizardShell.jsx');
    expect(shell).toContain('Προεπισκόπηση');
    expect(shell).toContain('Πλήρης προεπισκόπηση');
    expect(shell).toContain('Αντιγραφή link');
    expect(shell).toContain('Άνοιγμα site');
    expect(shell).toContain("'/rent?preview=1'");
    expect(shell).toContain("'/wallet?preview=1'");
    expect(shell).not.toContain('Split');

    const live = read('src/components/admin/homepage/PageDesignLivePreview.jsx');
    expect(live).not.toContain('Συγχρονισμένο draft');
    expect(live).toContain('fitPreviewCanvas');
  });
});
