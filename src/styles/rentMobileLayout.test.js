/**
 * @vitest-environment node
 *
 * /rent phone layout stays inside max-width 767px / 640px.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('./rent-mobile.css', import.meta.url), 'utf8');
const app = readFileSync(new URL('../pages/RentalCustomerApp.jsx', import.meta.url), 'utf8');
const graphite = readFileSync(
  new URL('../components/rental/graphite-drive/GraphiteDriveStorefront.jsx', import.meta.url),
  'utf8',
);

describe('rent mobile layout CSS', () => {
  it('loads the phone stylesheet on Light Studio and Graphite Drive', () => {
    expect(app).toContain("import '../styles/rent-mobile.css'");
    expect(graphite).toContain('GraphiteDriveStorefront');
    expect(app).toContain("import '../styles/rent-flagship.css'");
    expect(app.indexOf("import '../styles/rent-mobile.css'")).toBeGreaterThan(
      app.indexOf("import '../styles/rent-flagship.css'"),
    );
  });

  it('scopes every layout rule to phone breakpoints', () => {
    const stripped = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const blocks = stripped.split('@media').slice(1);
    expect(blocks.length).toBeGreaterThan(0);
    for (const block of blocks) {
      expect(block).toMatch(/^\s*\(max-width:\s*(767|640)px\)/);
    }
    expect(stripped).not.toMatch(/@media\s*\(min-width:/);
  });

  it('forces a one-column fleet, contained cards, header logo, and dock', () => {
    expect(css).toContain('grid-template-columns: minmax(0, 1fr)');
    expect(css).toContain('overflow: hidden');
    expect(css).toContain('object-fit: contain');
    expect(css).toContain('max-height: 32px');
    expect(css).toContain('.rent-guest-dock');
    expect(css).toContain('left: 0');
    expect(css).toContain('right: 0');
    expect(css).toContain('max-width: 100%');
    expect(css).toContain('.rent-guest-dock-label');
    expect(css).toContain("data-rent-card='rent_compact'");
    expect(css).toContain('.yd-fleet-grid');
  });
});
