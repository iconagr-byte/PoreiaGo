import { useState } from 'react';
import { resolveSiteAssetUrl } from '../../services/siteAppearanceApi.js';
import {
  resolveFleetVehicleKind,
  resolveFleetVehiclePhotoUrl,
} from '../../lib/admin/fleetVehicleDetails.js';

function Silhouette({ kind }) {
  if (kind === 'BUS' || kind === 'MINIBUS') {
    return (
      <svg viewBox="0 0 88 56" className="fleet-vehicle-thumb__svg" aria-hidden="true">
        <rect x="8" y="12" width="72" height="30" rx="8" fill="currentColor" opacity="0.18" />
        <rect x="12" y="16" width="18" height="12" rx="3" fill="currentColor" opacity="0.55" />
        <rect x="34" y="16" width="18" height="12" rx="3" fill="currentColor" opacity="0.55" />
        <rect x="56" y="16" width="18" height="12" rx="3" fill="currentColor" opacity="0.55" />
        <circle cx="24" cy="44" r="6" fill="currentColor" />
        <circle cx="64" cy="44" r="6" fill="currentColor" />
        <rect x="70" y="24" width="8" height="8" rx="2" fill="currentColor" opacity="0.7" />
      </svg>
    );
  }
  if (kind === 'VAN') {
    return (
      <svg viewBox="0 0 88 56" className="fleet-vehicle-thumb__svg" aria-hidden="true">
        <path
          d="M10 34c0-8 4-16 12-18h28c8 0 16 6 20 14l6 4v8H10v-8z"
          fill="currentColor"
          opacity="0.2"
        />
        <rect x="16" y="20" width="16" height="10" rx="2" fill="currentColor" opacity="0.55" />
        <rect x="36" y="20" width="18" height="10" rx="2" fill="currentColor" opacity="0.55" />
        <circle cx="26" cy="44" r="6" fill="currentColor" />
        <circle cx="64" cy="44" r="6" fill="currentColor" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 88 56" className="fleet-vehicle-thumb__svg" aria-hidden="true">
      <path
        d="M12 34c2-8 10-14 22-16h16c10 1 18 7 22 14l6 3v7H10v-6l2-2z"
        fill="currentColor"
        opacity="0.2"
      />
      <path d="M30 20h18l8 10H24l6-10z" fill="currentColor" opacity="0.5" />
      <circle cx="26" cy="43" r="6" fill="currentColor" />
      <circle cx="64" cy="43" r="6" fill="currentColor" />
    </svg>
  );
}

/** Crisp vehicle photo, or a category silhouette when no upload exists. */
export default function FleetVehicleThumb({
  vehicle,
  className = '',
  width = 82,
  height = 58,
  live = true,
}) {
  const photo = resolveSiteAssetUrl(resolveFleetVehiclePhotoUrl(vehicle));
  const kind = resolveFleetVehicleKind(vehicle);
  const [broken, setBroken] = useState(false);
  const showPhoto = Boolean(photo) && !broken;

  return (
    <span
      className={`fleet-vehicle-thumb ${className}`.trim()}
      style={{ width, height }}
    >
      {showPhoto ? (
        <img
          src={photo}
          alt=""
          width={width}
          height={height}
          decoding="async"
          loading="lazy"
          onError={() => setBroken(true)}
        />
      ) : (
        <span className={`fleet-vehicle-thumb__fallback fleet-vehicle-thumb__fallback--${kind.toLowerCase()}`}>
          <Silhouette kind={kind} />
        </span>
      )}
      {live ? <span className="fleet-vehicle-thumb__live" aria-hidden="true" /> : null}
    </span>
  );
}
