/**
 * Canonical crawl catalog — public routes + every Admin hub/menu/tab.
 * Labels match the Greek Back Office chrome used by the live UI.
 */

export const PUBLIC_ROUTES = [
  { id: 'home', path: '/', name: 'Home / marketing or storefront' },
  { id: 'storefront', path: '/storefront', name: 'Storefront demo' },
  { id: 'grafeia', path: '/grafeia', name: 'Agency plans' },
  { id: 'grafeia-signup', path: '/grafeia/signup', name: 'Agency signup' },
  { id: 'grafeia-signup-success', path: '/grafeia/signup/success', name: 'Agency signup success' },
  { id: 'login', path: '/login', name: 'Customer login' },
  { id: 'register', path: '/register', name: 'Customer register' },
  { id: 'forgot-password', path: '/forgot-password', name: 'Customer forgot password' },
  { id: 'reset-password', path: '/reset-password', name: 'Customer reset password' },
  { id: 'my-booking', path: '/my-booking', name: 'Booking lookup' },
  { id: 'contact', path: '/contact', name: 'Office contact' },
  { id: 'admin-login', path: '/admin/login', name: 'Admin login' },
  { id: 'admin-forgot-password', path: '/admin/forgot-password', name: 'Admin forgot password' },
  { id: 'admin-reset-password', path: '/admin/reset-password', name: 'Admin reset password' },
  { id: 'wallet', path: '/wallet', name: 'My Wallet' },
  { id: 'wallet-magic', path: '/wallet/magic', name: 'Wallet magic link' },
  { id: 'rent', path: '/rent', name: 'Rent storefront' },
  { id: 'rent-login', path: '/rent/login', name: 'Rent login' },
  { id: 'rent-register', path: '/rent/register', name: 'Rent register' },
  { id: 'rent-my-booking', path: '/rent/my-booking', name: 'Rent booking lookup' },
  { id: 'rent-book-services', path: '/rent/book/services', name: 'Rent booking services' },
  { id: 'rent-book-details', path: '/rent/book/details', name: 'Rent booking details' },
  { id: 'rent-book-payment', path: '/rent/book/payment', name: 'Rent booking payment' },
  { id: 'driver', path: '/driver', name: 'Driver command center' },
  { id: 'driver-auth', path: '/driver/auth', name: 'Driver auth' },
  { id: 'driver-scan', path: '/driver/scan', name: 'Driver scan' },
  { id: 'partner-login', path: '/partner/login', name: 'Partner login' },
  { id: 'partner-portal', path: '/partner/portal', name: 'Partner portal' },
  { id: 'partner-itinerary', path: '/partner/itinerary', name: 'Partner itinerary' },
  { id: 'in-bus', path: '/in-bus', name: 'In-bus portal' },
  { id: 'select-seat', path: '/select-seat', name: 'Seat selection' },
  { id: 'passenger-checkin', path: '/passenger-checkin', name: 'Passenger self check-in' },
  { id: 'itinerary-share', path: '/itinerary/share', name: 'Shared itinerary' },
];

/** Parameterized public routes — mocked IDs locally; live mode uses placeholders and treats 404 as expected. */
export const PUBLIC_PARAM_ROUTES = [
  { id: 'trip-details', path: '/trip/e2e-trip', name: 'Trip details' },
  { id: 'select-seat-trip', path: '/select-seat/e2e-trip', name: 'Seat selection for trip' },
  { id: 'trip-extras', path: '/book/extras/e2e-trip', name: 'Trip extras' },
  { id: 'checkout', path: '/checkout/e2e-trip', name: 'Checkout' },
  { id: 'checkout-resume', path: '/checkout/resume/e2e-token', name: 'Checkout resume' },
  { id: 'track-trip', path: '/track/trip/e2e-trip', name: 'Passenger track' },
  { id: 'ticket-print', path: '/ticket/print/e2e-booking', name: 'Ticket print' },
  { id: 'wallet-receipt', path: '/wallet/receipt/e2e-booking', name: 'Fiscal receipt print' },
  { id: 'itinerary-trip', path: '/itinerary/e2e-trip', name: 'Trip itinerary share' },
  { id: 'tour-leader', path: '/tour-leader/e2e-trip', name: 'Tour leader luggage' },
  { id: 'rent-sign', path: '/sign/e2e-token', name: 'Rental remote sign' },
];

export const SIDEBAR_SHARED = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'fleet_live_map', label: 'Ζωντανός Χάρτης' },
  { id: 'email', label: 'Email' },
  { id: 'email_templates', label: 'Πρότυπα' },
];

