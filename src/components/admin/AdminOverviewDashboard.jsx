import { useMemo } from 'react';
import DashboardKpiCard from './DashboardKpiCard.jsx';
import DriverChatDashboardWidget from './DriverChatDashboardWidget.jsx';
import OfficeSetupChecklist from './OfficeSetupChecklist.jsx';
import OfficeWalletShareCard from './OfficeWalletShareCard.jsx';
import FiscalMarkCell from './FiscalMarkCell.jsx';
import { canRecordCashPayment } from '../../lib/bookingDisplay.js';
import { avatarColorClass } from '../../lib/admin/avatarColors.js';
import {
  bookingDisplayAmount,
  bookingStatusTone,
  dashboardDateLabel,
  dashboardGreeting,
  formatTripClock,
  formatTripDayLabel,
  listDashboardAgenda,
  listRecentBookings,
} from '../../lib/admin/dashboardAgenda.js';

function vehicleStatus(vehicle) {
  if (vehicle?.service_status === 'Urgent') return { label: 'Σε service', tone: 'urgent' };
  if (vehicle?.service_status === 'Warning') return { label: 'Προειδοποίηση', tone: 'warn' };
  return { label: 'Ενεργό', tone: 'ok' };
}

function vehicleName(vehicle) {
  return `${vehicle?.make || ''} ${vehicle?.model || ''}`.trim() || 'Όχημα';
}

/**
 * Office overview — morning operations board for buses (and rent-only offices).
 */
