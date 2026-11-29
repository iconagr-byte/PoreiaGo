/**
 * Live-map auto-fit: zoom by how many active pins are on the map.
 * One pin → street-level; many pins → pull back so all stay in view.
 */

export function resolveFleetFitMaxZoom(count) {
  const n = Math.max(0, Number(count) || 0);
  // Single pin → near street / building level so the stigma is readable.
  if (n <= 1) return 18;
  if (n === 2) return 16;
  if (n <= 4) return 14.5;
  if (n <= 8) return 13;
  return 12;
}

export function resolveFleetFitPadding(count) {
  const n = Math.max(0, Number(count) || 0);
  return n <= 1 ? 40 : 80;
}
