/**
 * @vitest-environment node
 *
 * Page Studio vehicle card styles must survive Light Studio composition lock
 * and paint on both /rent storefronts.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PDW_BRIDGE } from '../homepage/pageDesignBridge.js';
import { resolveRentTheme } from './rentThemes.js';

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');

describe('rent fleet card style wiring', () => {
  it('resolves every Page Studio card template on Light Studio and Graphite Drive', () => {
    for (const card of ['rent_premium', 'rent_soft', 'rent_overlay', 'rent_compact', 'rent_spec']) {
      expect(
        resolveRentTheme({
          rent_theme_id: 'light_studio',
          rent_fleet_card_template: card,
        }).fleetCard,
      ).toBe(card);
      expect(
        resolveRentTheme({
          rent_theme_id: 'graphite_drive',
          rent_fleet_card_template: card,
        }).fleetCard,
      ).toBe(card);
    }
  });

  it('keeps the preview bridge appearance-sync channel for live card picks', () => {
    expect(PDW_BRIDGE.APPEARANCE_SYNC).toBe('appearance-sync');
    const studio = read('../../components/admin/homepage/RentStudioFields.jsx');
    expect(studio).toContain("pick('rent_fleet_card_template')");
    expect(studio).toContain('RENT_FLEET_CARD_TEMPLATES');
    const preview = read('../../components/storefront/preview/PreviewDesignMode.jsx');
    expect(preview).toContain('PDW_BRIDGE.APPEARANCE_SYNC');
    expect(preview).toContain('pushHomepagePreviewDraft');
    expect(preview).toContain('Αποθήκευση');
    expect(preview).toContain('Ακύρωση');
    expect(preview).toContain('Προεπισκόπηση');
    expect(preview).toContain('postPdwSave');
    expect(preview).toContain('postPdwRevert');
    const panel = read('../../components/admin/HomepageSettingsPanel.jsx');
    expect(panel).toContain('PDW_BRIDGE.SAVE');
    expect(panel).toContain('PDW_BRIDGE.REVERT');
    expect(panel).toContain('postPdwEditorStatus');
  });

  it('lets Light Studio flagship CSS paint non-premium card styles', () => {
    const flagship = read('../../styles/rent-flagship.css');
    const pwa = read('../../styles/rental-pwa.css');
    for (const card of ['rent_soft', 'rent_overlay', 'rent_compact', 'rent_spec']) {
      expect(flagship).toContain(`[data-rent-card='${card}']`);
      expect(pwa).toContain(`[data-rent-card='${card}']`);
    }
    expect(pwa).toContain(".rent-app[data-rent-card='rent_overlay'] .rent-offer-specs");
    expect(pwa).not.toMatch(
      /\.rent-app\[data-rent-card='rent_overlay'\] \.rent-offer-specs \{\s*display:\s*none;/,
    );
    const overlayImg = pwa.match(
      /\.rent-app\[data-rent-card='rent_overlay'\] \.rent-offer-media img,[\s\S]*?\}/,
    )?.[0];
    const compactImg = pwa.match(
      /\.rent-app\[data-rent-card='rent_compact'\] \.rent-offer-media img,[\s\S]*?\}/,
    )?.[0];
    expect(overlayImg).toContain('object-fit: contain');
    expect(overlayImg).not.toContain('object-fit: cover');
    expect(compactImg).toContain('object-fit: contain');
    expect(compactImg).not.toContain('object-fit: cover');
  });

  it('lets Graphite Drive cards follow the selected template without a photo vignette', () => {
    const css = read('../../styles/rent-graphite-drive.css');
    const card = read('../../components/rental/graphite-drive/GraphiteDriveFleetCard.jsx');
    const storefront = read('../../components/rental/graphite-drive/GraphiteDriveStorefront.jsx');
    expect(card).toContain('templateId');
    expect(card).toContain('yd-fleet-card--${cardMod}');
    expect(storefront).toContain('data-rent-card={fleetCard}');
    expect(storefront).toContain('templateId={fleetCard}');
    for (const cardId of ['rent_soft', 'rent_overlay', 'rent_compact', 'rent_spec']) {
      expect(css).toContain(`[data-rent-card='${cardId}']`);
    }
    expect(css).not.toMatch(/yd-fleet-card-media[^{]*\{[^}]*vignette/i);
    expect(css).toMatch(
      /\.rent-app--graphite-drive\[data-rent-card='rent_overlay'\] \.yd-fleet-card-media img[\s\S]*?object-fit:\s*contain;/,
    );
    expect(css).toMatch(
      /\.rent-app--graphite-drive\[data-rent-card='rent_compact'\] \.yd-fleet-card-media img[\s\S]*?object-fit:\s*contain;/,
    );
  });
});
