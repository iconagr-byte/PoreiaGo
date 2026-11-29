import { useEffect, useRef, useState } from 'react';

/** @deprecated kept for callers — motion is now continuous dead reckoning. */
export const DEFAULT_ANIM_MS = 1200;
/** @deprecated kept for callers — coast is continuous while speed > 0. */
export const DEFAULT_COAST_MS = 5000;

/** How fast display catches the predicted GPS attractor (half-life). */
export const POSITION_TAU_MS = 450;
/** How fast heading turns toward the latest GPS bearing (half-life). */
export const HEADING_TAU_MS = 280;
/** How fast displayed speed tracks GPS speed (half-life). */
export const SPEED_TAU_MS = 350;
/** Snap instantly when the new fix is this far from the pin (tunnel / cold start). */
export const SNAP_METERS = 120;
/**
 * Dead-reckon only above this speed. Parked Teltonika/phone GPS often reports
 * 3–7 km/h of noise — below that the pin must stay put (no looping).
 */
export const DR_MIN_KMH = 8;
/** Treat as parked when GPS speed is under this (clamp display + freeze pin). */
export const STATIONARY_MAX_KMH = 8;
/** Ignore GPS micro-jumps under this distance while parked. */
export const STATIONARY_HOLD_M = 15;

const NEAR_DEG = 0.00002;
const EARTH_R_M = 6371000;

/**
 * Move lat/lng along GPS heading (degrees clockwise from north) by speed×time.
 * `damp` < 1 softens coast so a late GPS fix does not overshoot hard.
 */
export function offsetLatLngByMotion(lat, lng, headingDeg, speedKmh, dtSec, damp = 1) {
  const kmh = Number(speedKmh) || 0;
  const heading = Number(headingDeg);
  const dt = Number(dtSec) || 0;
  if (!(kmh >= DR_MIN_KMH) || !Number.isFinite(heading) || !(dt > 0)) {
    return { lat: Number(lat), lng: Number(lng) };
  }
  const meters = ((kmh * 1000) / 3600) * dt * damp;
  const rad = (heading * Math.PI) / 180;
  const dLat = (meters * Math.cos(rad)) / 111320;
  const cosLat = Math.cos((Number(lat) * Math.PI) / 180);
  const metersPerDegLng = 111320 * Math.max(0.2, Math.abs(cosLat) || 0.2);
  const dLng = (meters * Math.sin(rad)) / metersPerDegLng;
  return { lat: Number(lat) + dLat, lng: Number(lng) + dLng };
}

export function lerpAngleDeg(from, to, t) {
  const a = Number(from);
  const b = Number(to);
  const x = Math.min(1, Math.max(0, Number(t) || 0));
  if (!Number.isFinite(a) && Number.isFinite(b)) return ((b % 360) + 360) % 360;
  if (!Number.isFinite(b)) return Number.isFinite(a) ? ((a % 360) + 360) % 360 : 0;
  const diff = ((((b - a) % 360) + 540) % 360) - 180;
  return ((a + diff * x) % 360 + 360) % 360;
}

export function expSmoothAlpha(dtMs, tauMs) {
  const dt = Math.max(0, Number(dtMs) || 0);
  const tau = Math.max(1, Number(tauMs) || 1);
  return 1 - Math.exp(-dt / tau);
}

function haversineMeters(lat1, lng1, lat2, lng2) {
  const toRad = (d) => (Number(d) * Math.PI) / 180;
  const φ1 = toRad(lat1);
  const φ2 = toRad(lat2);
  const Δφ = toRad(lat2 - lat1);
  const Δλ = toRad(lng2 - lng1);
  const a =
    Math.sin(Δφ / 2) ** 2 + Math.cos(φ1) * Math.cos(φ2) * Math.sin(Δλ / 2) ** 2;
  return 2 * EARTH_R_M * Math.asin(Math.min(1, Math.sqrt(a)));
}