export default function AdminOverviewDashboard({
  rentOnly = false,
  rentMenuVisible = false,
  rentSummary = null,
  dashboardKpis,
  trips = [],
  bookings = [],
  fleetVehicles = [],
  showOfficeSetup = true,
  onOpenTab,
  onOpenBookings,
  onOpenBooking,
  onNewTrip,
  onNewVehicle,
  onOpenTrip,
  onOpenRentDesk,
  onOpenCustomers,
  onOpenDomain,
  onOpenPayments,
  onRecordCash,
  resolveCustomerName,
}) {
  const now = useMemo(() => new Date(), []);
  const agenda = useMemo(() => listDashboardAgenda(trips, { now, limit: 6 }), [trips, now]);
  const recent = useMemo(() => listRecentBookings(bookings, 6), [bookings]);
  const greeting = dashboardGreeting(now);
  const dateLabel = dashboardDateLabel(now);

  if (rentOnly) {
    return (
      <div className="dash-apple-shell pb-2">
        <header className="dash-apple-header">
          <div>
            <p className="dash-apple-kicker">{dateLabel}</p>
            <h2 className="dash-apple-title">{greeting}</h2>
            <p className="dash-apple-subtitle">Ενοικιάσεις · στόλος, κρατήσεις και check-in</p>
          </div>
          <div className="dash-apple-actions">
            <button type="button" onClick={onOpenRentDesk} className="dash-apple-btn dash-apple-btn--primary">
              <span className="material-symbols-outlined">car_rental</span>
              Desk ενοικιάσεων
            </button>
            <button
              type="button"
              onClick={() => onOpenTab('fleet_live_map')}
              className="dash-apple-btn dash-apple-btn--ghost"
            >
              <span className="material-symbols-outlined">map</span>
              Ζωντανός χάρτης
            </button>
            <button type="button" onClick={onOpenCustomers} className="dash-apple-btn dash-apple-btn--ghost">
              <span className="material-symbols-outlined">group</span>
              Πελάτες
            </button>
          </div>
        </header>

        {!showOfficeSetup ? (
          <OfficeSetupChecklist
            rentEnabled
            fleetCount={Array.isArray(fleetVehicles) ? fleetVehicles.length : 0}
            onOpenDomain={onOpenDomain}
            onOpenPayments={onOpenPayments}
            onOpenAppearance={onOpenDomain}
            onOpenFleet={onOpenRentDesk}
          />
        ) : null}

        <div className="dash-apple-kpi-grid">
          <DashboardKpiCard
            label="Οχήματα"
            value={rentSummary?.vehicles_total ?? '—'}
            icon="directions_car"
            tone="teal"
            onClick={onOpenRentDesk}
          />
          <DashboardKpiCard
            label="Διαθέσιμα"
            value={rentSummary?.available ?? '—'}
            icon="check_circle"
            tone="emerald"
            onClick={onOpenRentDesk}
          />
          <DashboardKpiCard
            label="Σε ενοικίαση"
            value={rentSummary?.rented ?? '—'}
            icon="key"
            tone="sky"
            onClick={onOpenRentDesk}
          />
          <DashboardKpiCard
            label="Ενεργές κρατήσεις"
            value={rentSummary?.active_bookings ?? '—'}
            icon="event"
            tone="amber"
            onClick={onOpenRentDesk}
          />
        </div>

        <div className="dash-apple-ops">
          <section className="dash-apple-panel">
            <div className="dash-apple-panel__head">
              <div>
                <h3 className="dash-apple-panel__title">Γρήγορες ενέργειες</h3>
                <p className="dash-apple-panel__meta">Desk, χάρτης και πελάτες</p>
              </div>
            </div>
            <div className="dash-apple-quickgrid">
              <button type="button" onClick={onOpenRentDesk} className="dash-apple-quick">
                <span className="material-symbols-outlined">car_rental</span>
                <span>
                  <strong>Desk ενοικιάσεων</strong>
                  <em>Κρατήσεις και check-in</em>
                </span>
              </button>
              <button type="button" onClick={() => onOpenTab('fleet_live_map')} className="dash-apple-quick">
                <span className="material-symbols-outlined">map</span>
                <span>
                  <strong>Ζωντανός χάρτης</strong>
                  <em>Θέση οχημάτων</em>
                </span>
              </button>
              <button type="button" onClick={onOpenCustomers} className="dash-apple-quick">
                <span className="material-symbols-outlined">group</span>
                <span>
                  <strong>Πελάτες</strong>
                  <em>Λογαριασμοί γραφείου</em>
                </span>
              </button>
            </div>
          </section>
          <OfficeWalletShareCard compact />
        </div>
      </div>
    );
  }

  return (
    <div className="dash-apple-shell pb-2">
      <header className="dash-apple-header">
        <div>
          <p className="dash-apple-kicker">{dateLabel}</p>
          <h2 className="dash-apple-title">{greeting}</h2>
          <p className="dash-apple-subtitle">Επισκόπηση λειτουργίας · έσοδα, στόλος και αναχωρήσεις</p>
        </div>
        <div className="dash-apple-actions">
          <button type="button" onClick={onNewTrip} className="dash-apple-btn dash-apple-btn--primary">
            <span className="material-symbols-outlined">add</span>
            Νέα εκδρομή
          </button>
          <button type="button" onClick={onOpenBookings} className="dash-apple-btn dash-apple-btn--ghost">
            <span className="material-symbols-outlined">confirmation_number</span>
            Κρατήσεις
          </button>
          <button
            type="button"
            onClick={() => onOpenTab('fleet_live_map')}
            className="dash-apple-btn dash-apple-btn--ghost"
          >
            <span className="material-symbols-outlined">map</span>
            Χάρτης
          </button>
          {rentMenuVisible ? (
            <button type="button" onClick={onOpenRentDesk} className="dash-apple-btn dash-apple-btn--ghost">
              <span className="material-symbols-outlined">car_rental</span>
              Ενοικιάσεις
            </button>
          ) : null}
        </div>
      </header>

      {!showOfficeSetup ? (
        <OfficeSetupChecklist
          rentEnabled={false}
          fleetCount={Array.isArray(fleetVehicles) ? fleetVehicles.length : 0}
          onOpenDomain={onOpenDomain}
          onOpenPayments={onOpenPayments}
          onOpenAppearance={onOpenDomain}
          onOpenFleet={() => onOpenTab('fleet')}
        />
      ) : null}

      <div className="dash-apple-kpi-grid">
        <DashboardKpiCard
          label="Συνολικά έσοδα"
          value={dashboardKpis.totalRevenue}
          icon="payments"
          tone="emerald"
          hint={
            dashboardKpis.bookingCount
              ? `${dashboardKpis.bookingCount} ${dashboardKpis.bookingCount === 1 ? 'κράτηση' : 'κρατήσεις'}`
              : 'Χωρίς κρατήσεις ακόμα'
          }
          onClick={onOpenBookings}
        />
        <DashboardKpiCard
          label="Ενεργές κρατήσεις"
          value={dashboardKpis.activeBookings}
          icon="confirmation_number"
          tone="sky"
          hint="Ενεργές αυτή τη στιγμή"
          onClick={onOpenBookings}
        />
        <DashboardKpiCard
          label="Στόλος ενεργός"
          value={dashboardKpis.fleetStatus}
          icon="directions_bus"
          tone="slate"
          hint={
            dashboardKpis.fleetTotal
              ? `${dashboardKpis.fleetActive} από ${dashboardKpis.fleetTotal} οχήματα`
              : 'Χωρίς οχήματα στον στόλο'
          }
          progress={
            dashboardKpis.fleetTotal
              ? dashboardKpis.fleetActive / dashboardKpis.fleetTotal
              : undefined
          }
          onClick={() => onOpenTab('fleet')}
        />
        <DashboardKpiCard
          label="Αναχωρήσεις σήμερα"
          value={dashboardKpis.todayDepartures}
          icon="schedule"
          tone="amber"
          hint={dashboardKpis.todayDepartures ? 'Σημερινά δρομολόγια' : 'Καμία αναχώρηση σήμερα'}
          onClick={() => onOpenTab('routes')}
        />
      </div>

      <div className="dash-apple-ops">
        <section className="dash-apple-panel">
          <div className="dash-apple-panel__head">
            <div>
              <h3 className="dash-apple-panel__title">
                {agenda.mode === 'today' ? 'Σημερινές αναχωρήσεις' : 'Επόμενες αναχωρήσεις'}
              </h3>
              <p className="dash-apple-panel__meta">
                {agenda.trips.length
                  ? `${agenda.trips.length} ${agenda.trips.length === 1 ? 'δρομολόγιο' : 'δρομολόγια'}`
                  : 'Δεν υπάρχουν προγραμματισμένες εκδρομές'}
              </p>
            </div>
            <button type="button" onClick={() => onOpenTab('routes')} className="dash-apple-link">
              Εκδρομές
              <span aria-hidden>→</span>
            </button>
          </div>
          {agenda.trips.length === 0 ? (
            <div className="dash-apple-empty dash-apple-empty--compact">
              <span className="material-symbols-outlined">directions_bus</span>
              <div>
                <p className="dash-apple-empty__title">Καμία αναχώρηση στο πρόγραμμα</p>
                <p className="dash-apple-empty__meta">Πρόσθεσε εκδρομή για να εμφανιστεί εδώ.</p>
              </div>
              <button type="button" onClick={onNewTrip} className="dash-apple-btn dash-apple-btn--primary">
                <span className="material-symbols-outlined">add</span>
                Νέα εκδρομή
              </button>
            </div>
          ) : (
            <ul className="dash-apple-agenda">
              {agenda.trips.map((trip) => (
                <li key={trip.id}>
                  <button
                    type="button"
                    className="dash-apple-agenda__row"
                    onClick={() => onOpenTrip(trip)}
                  >
                    <span className="dash-apple-agenda__time">
                      <strong>{formatTripClock(trip)}</strong>
                      {agenda.mode === 'upcoming' ? <em>{formatTripDayLabel(trip)}</em> : null}
                    </span>
                    <span className="dash-apple-agenda__body">
                      <strong>{trip.title || 'Εκδρομή'}</strong>
                      <em>
                        {[trip.driverName, trip.vehiclePlate || trip.vehicleCode]
                          .filter(Boolean)
                          .join(' · ') || 'Χωρίς ανάθεση οδηγού'}
                      </em>
                    </span>
                    <span className="dash-apple-agenda__seats">
                      {Number.isFinite(Number(trip.availableSeats))
                        ? `${trip.availableSeats} θέσεις`
                        : '—'}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="dash-apple-panel">
          <div className="dash-apple-panel__head">
            <div>
              <h3 className="dash-apple-panel__title">Πρόσφατες κρατήσεις</h3>
              <p className="dash-apple-panel__meta">
                {bookings.length} {bookings.length === 1 ? 'κράτηση' : 'κρατήσεις'}
              </p>
            </div>
            <button type="button" onClick={onOpenBookings} className="dash-apple-link">
              Όλες
              <span className="material-symbols-outlined">chevron_right</span>
            </button>
          </div>
          {recent.length === 0 ? (
            <div className="dash-apple-empty dash-apple-empty--compact">
              <span className="material-symbols-outlined">confirmation_number</span>
              <div>
                <p className="dash-apple-empty__title">Δεν υπάρχουν κρατήσεις ακόμα</p>
                <p className="dash-apple-empty__meta">Οι νέες κρατήσεις θα εμφανιστούν εδώ.</p>
              </div>
              <button type="button" onClick={onOpenBookings} className="dash-apple-btn dash-apple-btn--ghost">
                Κρατήσεις
              </button>
            </div>
          ) : (
            <ul className="dash-apple-bookings">
              {recent.map((booking) => {
                const customer = resolveCustomerName?.(booking) || booking.customerName || booking.user || '—';
                const amount = bookingDisplayAmount(booking);
                const tone = bookingStatusTone(booking.status);
                const showCash = canRecordCashPayment(booking);
                const balanceDue =
                  Number(booking.balanceDue) ||
                  Math.max(0, Number(booking.price || amount) - Number(booking.amountPaid || 0));
                return (
                  <li key={booking.id} className="dash-apple-booking">
                    <button
                      type="button"
                      className="dash-apple-booking__main"
                      onClick={() => onOpenBooking(booking)}
                    >
                      <span className={`dash-apple-avatar ${avatarColorClass(customer)}`} aria-hidden>
                        {String(customer).substring(0, 2).toUpperCase()}
                      </span>
                      <span className="dash-apple-booking__body">
                        <strong>{customer}</strong>
                        <em>{booking.tripTitle || booking.trip || '—'}</em>
                        <span className="dash-apple-booking__meta">
                          <span className="dash-apple-booking__id">{booking.id}</span>
                          <span>{booking.date || '—'}</span>
                          <span className={`dash-apple-status dash-apple-status--${tone}`}>
                            {booking.status || '—'}
                          </span>
                        </span>
                      </span>
                      <span className="dash-apple-booking__side">
                        <strong>€{Number(amount).toFixed(2)}</strong>
                        <FiscalMarkCell booking={booking} compact />
                      </span>
                    </button>
                    {showCash ? (
                      <button
                        type="button"
                        onClick={() => onRecordCash(booking)}
                        className="dash-apple-btn dash-apple-btn--ghost dash-apple-booking__cash"
                        title={`Καταχώρηση μετρητών · υπόλοιπο €${balanceDue.toFixed(2)}`}
                      >
                        <span className="material-symbols-outlined">payments</span>
                        Μετρητά
                      </button>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      <div className="dash-apple-ops dash-apple-ops--secondary">
        <section className="dash-apple-panel dash-apple-panel--compact">
          <div className="dash-apple-panel__head">
            <div>
              <h3 className="dash-apple-panel__title">Στόλος γραφείου</h3>
              <p className="dash-apple-panel__meta">
                {fleetVehicles.length
                  ? `${fleetVehicles.length} οχήματα`
                  : 'Χωρίς οχήματα στον στόλο'}
              </p>
            </div>
            <button type="button" onClick={() => onOpenTab('fleet')} className="dash-apple-link">
              Διαχείριση
              <span aria-hidden>→</span>
            </button>
          </div>
          {fleetVehicles.length === 0 ? (
            <div className="dash-apple-empty dash-apple-empty--compact">
              <span className="material-symbols-outlined">directions_bus</span>
              <div>
                <p className="dash-apple-empty__title">Δεν υπάρχουν οχήματα</p>
                <p className="dash-apple-empty__meta">Πρόσθεσε λεωφορείο ή van για να ξεκινήσεις.</p>
              </div>
              <button type="button" onClick={onNewVehicle} className="dash-apple-btn dash-apple-btn--primary">
                <span className="material-symbols-outlined">add</span>
                Νέο όχημα
              </button>
            </div>
          ) : (
            <ul className="dash-apple-fleet">
              {fleetVehicles.slice(0, 5).map((vehicle) => {
                const status = vehicleStatus(vehicle);
                return (
                  <li key={vehicle.id}>
                    <button
                      type="button"
                      className="dash-apple-fleet__row"
                      onClick={() => onOpenTab('fleet')}
                    >
                      <span className="dash-apple-vehicle">
                        <span className="dash-apple-vehicle__icon" aria-hidden>
                          <span className="material-symbols-outlined">directions_bus</span>
                        </span>
                        <span className="dash-apple-vehicle__name">{vehicleName(vehicle)}</span>
                      </span>
                      <span className="dash-apple-plate">{vehicle.plate_number || '—'}</span>
                      <span className={`dash-apple-status dash-apple-status--${status.tone}`}>
                        {status.label}
                      </span>
                      <span className="dash-apple-mileage">
                        {Number(vehicle.current_odometer || 0).toLocaleString('el-GR')} χλμ
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <DriverChatDashboardWidget
          onOpenInbox={() => onOpenTab('driver_chat')}
          onOpenLiveMap={() => onOpenTab('fleet_live_map')}
        />
      </div>

      <OfficeWalletShareCard compact />
    </div>
  );
}
