/**
 * Reverse-geocode current bus position → road name + highway code (e.g. E91, Α2).
 * Uses Nominatim (OSM) with extratags for `ref`. Cached & coarsened to limit traffic.
 */

const cache = new Map();
const CACHE_MAX = 120;
const ROUND = 4; // ~11 m — reuse while bus crawls the same cell

function cellKey(lat, lng) {
  return `${Number(lat).toFixed(ROUND)},${Number(lng).toFixed(ROUND)}`;
}

function remember(key, value) {
  cache.set(key, value);
  if (cache.size > CACHE_MAX) {
    const first = cache.keys().next().value;
    cache.delete(first);
  }
  return value;
}

function scoreRoadCode(part) {
  const p = String(part || '').trim();
  if (!p) return 0;
  const u = p.toUpperCase().replace(/\s+/g, '');
  if (/^E\d{1,3}$/i.test(u)) return 100; // E91
  if (/^Α\d{1,3}$/u.test(p) || /^A\d{1,3}$/i.test(u)) return 95; // Α2 / A2
  if (/^Ε\d{1,3}$/u.test(p)) return 90;
  if (/^ΕΟ\s*\d+/iu.test(p) || /^EO\d+/i.test(u)) return 80;
  return 20;
}

/** Prefer European / Greek highway codes from OSM ref tags. */
export function pickRoadCode(refRaw) {
  const codes = pickRoadCodes(refRaw);
  return codes[0] || null;
}

export function pickRoadCodes(refRaw) {
  const raw = String(refRaw || '').trim();
  if (!raw) return [];
  const parts = raw.split(/[;/,|]+/).map((p) => p.trim()).filter(Boolean);
  const scored = parts
    .map((code) => ({ code, score: scoreRoadCode(code) }))
    .filter((x) => x.score >= 80)
    .sort((a, b) => b.score - a.score);
  const seen = new Set();
  const out = [];
  for (const row of scored) {
    const key = row.code.toUpperCase().replace(/\s+/g, '');
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(row.code);
  }
  return out;
}

export function formatRoadLabel({ name, code, codes } = {}) {
  const n = String(name || '').trim();
  const list = (Array.isArray(codes) && codes.length
    ? codes
    : [code]
  )
    .map((c) => String(c || '').trim())
    .filter(Boolean);
  const codePart = list.join(' · ');
  if (codePart && n) {
    const upper = n.toUpperCase();
    if (list.some((c) => upper.includes(c.toUpperCase()))) return n;
    return `${codePart} · ${n}`;
  }
  if (codePart) return codePart;
  if (n) return n;
  return null;
}

function parseNominatim(payload) {
  if (!payload || typeof payload !== 'object') return null;
  const addr = payload.address || {};
  const extras = payload.extratags || {};
  const name =
    addr.road ||
    addr.pedestrian ||
    addr.suburb ||
    addr.village ||
    addr.town ||
    addr.city ||
    payload.name ||
    null;
  const codes = [
    ...pickRoadCodes(extras.ref),
    ...pickRoadCodes(payload.namedetails?.ref),
    ...pickRoadCodes(addr.road),
  ].filter(Boolean);
  const uniq = [];
  const seen = new Set();
  for (const c of codes) {
    const key = c.toUpperCase().replace(/\s+/g, '');
    if (seen.has(key)) continue;
    seen.add(key);
    uniq.push(c);
  }
  const code = uniq[0] || null;
  const label = formatRoadLabel({ name, code, codes: uniq });
  if (!label) return null;
  return {
    label,
    name: name || null,
    code,
    codes: uniq,
    displayName: payload.display_name || null,
  };
}