function coordsNear(aLat, aLng, bLat, bLng) {
  return (
    Number.isFinite(aLat) &&
    Number.isFinite(aLng) &&
    Number.isFinite(bLat) &&
    Number.isFinite(bLng) &&
    Math.abs(aLat - bLat) < NEAR_DEG &&
    Math.abs(aLng - bLng) < NEAR_DEG
  );
}

function vehicleKey(v) {
  return String(v?.id || v?.vehicle_id || v?.bus_plate || '');
}

export function isStationarySpeed(kmh) {
  return !(Number(kmh) >= STATIONARY_MAX_KMH);
}

/**
 * Advance one vehicle one frame: dead reckon + soft pull toward predicted GPS.
 * Attract point = last fix extrapolated with current speed/heading so DR and
 * correction never fight (Waze-style — no ease-out hitch).
 * While parked (GPS noise < STATIONARY_MAX_KMH): freeze — no DR, no attract wander.
 */
export function stepVehicleMotion(st, now, opts = {}) {
  const positionTau = opts.positionTauMs ?? POSITION_TAU_MS;
  const headingTau = opts.headingTauMs ?? HEADING_TAU_MS;
  const speedTau = opts.speedTauMs ?? SPEED_TAU_MS;
  const last = Number.isFinite(st.lastTick) ? st.lastTick : now;
  const dtMs = Math.min(100, Math.max(0, now - last));
  const dtSec = dtMs / 1000;

  let lat = Number(st.lat);
  let lng = Number(st.lng);
  let heading = Number.isFinite(st.heading) ? Number(st.heading) : Number(st.headingTarget);
  let speed = Number.isFinite(st.speed) ? Number(st.speed) : Number(st.speedTarget) || 0;
  const headingTarget = Number.isFinite(st.headingTarget) ? Number(st.headingTarget) : heading;
  const rawSpeedTarget = Number.isFinite(st.speedTarget) ? Number(st.speedTarget) : speed;
  const parked = isStationarySpeed(rawSpeedTarget) && isStationarySpeed(speed);
  const speedTarget = parked ? 0 : rawSpeedTarget;

  if (dtMs > 0) {
    if (parked) {
      // Hold the last stable fix — GPS jitter must not walk the pin in a loop.
      const holdLat = Number(st.targetLat);
      const holdLng = Number(st.targetLng);
      if (Number.isFinite(holdLat) && Number.isFinite(holdLng)) {
        lat = holdLat;
        lng = holdLng;
      }
      speed = speed + (0 - speed) * expSmoothAlpha(dtMs, speedTau);
      if (speed < 0.25) speed = 0;
    } else {
      heading = lerpAngleDeg(heading, headingTarget, expSmoothAlpha(dtMs, headingTau));
      speed = speed + (speedTarget - speed) * expSmoothAlpha(dtMs, speedTau);

      // 1) Constant-speed dead reckoning
      const moved = offsetLatLngByMotion(lat, lng, heading, speed, dtSec, 1);
      lat = moved.lat;
      lng = moved.lng;

      // 2) Soft correct toward predicted last-fix (keeps motion continuous)
      const fixAgeSec = Math.max(0, (now - (st.fixTick || now)) / 1000);
      const attract = offsetLatLngByMotion(
        st.targetLat,
        st.targetLng,
        headingTarget,
        speedTarget,
        fixAgeSec,
        1,
      );
      const posA = expSmoothAlpha(dtMs, positionTau);
      lat = lat + (attract.lat - lat) * posA;
      lng = lng + (attract.lng - lng) * posA;
    }
  }

  return {
    ...st,
    lat,
    lng,
    heading,
    speed,
    heading_deg: heading,
    speed_kmh: speed,
    speed: speed,
    lastTick: now,
  };
}

/**
 * Waze-style pin motion: continuous dead reckoning + soft GPS correction +
 * smooth heading. No ease-out / coast restart hitch between polls.
 */
