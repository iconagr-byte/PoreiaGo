import { describe, expect, it } from 'vitest';
import { isValidGreekAfm, normalizeGreekAfm } from './greekAfm.js';

describe('greek AFM', () => {
  it('accepts known valid 9-digit AFMs and EL prefix', () => {
    expect(isValidGreekAfm('094259216')).toBe(true);
    expect(isValidGreekAfm('099999999')).toBe(true);
    expect(isValidGreekAfm('EL094259216')).toBe(true);
  });

  it('rejects 12-digit input, dummy check digits, and zeros', () => {
    expect(normalizeGreekAfm('094259216999')).toBe('094259216999');
    expect(isValidGreekAfm('094259216999')).toBe(false);
    expect(isValidGreekAfm('123456789')).toBe(false);
    expect(isValidGreekAfm('000000000')).toBe(false);
    expect(isValidGreekAfm('12345')).toBe(false);
  });
});
