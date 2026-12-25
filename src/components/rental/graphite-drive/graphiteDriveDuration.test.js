/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest';
import { rentDurationDays, rentDurationLabel } from './graphiteDriveDuration.js';

describe('graphite drive rental duration', () => {
  it('counts a 3-day trip from pickup to return', () => {
    expect(rentDurationDays('2026-11-12T10:00', '2026-11-15T10:00')).toBe(3);
  });

  it('rounds a same-day rental up to one day', () => {
    expect(rentDurationDays('2026-11-12T10:00', '2026-11-12T18:00')).toBe(1);
  });

  it('returns 0 when the return is not after pickup', () => {
    expect(rentDurationDays('2026-11-15T10:00', '2026-11-12T10:00')).toBe(0);
    expect(rentDurationDays('', '2026-11-12T10:00')).toBe(0);
  });

  it('labels singular and plural duration', () => {
    const t = (key, vars) => (key === 'yd_duration_one' ? '1 ημέρα' : `${vars.n} ημέρες`);
    expect(rentDurationLabel(1, t)).toBe('1 ημέρα');
    expect(rentDurationLabel(3, t)).toBe('3 ημέρες');
    expect(rentDurationLabel(0, t)).toBe('');
  });
});