export function useAnimatedFleetVehicles(
  vehicles,
  _animMs = DEFAULT_ANIM_MS,
  _coastMs = DEFAULT_COAST_MS,
) {
  const [display, setDisplay] = useState([]);
  const stateRef = useRef(new Map());

  useEffect(() => {
    const now = performance.now();
    const nextIds = new Set();
    const list = Array.isArray(vehicles) ? vehicles : [];

    for (const v of list) {
      const id = vehicleKey(v);
      if (!id) continue;
      nextIds.add(id);
      const targetLat = Number(v.targetLat ?? v.lat);
      const targetLng = Number(v.targetLng ?? v.lng);
      if (!Number.isFinite(targetLat) || !Number.isFinite(targetLng)) continue;

      const prev = stateRef.current.get(id);
      const headingIn = Number(v.heading ?? v.heading_deg);
      const rawSpeedIn = Number(v.speed ?? v.speed_kmh ?? 0);
      const speedIn = Number.isFinite(rawSpeedIn)
        ? isStationarySpeed(rawSpeedIn)
          ? 0
          : rawSpeedIn
        : 0;

      if (!prev) {
        const heading = Number.isFinite(headingIn) ? headingIn : 0;
        stateRef.current.set(id, {
          ...v,
          id,
          targetLat,
          targetLng,
          heading,
          headingTarget: heading,
          speed: speedIn,
          speedTarget: speedIn,
          speed_kmh: speedIn,
          lat: targetLat,
          lng: targetLng,
          fixTick: now,
          lastTick: now,
        });
        continue;
      }

      // Advance to "now" before applying a new fix so we never rewind.
      const cur = stepVehicleMotion(prev, now);
      const jumpFromHold = haversineMeters(prev.targetLat, prev.targetLng, targetLat, targetLng);
      const parkedFix = isStationarySpeed(speedIn) && isStationarySpeed(cur.speedTarget);
      // Parked GPS wanders a few meters — keep the held pin so the bus does not loop.
      const holdJitter = parkedFix && jumpFromHold < STATIONARY_HOLD_M;
      const nextTargetLat = holdJitter ? prev.targetLat : targetLat;
      const nextTargetLng = holdJitter ? prev.targetLng : targetLng;
      const targetMoved = !coordsNear(prev.targetLat, prev.targetLng, nextTargetLat, nextTargetLng);
      const headingTarget = holdJitter
        ? cur.headingTarget
        : Number.isFinite(headingIn)
          ? headingIn
          : cur.headingTarget;
      const speedTarget = Number.isFinite(speedIn) ? speedIn : cur.speedTarget;

      let lat = cur.lat;
      let lng = cur.lng;
      let heading = cur.heading;
      let speed = cur.speed;
      let fixTick = cur.fixTick;

      if (holdJitter) {
        lat = prev.targetLat;
        lng = prev.targetLng;
        speed = 0;
      } else if (targetMoved) {
        const jumpM = haversineMeters(cur.lat, cur.lng, nextTargetLat, nextTargetLng);
        if (jumpM >= SNAP_METERS) {
          lat = nextTargetLat;
          lng = nextTargetLng;
          heading = Number.isFinite(headingTarget) ? headingTarget : heading;
          speed = Number.isFinite(speedTarget) ? speedTarget : speed;
        }
        fixTick = now;
      }

      stateRef.current.set(id, {
        ...cur,
        ...v,
        id,
        targetLat: nextTargetLat,
        targetLng: nextTargetLng,
        lat,
        lng,
        heading,
        headingTarget: Number.isFinite(headingTarget) ? headingTarget : cur.headingTarget,
        speed,
        speedTarget: Number.isFinite(speedTarget) ? speedTarget : cur.speedTarget,
        speed_kmh: speed,
        fixTick,
        lastTick: now,
      });
    }

    for (const id of [...stateRef.current.keys()]) {
      if (!nextIds.has(id)) stateRef.current.delete(id);
    }
  }, [vehicles]);

  useEffect(() => {
    let raf = 0;
    const tick = (now) => {
      const out = [];
      for (const [id, st] of stateRef.current.entries()) {
        const next = stepVehicleMotion(st, now);
        stateRef.current.set(id, next);
        out.push(next);
      }
      setDisplay(out);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  return display;
}
