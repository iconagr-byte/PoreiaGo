/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest';
import {
  formatGraphiteEuro,
  graphiteFleetSubtitle,
  graphiteFleetTripTotal,
  resolveGraphiteFleetPerk,
} from './graphiteDriveFleetCard.js';

const t = (key) =>
  ({
    yd_unlimited_km: 'Απεριόριστα χιλιόμετρα',
    include_free_cancel: 'Δωρεάν ακύρωση έως 24ώρες πριν',
  })[key] || key;

describe('graphite drive studio fleet card helpers', () => {
  it('multiplies the daily rate by the selected rental days', () => {
    expect(graphiteFleetTripTotal(38, 3)).toBe(114);
    expect(graphiteFleetTripTotal(32.4, 1)).toBe(32);
    expect(graphiteFleetTripTotal(38, 0)).toBeNull();
    expect(graphiteFleetTripTotal(null, 3)).toBeNull();
  });

  it('formats euro amounts with a trailing symbol', () => {
    expect(formatGraphiteEuro(38)).toBe('38 €');
    expect(formatGraphiteEuro(114.2)).toBe('114 €');
  });

  it('builds a category and transmission subtitle', () => {
    expect(
      graphiteFleetSubtitle(
        { group_code: 'C', size_label: 'Compact' },
        { classTitle: 'Compact', gearLabel: 'Χειροκίνητο' },
      ),
    ).toBe('Compact · Χειροκίνητο');
  });

  it('uses real vehicle flags and office-configured perks only', () => {
    expect(resolveGraphiteFleetPerk({ unlimited_km: true }, {}, t)).toBe('Απεριόριστα χιλιόμετρα');
    expect(resolveGraphiteFleetPerk({ free_cancellation: true }, {}, t)).toBe(
      'Δωρεάν ακύρωση έως 24ώρες πριν',
    );
    expect(
      resolveGraphiteFleetPerk({ highlights: ['A/C', 'Απεριόριστα χιλιόμετρα'] }, {}, t),
    ).toBe('Απεριόριστα χιλιόμετρα');
    expect(
      resolveGraphiteFleetPerk(
        { highlights: ['A/C'] },
        { rent_included_defaults: ['Οδική βοήθεια 24/7'] },
        t,
      ),
    ).toBe('Οδική βοήθεια 24/7');
    expect(resolveGraphiteFleetPerk({ highlights: ['A/C', 'Bluetooth'] }, {}, t)).toBe('');
  });
});
