import { useEffect, useRef, useState } from 'react';
import {
  haversineMeters,
  lngLatInPaddedBounds,
  pickFollowTarget,
  shouldPanToFollowTarget,
} from '../lib/admin/fleetMapFollow.js';
import { resolveFleetFitMaxZoom, resolveFleetFitPadding } from '../lib/admin/fleetMapFit.js';

/**
 * Continuous camera follow for the live fleet map.
 * - Pin-set / «Κέντρο στόλου» uses fly/fit from `sourceVehicles` (~poll cadence).
 * - Single tracked pin: RAF locks the camera to `displayVehicles` (same glide as the marker).
 *
 * `adapter` (Leaflet / Mapbox):
 *   getMapCenter(map) -> { lat, lng }
 *   getBoundsBox(map) -> { west, south, east, north } | null
 *   getZoom(map) -> number | undefined
 *   jumpTo(map, lat, lng) -> void
 *   flyToOne(map, lat, lng, zoom) -> void
 *   fitMany(map, pts, { pad, maxZoom, durationMs }) -> void
 */
export function useLiveFleetFollowCamera({
  map,
  displayVehicles,
  sourceVehicles,
  followId = null,
  fitNonce = 0,
  /** Pause RAF lock while a tall pin popup is open (otherwise it clips at the top). */
  paused = false,
  adapter,
}) {
  const programmaticRef = useRef(false);
  const draggingRef = useRef(false);
  const fittingRef = useRef(false);
  const fittedIdsRef = useRef('');
  const lastNonceRef = useRef(fitNonce);
  const displayRef = useRef(displayVehicles);
  const followIdRef = useRef(followId);
  const pausedRef = useRef(paused);
  const [recapture, setRecapture] = useState(0);

  displayRef.current = displayVehicles;
  followIdRef.current = followId;
  pausedRef.current = paused;

  useEffect(() => {
    if (!map || !adapter) return undefined;
    const onDragStart = () => {
      if (programmaticRef.current || fittingRef.current) return;
      draggingRef.current = true;
    };
    const onDragEnd = () => {
      draggingRef.current = false;
      setRecapture((n) => n + 1);
    };
    const onMoveEnd = () => {
      programmaticRef.current = false;
      fittingRef.current = false;
    };
    map.on('dragstart', onDragStart);
    map.on('dragend', onDragEnd);
    map.on('moveend', onMoveEnd);
    return () => {
      map.off('dragstart', onDragStart);
      map.off('dragend', onDragEnd);
      map.off('moveend', onMoveEnd);
    };
  }, [map, adapter]);

  // Initial / pin-set / «Κέντρο στόλου» + multi-pin recapture on source ticks.
  useEffect(() => {
    if (!map || !adapter || paused) return;
    const pts = (sourceVehicles || []).filter(
      (v) => Number.isFinite(Number(v?.lat)) && Number.isFinite(Number(v?.lng)),
    );
    if (!pts.length) return;
    const ids = pts
      .map((v) => v.id || v.vehicle_id || `${v.lat},${v.lng}`)
      .sort()
      .join('|');
    const force = fitNonce !== lastNonceRef.current;
    const pinSetChanged = ids !== fittedIdsRef.current;

    if (force || pinSetChanged) {
      lastNonceRef.current = fitNonce;
      fittedIdsRef.current = ids;
      const count = pts.length;
      const maxZoom = resolveFleetFitMaxZoom(count);
      const pad = resolveFleetFitPadding(count);
      programmaticRef.current = true;
      fittingRef.current = true;
      if (count === 1) {
        adapter.flyToOne(map, Number(pts[0].lat), Number(pts[0].lng), maxZoom);
        return;
      }
      adapter.fitMany(map, pts, { pad, maxZoom, durationMs: 700 });
      return;
    }

    // Multi-pin without a follow target: keep everyone in view on poll updates.
    const fleetPts = pts.filter((v) => !String(v.id || '').startsWith('sos-'));
    if (pickFollowTarget(fleetPts, followId)) return;
    if (draggingRef.current || fleetPts.length < 2) return;
    const box = adapter.getBoundsBox(map);
    const left = fleetPts.some((p) => !lngLatInPaddedBounds(p.lng, p.lat, box, 0.1));
    if (!left) return;
    const pad = resolveFleetFitPadding(fleetPts.length);
    programmaticRef.current = true;
    adapter.fitMany(map, fleetPts, {
      pad,
      maxZoom: adapter.getZoom?.(map),
      durationMs: 600,
    });
  }, [map, adapter, fitNonce, sourceVehicles, followId, recapture]);

  // After closing a popup, re-lock the pin to center.
  useEffect(() => {
    if (!paused) setRecapture((n) => n + 1);
  }, [paused]);

  // Continuous follow — lock camera to the animated pin every frame.
  useEffect(() => {
    if (!map || !adapter) return undefined;
    let raf = 0;
    const tick = () => {
      if (!fittingRef.current && !draggingRef.current && !pausedRef.current) {
        const pts = (displayRef.current || []).filter(
          (v) =>
            Number.isFinite(Number(v?.lat)) &&
            Number.isFinite(Number(v?.lng)) &&
            !String(v?.id || '').startsWith('sos-'),
        );
        const follow = pickFollowTarget(pts, followIdRef.current);
        if (follow) {
          const center = adapter.getMapCenter(map);
          const dist = haversineMeters(center.lat, center.lng, follow.lat, follow.lng);
          const pinInView = lngLatInPaddedBounds(
            follow.lng,
            follow.lat,
            adapter.getBoundsBox(map),
            0.1,
          );
          if (
            shouldPanToFollowTarget({
              speedKmh: follow.speed ?? follow.speed_kmh,
              distanceFromCenterM: dist,
              pinInView,
              dragging: false,
            })
          ) {
            programmaticRef.current = true;
            adapter.jumpTo(map, Number(follow.lat), Number(follow.lng));
          }
        }
      }
      raf = requestAnimationFrame(tick);
      return raf;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [map, adapter, recapture]);
}
