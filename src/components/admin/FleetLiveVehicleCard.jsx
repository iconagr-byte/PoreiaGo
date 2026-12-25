import FleetVehicleThumb from './FleetVehicleThumb.jsx';
import {
  formatSpeedKmh,
  formatUpdatedAgo,
  resolveFleetVehicleModel,
} from '../../lib/admin/fleetVehicleDetails.js';
import { resolveFleetGpsSources } from '../../lib/admin/fleetGpsSourceBadge.js';

function isMoving(vehicle) {
  return Number(vehicle?.speed ?? vehicle?.speed_kmh ?? 0) >= 8;
}

function gpsBadgeLabel(sources) {
  if (sources.length > 1) return 'Dual GPS';
  if (sources[0] === 'teltonika') return 'Teltonika';
  if (sources[0] === 'app') return 'App';
  return '';
}

function personLabel(vehicle) {
  if (vehicle?.is_rental) {
    return vehicle.rental_client_name || '';
  }
  const name = String(vehicle?.driver_name || '').trim();
  if (!name || name === '—' || name === 'Tracker') return '';
  return name;
}

export default function FleetLiveVehicleCard({ vehicle, active, onSelect, onOpenHistory }) {
  const moving = isMoving(vehicle);
  const speed = formatSpeedKmh(vehicle);
  const plate = String(vehicle?.bus_plate || vehicle?.vehicle_code || '—').toUpperCase();
  const model = resolveFleetVehicleModel(vehicle);
  const person = personLabel(vehicle);
  const sources = resolveFleetGpsSources(vehicle);
  const gps = gpsBadgeLabel(sources);
  const ago = formatUpdatedAgo(vehicle?.timestamp || vehicle?.updated_at) || 'live';
  const title = model || (vehicle?.is_rental ? 'Όχημα ενοικίασης' : vehicle?.driver_name) || plate;

  return (
    <button
      type="button"
      onClick={onSelect}
      onDoubleClick={onOpenHistory}
      title="Διπλό κλικ: ιστορικό διαδρομής"
      className={`fleet-apple-vehicle-btn fleet-live-vehicle-card ${active ? 'is-active' : ''}`}
    >
      <FleetVehicleThumb vehicle={vehicle} />
      <span className="fleet-live-vehicle-card__body">
        <span className="fleet-live-vehicle-card__title-row">
          <span className="fleet-live-vehicle-card__model">{title}</span>
          <span className="fleet-live-vehicle-card__plate">{plate}</span>
        </span>
        {person ? <span className="fleet-live-vehicle-card__person">{person}</span> : null}
        <span className="fleet-live-vehicle-card__chips">
          <span
            className={`fleet-live-status-chip ${moving ? 'is-moving' : 'is-idle'}`}
          >
            <span className="fleet-live-status-chip__dot" aria-hidden="true" />
            {moving ? 'Σε κίνηση' : 'Στάση'}
          </span>
          <span className="fleet-live-meta-chip">{speed} km/h</span>
          {gps ? <span className="fleet-live-meta-chip fleet-live-meta-chip--gps">{gps}</span> : null}
          <span className="fleet-live-meta-chip fleet-live-meta-chip--time">{ago}</span>
        </span>
      </span>
    </button>
  );
}
