import { resolveSiteAssetUrl } from '../../services/siteAppearanceApi.js';
import {
  resolveFleetVehicleKind,
  resolveFleetVehiclePhotoUrl,
} from './fleetVehicleDetails.js';

/** Leaflet divIcon markup: uploaded photo or category silhouette. */
export function fleetVehicleThumbHtml(vehicle, { escapeAttr, size = 52 } = {}) {
  const photo = resolveSiteAssetUrl(resolveFleetVehiclePhotoUrl(vehicle));
  const kind = resolveFleetVehicleKind(vehicle);
  if (photo) {
    return `<img src="${escapeAttr(photo)}" alt="" decoding="async" loading="eager" />`;
  }
  const label = kind === 'BUS' || kind === 'MINIBUS' ? 'bus' : kind === 'VAN' ? 'van' : 'car';
  return `<span class="fleet-apple-bus-pin__silhouette fleet-apple-bus-pin__silhouette--${label}" style="width:${size}px;height:${size}px" aria-hidden="true"></span>`;
}