function parseNominatimPlace(payload) {
  if (!payload || typeof payload !== 'object') return null;
  const addr = payload.address || {};
  const extras = payload.extratags || {};
  const road =
    addr.road ||
    addr.pedestrian ||
    addr.footway ||
    addr.path ||
    null;
  const amenity =
    addr.amenity ||
    addr.tourism ||
    addr.building ||
    extras.amenity ||
    (payload.type === 'amenity' || payload.type === 'parking' ? payload.name : null) ||
    null;
  const locality =
    addr.neighbourhood ||
    addr.suburb ||
    addr.village ||
    addr.hamlet ||
    addr.town ||
    addr.city_district ||
    addr.city ||
    addr.municipality ||
    null;
  const region = addr.county || addr.state || addr.region || null;
  const codes = pickRoadCodes(extras.ref || payload.namedetails?.ref);
  const code = codes[0] || null;

  const placeName =
    (amenity && String(amenity).trim()) ||
    (payload.name && String(payload.name).trim()) ||
    (road && String(road).trim()) ||
    (locality && String(locality).trim()) ||
    null;

  const detailParts = [];
  if (road && placeName && road !== placeName) detailParts.push(road);
  if (code) detailParts.push(code);
  if (locality && locality !== placeName && locality !== road) detailParts.push(locality);
  if (region && region !== locality) detailParts.push(region);
  const placeDetail = detailParts.filter(Boolean).join(' · ') || null;

  const label = formatRoadLabel({
    name: placeName || road || locality,
    code,
    codes,
  });
  if (!label && !placeName && !placeDetail) return null;

  return {
    label: label || placeName || placeDetail,
    placeName: placeName || null,
    placeDetail,
    road: road || null,
    locality: locality || null,
    amenity: amenity || null,
    code,
    codes,
    displayName: payload.display_name || null,
  };
}

async function fetchNominatimReverse(lat, lng, { signal, zoom = 17 } = {}) {
  const url = new URL('https://nominatim.openstreetmap.org/reverse');
  url.searchParams.set('format', 'jsonv2');
  url.searchParams.set('lat', String(lat));
  url.searchParams.set('lon', String(lng));
  url.searchParams.set('zoom', String(zoom));
  url.searchParams.set('addressdetails', '1');
  url.searchParams.set('extratags', '1');
  url.searchParams.set('namedetails', '1');
  url.searchParams.set('accept-language', 'el');

  const res = await fetch(url.toString(), {
    signal,
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) return null;
  return res.json();
}

/**
 * @param {number} lat
 * @param {number} lng
 * @param {{ signal?: AbortSignal }} [opts]
 * @returns {Promise<{ label: string, name: string|null, code: string|null, displayName: string|null } | null>}
 */
export async function reverseGeocodeRoad(lat, lng, { signal } = {}) {
  const la = Number(lat);
  const ln = Number(lng);
  if (!Number.isFinite(la) || !Number.isFinite(ln)) return null;

  const key = `road:${cellKey(la, ln)}`;
  if (cache.has(key)) return cache.get(key);

  try {
    const data = await fetchNominatimReverse(la, ln, { signal, zoom: 17 });
    const parsed = parseNominatim(data);
    return remember(key, parsed);
  } catch (err) {
    if (err?.name === 'AbortError') return null;
    remember(key, null);
    return null;
  }
}

/**
 * Place / parking context for a GPS stop (village, road, amenity).
 */
export async function reverseGeocodePlace(lat, lng, { signal } = {}) {
  const la = Number(lat);
  const ln = Number(lng);
  if (!Number.isFinite(la) || !Number.isFinite(ln)) return null;

  const key = `place:${cellKey(la, ln)}`;
  if (cache.has(key)) return cache.get(key);

  try {
    let data = await fetchNominatimReverse(la, ln, { signal, zoom: 18 });
    let parsed = parseNominatimPlace(data);
    if (!parsed?.placeName && !parsed?.locality) {
      data = await fetchNominatimReverse(la, ln, { signal, zoom: 16 });
      parsed = parseNominatimPlace(data) || parsed;
    }
    return remember(key, parsed);
  } catch (err) {
    if (err?.name === 'AbortError') return null;
    remember(key, null);
    return null;
  }
}
