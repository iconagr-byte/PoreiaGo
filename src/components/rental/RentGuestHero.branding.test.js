import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const hero = readFileSync(new URL('./RentGuestHero.jsx', import.meta.url), 'utf8');

describe('RentGuestHero brand visibility', () => {
  it('passes live showName into the hero brand mark', () => {
    expect(hero).toContain('showName={brandShowName}');
    expect(hero).not.toMatch(/<RentBrandMark[\s\S]*?\n\s+showName\n/);
  });

  it('does not restore a previous logoUrl when live branding cleared the logo', () => {
    expect(hero).toContain('logoUrl={brandLogoUrl}');
    expect(hero).not.toContain('liveBrand?.logoUrl || logoUrl');
  });
});
