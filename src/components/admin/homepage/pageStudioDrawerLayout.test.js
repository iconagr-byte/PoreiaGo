/**
 * @vitest-environment node
 *
 * Page Studio drawer must stay wide enough for Hero slider controls, with
 * compact stacking so tabs, toggle, and upload actions never clip.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = join(dirname(fileURLToPath(import.meta.url)), '../../../..');

function read(rel) {
  return readFileSync(join(root, rel), 'utf8');
}

describe('Page Studio drawer layout', () => {
  it('uses a comfortable drawer width and clips horizontal overflow', () => {
    const css = read('src/styles/storefront-preview-builder.css');
    expect(css).toContain('width: min(390px, calc(100vw - 24px))');
    expect(css).toContain('overflow-x: hidden');
    expect(css).toContain('container-name: pstudio');
    expect(css).toContain('.sf-studio__panel .sm\\:grid-cols-3');

    const studio = read('src/components/storefront/preview/PreviewDesignMode.jsx');
    expect(studio).toContain('pstudio-drawer');
    expect(studio).toContain('Προεπισκόπηση');
  });

  it('stacks the hero slider editor inside Page Studio and uses Greek drop copy', () => {
    const editor = read('src/components/admin/homepage/PageSliderEditor.jsx');
    expect(editor).toContain('compact = false');
    expect(editor).toContain('page-slider-editor');
    expect(editor).toContain('Σύρε εικόνες εδώ ή πάτα για ανέβασμα');
    expect(editor).not.toContain('Soliloquy-style');
    expect(editor).toContain('Διαφάνειες');
    expect(editor).toContain('Ρυθμίσεις');
    expect(editor).toContain('Κινητό');

    const rent = read('src/components/admin/homepage/RentStudioFields.jsx');
    expect(rent).toContain('compact');
    expect(rent).toContain('<PageSliderEditor');

    const panel = read('src/components/admin/homepage/PageDesignBuilderPanel.jsx');
    expect(panel).toContain('compact={studio}');

    const sliderCss = read('src/styles/page-slider-editor.css');
    expect(sliderCss).toContain('grid-template-columns: repeat(3, minmax(0, 1fr))');
    expect(sliderCss).toContain('.page-slider-editor.is-compact');
    expect(sliderCss).toContain('@container pstudio');
  });
});
