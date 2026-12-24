/** Greek ΑΦΜ: 9 digits with mod-11 check digit (server re-checks). */

export function normalizeGreekAfm(value) {
  return String(value || '')
    .toUpperCase()
    .replace(/^(EL|GR)/, '')
    .replace(/\D/g, '');
}

export function isValidGreekAfm(value) {
  const afm = normalizeGreekAfm(value);
  if (!/^\d{9}$/.test(afm) || afm === '000000000') return false;
  let sum = 0;
  for (let i = 0; i < 8; i += 1) sum += Number(afm[i]) * 2 ** (8 - i);
  return (sum % 11) % 10 === Number(afm[8]);
}