export const BUSES_HUB_TABS = [
  { id: 'routes', label: 'Εκδρομές' },
  { id: 'customers', label: 'Πελάτες' },
  { id: 'fleet', label: 'Στόλος λεωφορείων' },
  { id: 'fleet_ops', label: 'Λειτουργίες στόλου' },
  { id: 'drivers', label: 'Οδηγοί / App' },
  { id: 'driver_chat', label: 'Chat Οδηγών' },
  { id: 'bus_setup', label: 'Master QR & PWA' },
  { id: 'lost_found', label: 'Απωλεσθέντα' },
  { id: 'bookings', label: 'Κρατήσεις λεωφορείων' },
];

export const FLEET_OPS_TABS = [
  { id: 'fleet_kpis', label: 'Δείκτες στόλου' },
  { id: 'fleet_route_playback', label: 'Ιστορικό Διαδρομής' },
  { id: 'fleet_calendar', label: 'Ημερολόγιο' },
  { id: 'fleet_availability', label: 'Διαθεσιμότητα' },
  { id: 'fleet_documents', label: 'Έγγραφα' },
  { id: 'fleet_expenses', label: 'Έξοδα στόλου' },
  { id: 'fleet_digest', label: 'Ειδοποιήσεις' },
];

export const RENT_DESK_TABS = [
  { id: 'clients', label: 'Πελάτες ενοικιάσεων' },
  { id: 'bookings', label: 'Κρατήσεις /rent' },
  { id: 'paperwork', label: 'Χαρτούρα' },
  { id: 'wizard', label: 'Νέα κράτηση /rent' },
  { id: 'vehicles', label: 'Οχήματα ενοικίασης' },
  { id: 'availability', label: 'Διαθεσιμότητα /rent' },
  { id: 'calendar', label: 'Ημερολόγιο /rent' },
  { id: 'inspections', label: 'Check-in / out' },
  { id: 'live_gps', label: 'GPS ενοικίασης' },
  { id: 'services', label: 'Υπηρεσίες' },
  { id: 'pickups', label: 'Σημεία παραλαβής' },
  { id: 'documents', label: 'Έγγραφα /rent' },
  { id: 'expenses', label: 'Έξοδα /rent' },
  { id: 'notifications', label: 'Ειδοποιήσεις /rent' },
  { id: 'overview', label: 'Επισκόπηση /rent' },
  { id: 'branding', label: 'Εμφάνιση /rent' },
  { id: 'home_blocks', label: 'Αρχική /rent' },
  { id: 'plans', label: 'Κάρτες τιμών' },
];

export const SETTINGS_OFFICE_TABS = [
  { id: 'homepage', label: 'Σχεδιασμός σελίδων' },
  { id: 'platform', label: 'Γραφείο' },
  { id: 'payments', label: 'Πληρωμές' },
  { id: 'fiscal', label: 'Φορολογία' },
  { id: 'contracts', label: 'Συμβόλαιο' },
  { id: 'compliance', label: 'GDPR & Audit' },
  { id: 'domain', label: 'Domain' },
  { id: 'users', label: 'Χρήστες' },
  { id: 'logins', label: 'Συνδέσεις' },
  { id: 'telematics', label: 'Teltonika GPS' },
  { id: 'trip_reminder', label: 'Υπενθύμιση εκδρομής' },
];

export const SETTINGS_PLATFORM_TABS = [
  { id: 'tenants', label: 'Γραφεία' },
  { id: 'password_reset', label: 'Κωδικοί' },
  { id: 'saas_infra', label: 'SaaS Infra' },
  { id: 'backup', label: 'Backup' },
  { id: 'growth', label: 'Growth' },
];

export const EMAIL_HUB_TABS = [
  { id: 'mailbox', label: 'Mailbox' },
  { id: 'settings', label: 'Ρυθμίσεις Email' },
  { id: 'marketing', label: 'Marketing' },
  { id: 'automations', label: 'Αυτοματισμοί' },
];

export const ADMIN_DETAIL_ROUTES = [
  { id: 'admin-platform-redirect', path: '/admin/platform', name: 'Platform admin redirect' },
  { id: 'admin-fleet-vehicle', path: '/admin/fleet/e2e-vehicle', name: 'Fleet vehicle detail' },
  { id: 'admin-trip-editor', path: '/admin/trips/e2e-trip', name: 'Trip editor' },
  { id: 'admin-driver-new', path: '/admin/drivers/new', name: 'New driver form' },
  { id: 'admin-driver-detail', path: '/admin/drivers/e2e-driver', name: 'Driver detail' },
  { id: 'admin-driver-edit', path: '/admin/drivers/e2e-driver/edit', name: 'Driver edit form' },
  { id: 'admin-rent-vehicle-new', path: '/admin/fleet-rental/vehicles/new', name: 'New rental vehicle' },
  {
    id: 'admin-rent-vehicle-edit',
    path: '/admin/fleet-rental/vehicles/e2e-vehicle/edit',
    name: 'Edit rental vehicle',
  },
];
