import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const flagship = readFileSync(new URL('./rent-flagship.css', import.meta.url), 'utf8');
const pwa = readFileSync(new URL('./rental-pwa.css', import.meta.url), 'utf8');
const app = readFileSync(new URL('../pages/RentalCustomerApp.jsx', import.meta.url), 'utf8');
const studio = readFileSync(
  new URL('../components/admin/homepage/RentLogoStudioFields.jsx', import.meta.url),
  'utf8',
);

describe('rent header logo size caps', () => {
  it('lets the flagship navbar grow with the studio logo size', () => {
    expect(flagship).toContain('min-height: 64px');
    expect(flagship).toContain('height: auto');
    expect(flagship).toContain('padding-block: 8px');
    expect(flagship).not.toContain('height: 3.5rem !important');
    expect(flagship).not.toContain('max-width: 10rem !important');
    expect(flagship).toContain('min(var(--rent-logo-h, 3rem), 72px)');
    expect(flagship).toContain('55vw');
  });

  it('does not hard-cap the live header mark at 56px', () => {
    expect(app).not.toContain('maxHeightPx={56}');
    expect(studio).not.toContain('maxHeightPx={56}');
    expect(studio).toContain('max={140}');
    expect(studio).toContain('max={360}');
    expect(studio).toContain('max={220}');
    expect(studio).toContain('max={300}');
    expect(studio).toContain('XXL');
  });

  it('keeps a safe mobile width cap for wide wordmarks', () => {
    expect(pwa).toContain('min(var(--rent-logo-max-w, 15rem), 55vw)');
    expect(pwa).toContain('min(var(--rent-logo-h, 4rem), 72px)');
  });
});
