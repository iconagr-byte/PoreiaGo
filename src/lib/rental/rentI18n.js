/**
 * Public website + Rent EL/EN dictionary.
 * Persists via rent_lang_v1 and keeps poreiago_ui_lang_v1 in sync.
 */
export const RENT_LANG_KEY = 'rent_lang_v1';
export const RENT_LANG_EVENT = 'rent-lang-change';
/** @deprecated use RENT_LANG_KEY */
export const LANG_KEY = RENT_LANG_KEY;

const UI_LANG_KEY = 'poreiago_ui_lang_v1';
const UI_LANG_EVENT = 'poreiago-ui-lang';

const DICTS = {
  el: {
    book: 'Κράτηση',
    book_now: 'Κλείσε τώρα',
    cancel: 'Ακύρωση κράτησης',
    cancelling: 'Ακύρωση…',
    cancel_ok: 'Η κράτηση ακυρώθηκε',
    cancel_refunded: 'Η κράτηση ακυρώθηκε · επιστροφή χρημάτων',
    cancel_refund_pending: 'Η κράτηση ακυρώθηκε · εκκρεμεί επιστροφή από το γραφείο',
    contract: 'Λήψη σύμβασης',
    contract_signed: 'Σύμβαση υπογεγραμμένη',
    payment: 'Πληρωμή',
    payment_pending: 'εκκρεμεί πληρωμή',
    payment_partial: 'προκαταβολή καταχωρήθηκε',
    pay_with_card: 'Πληρωμή με κάρτα',
    pay_success: 'Η πληρωμή ολοκληρώθηκε',
    wallet: 'Wallet',
    wallet_empty_title: 'Δεν έχετε ακόμα ενοικίαση',
    wallet_empty_copy:
      'Κλείστε όχημα από την εφαρμογή ενοικίασης — η κράτηση εμφανίζεται εδώ στο Rent Wallet.',
    find_vehicle: 'Βρες όχημα',
    find_car: 'Βρες όχημα',
    new_booking: 'Νέα κράτηση',
    pickup: 'Παραλαβή',
    dropoff: 'Παράδοση',
    code: 'Κωδικός',
    amount: 'Ποσό',
    customer: 'Πελάτης',
    status_confirmed: 'Επιβεβαιωμένη',
    status_active: 'Σε εξέλιξη',
    status_completed: 'Ολοκληρωμένη',
    status_cancelled: 'Ακυρωμένη',
    self_drive: 'Self-drive',
    with_driver: 'Με οδηγό',
    check_in: 'Check-in',
    check_out: 'Check-out',
    modify_dates: 'Αλλαγή ημερομηνιών',
    review: 'Αξιολόγηση',
    review_submit: 'Υποβολή αξιολόγησης',
    review_thanks: 'Ευχαριστούμε για την αξιολόγηση',
    damage_deposit: 'Εγγύηση ζημιάς',
    deposit_held: 'Δεσμευμένη',
    deposit_released: 'Απελευθερώθηκε',
    deposit_captured: 'Κατακρατήθηκε',
    branch: 'Γραφείο',
    search: 'Αναζήτηση',
    all_categories: 'Όλες',
    min_age: 'Ελάχιστη ηλικία',
    language: 'Γλώσσα',
    sos: 'SOS',
    sos_sending: 'Αποστολή SOS…',
    sos_sent: 'Η θέση στάλθηκε στο γραφείο',
    sos_call_office: 'Κλήση γραφείου',
    sos_send_location: 'Αποστολή θέσης',
    sos_confirm: 'Έκτακτη ανάγκη — καλέστε το γραφείο ή στείλτε τη θέση σας;',
    roadside_24_7: 'Οδική βοήθεια 24/7',
    share_trip: 'Κοινοποίηση διαδρομής',
    share_copied: 'Ο σύνδεσμος αντιγράφηκε',
    share_failed: 'Αποτυχία κοινοποίησης',
    insurance_cover: 'Ασφαλιστική κάλυψη',
    insurance_ack: 'Διάβασα την ασφαλιστική κάλυψη',
    cdw_extra: 'CDW / επιπλέον ασφάλεια',
    scdw_extra: 'SCDW (μηδενική απαλλαγή)',
    checklist_title: 'Έλεγχος προ αναχώρησης',
    checklist_tires: 'Ελαστικά ΟΚ',
    checklist_lights: 'Φώτα ΟΚ',
    checklist_fluids: 'Υγρά ΟΚ',
    checklist_documents: 'Έγγραφα ΟΚ',
    checklist_spare: 'Ρεζέρβα ΟΚ',
    checklist_damages: 'Καταγράφηκαν ζημιές',
    services_kicker: 'Υπηρεσίες',
    services_title: 'Τι περιλαμβάνει η ενοικίαση',
    services_lead:
      'Ασφάλεια στο ταξίδι — SOS, οδική 24/7, καθαρή ασφάλεια, share στην οικογένεια και checklist πριν φύγετε.',
    services_cta: 'Δες τον στόλο',
    services_cta_fleet: 'Δες στόλο & κλείσε',
    services_hero_title: 'Ενοικίαση με υποστήριξη στο δρόμο',
    services_hero_copy:
      'Μοιραστείτε αυτή τη σελίδα — χωρίς σύνδεση. Οι υπηρεσίες ενεργοποιούνται στο Rent Wallet όταν νοικιάζετε.',
    services_help: 'Βοήθεια & υπηρεσίες',
    services_unavailable: 'Η υπηρεσία ενοικίασης δεν είναι ενεργή για αυτό το γραφείο.',
    menu: 'Μενού',
    my_booking: 'Η κράτησή μου',
    sign_in: 'Είσοδος',
    register: 'Εγγραφή',
    call: 'Κλήση',
    browse: 'Περιήγηση',
    account: 'Λογαριασμός',
    fleet: 'Στόλος',
    trips: 'Εκδρομές',
    contact: 'Επικοινωνία',
    services: 'Υπηρεσίες',
    capabilities: 'Τι μπορείς',
    contract_nav: 'Συμβόλαιο',
    how_it_works: 'Πώς κλείνεις',
    welcome_guest: 'Καλώς ήρθες — βρες όχημα σε λεπτά',
    welcome_named: 'Καλώς ήρθες, {name}',
    hero_title: 'Ενοικίαση αυτοκινήτου',
    hero_title_accent: 'στον στόλο του γραφείου',
    hero_tagline: 'Ο στόλος του γραφείου σας, έτοιμος για κράτηση.',
    hero_benefit_1: 'Δωρεάν ακύρωση στις περισσότερες κρατήσεις',
    hero_benefit_2: 'Πολλαπλά σημεία παραλαβής',
    hero_benefit_3: 'Υποστήριξη γραφείου & οδική βοήθεια',
    see_vehicles: 'Δες οχήματα',
    rental_aria: 'Ενοικίαση',
    why_us: 'Γιατί εμάς',
    why_us_title: 'Ό,τι χρειάζεσαι για μια ήρεμη ενοικίαση.',
    why_us_sub: 'Ασφάλεια, υποστήριξη και εργαλεία μέσα στο My Wallet — built-in.',
    guarantees: 'Εγγυήσεις',
    how_title: 'Πώς κλείνεις',
    how_sub: 'Τρία βήματα · από τον στόλο στο Wallet',
    how_aria: 'Πώς λειτουργεί',
    start_search: 'Ξεκίνα αναζήτηση',
    service_kicker: 'Υπηρεσία',
    includes_title: 'Τι περιλαμβάνει η ενοικίαση',
    includes_sub: '{brand} — SOS, οδική βοήθεια και καθαρή ασφάλεια στο Wallet.',
    includes_aria: 'Τι περιλαμβάνει',
    pickup_return_kicker: 'Παραλαβή & επιστροφή',
    ready_title: 'Έτοιμοι για το δρόμο',
    ready_sub:
      'Παραλαβή από τα σημεία του γραφείου, προαιρετικό one-way και έλεγχος πριν την αναχώρηση.',
    check_license: 'Άδεια οδήγησης και ταυτότητα / διαβατήριο',
    check_age: 'Ηλικία σύμφωνα με τους όρους του γραφείου',
    check_card: 'Κάρτα για εγγύηση, όπου απαιτείται',
    have_account: 'Έχεις ήδη λογαριασμό;',
    wallet_aside_title: 'Η κράτησή σου σε μία κάρτα',
    wallet_aside_meta: 'Ημερομηνίες · παραλαβή · SOS',
    pickup_aria: 'Παραλαβή',
    trust_cdw: 'Ασφάλεια CDW',
    trust_cdw_copy: 'Καθαρή εξήγηση κάλυψης πριν την υπογραφή.',
    trust_support: 'Υποστήριξη γραφείου',
    trust_support_copy: 'Το γραφείο δίπλα σου πριν και κατά τη διαδρομή.',
    trust_roadside: 'Οδική βοήθεια 24/7',
    trust_roadside_copy: 'Τηλέφωνο και QR κάρτα πάνω στο pass.',
    trust_check: 'Έλεγχος πριν την αναχώρηση',
    trust_check_copy: 'Checklist στο mobile πριν φύγεις.',
    viz_office_here: 'Γραφείο εδώ',
    viz_pickup_q: 'Παραλαβή στις 10:00;',
    viz_ready: 'Ναι — όλα έτοιμα',
    viz_roadside_pass: 'Οδική βοήθεια στο pass',
    viz_fuel: 'Καύσιμο',
    viz_km: 'Χιλιόμετρα',
    viz_photos: 'Φωτογραφίες',
    viz_terms: 'Καθαροί όροι πριν την υπογραφή',
    step_pick_title: 'Διάλεξε όχημα',
    step_pick_copy:
      'Επιβατικά και van με θέσεις, τιμή/ημέρα και περιγραφή — πριν συνδεθείς.',
    step_dates_title: 'Ημερομηνίες & παραλαβή',
    step_dates_copy:
      'Όρισε ημερομηνίες και σημείο παραλαβής από τα σημεία του γραφείου — ίδια επιστροφή ή one-way.',
    step_wallet_title: 'Κράτηση στο Wallet',
    step_wallet_copy:
      'Η κράτηση περνάει στο Rent Wallet με έγγραφα, SOS και οδική βοήθεια.',
    search_aria: 'Αναζήτηση ενοικίασης',
    pick_pickup: 'Επίλεξε σημείο παραλαβής.',
    fill_dates: 'Συμπλήρωσε ημερομηνίες παραλαβής και επιστροφής.',
    return_after_pickup: 'Η επιστροφή πρέπει να είναι μετά την παραλαβή.',
    choose_dates: 'Επίλεξε ημερομηνίες',
    close: 'Κλείσιμο',
    pickup_dropoff: 'Παραλαβή & παράδοση',
    pickup_point: 'Σημείο παραλαβής',
    different_dropoff: 'Διαφορετικό σημείο παράδοσης',
    return_point: 'Σημείο επιστροφής',
    same_point: 'Ίδιο σημείο',
    pickup_date: 'Ημερομηνία παραλαβής',
    pickup_time: 'Ώρα παραλαβής',
    dropoff_date: 'Ημερομηνία παράδοσης',
    dropoff_time: 'Ώρα παράδοσης',
    promo_code: 'Κωδικός προσφοράς',
    add_promo: 'Προσθήκη κωδικού προσφοράς',
    remove: 'Αφαίρεση',
    from_per_day: 'από / ημέρα',
    select: 'Επιλογή',
    clear_filters: 'Καθαρισμός φίλτρων',
    clear_search: 'Καθαρισμός αναζήτησης',
    sort_default: 'Προεπιλογή',
    sort_price_asc: 'Τιμή ↑',
    sort_price_desc: 'Τιμή ↓',
    loading_fleet: 'Φόρτωση στόλου…',
    fleet_rental: 'Στόλος ενοικίασης',
    no_vehicle: 'Δεν υπάρχει διαθέσιμο όχημα αυτή τη στιγμή.',
    no_vehicle_match: 'Δεν βρέθηκαν οχήματα με αυτά τα φίλτρα.',
    pick_vehicle: 'Επίλεξε όχημα',
    seats: 'θέσεις',
    seats_available: 'διαθέσιμες θέσεις',
    info: 'Πληροφορίες',
    trip_info: 'Πληροφορίες εκδρομής',
    abroad: 'Εξωτερικό',
    trip: 'Εκδρομή',
    coach_intl: 'Coach · διεθνές',
    greece: 'Ελλάδα',
    all: 'Όλες',
    trip_program: 'Πρόγραμμα εκδρομών',
    date: 'Ημερομηνία',
    see_trips: 'Δες εκδρομές',
    see_our_trips: 'Δείτε τις εκδρομές μας',
    see_vehicles_cta: 'Δείτε τα οχήματα',
    ready_next_trip: 'Έτοιμοι για την επόμενη εκδρομή;',
    navigation: 'Πλοήγηση',
    legal: 'Νομικά',
    privacy: 'Πολιτική Απορρήτου',
    terms: 'Όροι Χρήσης',
    cookies: 'Πολιτική Cookies',
    stay_updated: 'Μείνετε ενημερωμένοι',
    main_menu: 'Κύριο μενού',
    open_menu: 'Άνοιγμα μενού',
    close_menu: 'Κλείσιμο μενού',
    mobile_menu: 'Μενού κινητού',
    account_login: 'Είσοδος στον λογαριασμό',
    phone: 'Τηλέφωνο',
    buses: 'Λεωφορεία',
    rentals: 'Ενοικιάσεις',
    login: 'Σύνδεση',
    contracts: 'Συμβόλαια',
    bus_services: 'Υπηρεσίες λεωφορείου',
    start_here: 'Ξεκινήστε εδώ',
    choose_service: 'Διαλέξτε υπηρεσία',
    buses_or_rent: 'Λεωφορεία ή Ενοικιάσεις',
    office_login: 'Σύνδεση γραφείου',
    vehicle_rentals: 'Ενοικιάσεις οχημάτων',
    rent_page: 'Σελίδα ενοικιάσεων',
    rent_page_em: 'Πλήρης εμπειρία · /rent',
    rent_em: 'Ασφάλεια · οδική βοήθεια · συμβόλαιο',
    nav_buses_excursions: 'Εκδρομές & λεωφορεία',
    nav_buses_hint: 'Κρατήσεις, GPS, στόλος',
    nav_trips_hint: 'Κάρτες ταξιδιών & κρατήσεις',
    nav_fleet_hint: 'Λεωφορεία γραφείου',
    nav_wallet_hint: 'QR εισιτήριο στο κινητό',
    nav_features: 'Λειτουργίες',
    nav_features_hint: 'GPS, QR, πίνακας, email',
  },
  en: {
    book: 'Book',
    book_now: 'Book now',
    cancel: 'Cancel booking',
    cancelling: 'Cancelling…',
    cancel_ok: 'Booking cancelled',
    cancel_refunded: 'Booking cancelled · refund processed',
    cancel_refund_pending: 'Booking cancelled · refund pending at desk',
    contract: 'Download contract',
    contract_signed: 'Contract signed',
    payment: 'Payment',
    payment_pending: 'payment pending',
    payment_partial: 'deposit recorded',
    pay_with_card: 'Pay with card',
    pay_success: 'Payment completed',
    wallet: 'Wallet',
    wallet_empty_title: 'No rental yet',
    wallet_empty_copy:
      'Book a vehicle from the rental app — it appears here in Rent Wallet.',
    find_vehicle: 'Find a vehicle',
    find_car: 'Find a car',
    new_booking: 'New booking',
    pickup: 'Pickup',
    dropoff: 'Drop-off',
    code: 'Code',
    amount: 'Amount',
    customer: 'Customer',
    status_confirmed: 'Confirmed',
    status_active: 'Active',
    status_completed: 'Completed',
    status_cancelled: 'Cancelled',
    self_drive: 'Self-drive',
    with_driver: 'With driver',
    check_in: 'Check-in',
    check_out: 'Check-out',
    modify_dates: 'Change dates',
    review: 'Review',
    review_submit: 'Submit review',
    review_thanks: 'Thanks for your review',
    damage_deposit: 'Damage deposit',
    deposit_held: 'Held',
    deposit_released: 'Released',
    deposit_captured: 'Captured',
    branch: 'Branch',
    search: 'Search',
    all_categories: 'All',
    min_age: 'Minimum age',
    language: 'Language',
    sos: 'SOS',
    sos_sending: 'Sending SOS…',
    sos_sent: 'Location sent to the office',
    sos_call_office: 'Call office',
    sos_send_location: 'Send location',
    sos_confirm: 'Emergency — call the office or send your location?',
    roadside_24_7: '24/7 roadside assistance',
    share_trip: 'Share trip',
    share_copied: 'Link copied',
    share_failed: 'Could not share',
    insurance_cover: 'Insurance cover',
    insurance_ack: 'I have read the insurance cover',
    cdw_extra: 'CDW / extra insurance',
    scdw_extra: 'SCDW (zero excess)',
    checklist_title: 'Pre-departure checklist',
    checklist_tires: 'Tires OK',
    checklist_lights: 'Lights OK',
    checklist_fluids: 'Fluids OK',
    checklist_documents: 'Documents OK',
    checklist_spare: 'Spare wheel OK',
    checklist_damages: 'Damages noted',
    services_kicker: 'Services',
    services_title: 'What’s included with rental',
    services_lead:
      'Trip safety — SOS, 24/7 roadside, clear insurance, family share, and a pre-departure checklist.',
    services_cta: 'Browse fleet',
    services_cta_fleet: 'Browse fleet & book',
    services_hero_title: 'Rental with roadside support',
    services_hero_copy:
      'Share this page — no login needed. Features unlock in Rent Wallet when you rent.',
    services_help: 'Help & services',
    services_unavailable: 'Vehicle rental is not enabled for this office.',
    menu: 'Menu',
    my_booking: 'My booking',
    sign_in: 'Sign in',
    register: 'Register',
    call: 'Call',
    browse: 'Browse',
    account: 'Account',
    fleet: 'Fleet',
    trips: 'Trips',
    contact: 'Contact',
    services: 'Services',
    capabilities: 'Capabilities',
    contract_nav: 'Contract',
    how_it_works: 'How it works',
    welcome_guest: 'Welcome — find a car in minutes',
    welcome_named: 'Welcome, {name}',
    hero_title: 'Car rental',
    hero_title_accent: 'from the office fleet',
    hero_tagline: 'Your office fleet, ready to book.',
    hero_benefit_1: 'Free cancellation on most bookings',
    hero_benefit_2: 'Multiple pickup points',
    hero_benefit_3: 'Office support & roadside assistance',
    see_vehicles: 'See vehicles',
    rental_aria: 'Rental',
    why_us: 'Why us',
    why_us_title: 'Everything you need for a calm rental.',
    why_us_sub: 'Insurance, support, and tools inside My Wallet — built-in.',
    guarantees: 'Guarantees',
    how_title: 'How you book',
    how_sub: 'Three steps · from fleet to Wallet',
    how_aria: 'How it works',
    start_search: 'Start search',
    service_kicker: 'Service',
    includes_title: 'What’s included with rental',
    includes_sub: '{brand} — SOS, roadside help, and clear insurance in Wallet.',
    includes_aria: 'What’s included',
    pickup_return_kicker: 'Pickup & return',
    ready_title: 'Ready for the road',
    ready_sub:
      'Pickup from office points, optional one-way, and a pre-departure check.',
    check_license: 'Driving licence and ID / passport',
    check_age: 'Age per office terms',
    check_card: 'Card for deposit where required',
    have_account: 'Already have an account?',
    wallet_aside_title: 'Your booking on one card',
    wallet_aside_meta: 'Dates · pickup · SOS',
    pickup_aria: 'Pickup',
    trust_cdw: 'CDW insurance',
    trust_cdw_copy: 'Clear cover explained before you sign.',
    trust_support: 'Office support',
    trust_support_copy: 'The office with you before and during the trip.',
    trust_roadside: '24/7 roadside assistance',
    trust_roadside_copy: 'Phone and QR card on your pass.',
    trust_check: 'Pre-departure check',
    trust_check_copy: 'Mobile checklist before you leave.',
    viz_office_here: 'Office here',
    viz_pickup_q: 'Pickup at 10:00?',
    viz_ready: 'Yes — all set',
    viz_roadside_pass: 'Roadside help on the pass',
    viz_fuel: 'Fuel',
    viz_km: 'Mileage',
    viz_photos: 'Photos',
    viz_terms: 'Clear terms before signing',
    step_pick_title: 'Pick a vehicle',
    step_pick_copy: 'Cars and vans with seats, daily price, and details — before you sign in.',
    step_dates_title: 'Dates & pickup',
    step_dates_copy:
      'Set dates and a pickup point from the office list — same return or one-way.',
    step_wallet_title: 'Book in Wallet',
    step_wallet_copy: 'Your booking lands in Rent Wallet with documents, SOS, and roadside help.',
    search_aria: 'Rental search',
    pick_pickup: 'Choose a pickup point.',
    fill_dates: 'Enter pickup and return dates.',
    return_after_pickup: 'Return must be after pickup.',
    choose_dates: 'Choose dates',
    close: 'Close',
    pickup_dropoff: 'Pickup & drop-off',
    pickup_point: 'Pickup point',
    different_dropoff: 'Different drop-off point',
    return_point: 'Return point',
    same_point: 'Same point',
    pickup_date: 'Pickup date',
    pickup_time: 'Pickup time',
    dropoff_date: 'Drop-off date',
    dropoff_time: 'Drop-off time',
    promo_code: 'Promo code',
    add_promo: 'Add promo code',
    remove: 'Remove',
    from_per_day: 'from / day',
    select: 'Select',
    clear_filters: 'Clear filters',
    clear_search: 'Clear search',
    sort_default: 'Default',
    sort_price_asc: 'Price ↑',
    sort_price_desc: 'Price ↓',
    loading_fleet: 'Loading fleet…',
    fleet_rental: 'Rental fleet',
    no_vehicle: 'No vehicle available right now.',
    no_vehicle_match: 'No vehicles match these filters.',
    pick_vehicle: 'Pick a vehicle',
    seats: 'seats',
    seats_available: 'seats available',
    info: 'Info',
    trip_info: 'Trip info',
    abroad: 'Abroad',
    trip: 'Trip',
    coach_intl: 'Coach · international',
    greece: 'Greece',
    all: 'All',
    trip_program: 'Trip schedule',
    date: 'Date',
    see_trips: 'See trips',
    see_our_trips: 'See our trips',
    see_vehicles_cta: 'See vehicles',
    ready_next_trip: 'Ready for the next trip?',
    navigation: 'Navigation',
    legal: 'Legal',
    privacy: 'Privacy Policy',
    terms: 'Terms of Use',
    cookies: 'Cookie Policy',
    stay_updated: 'Stay updated',
    main_menu: 'Main menu',
    open_menu: 'Open menu',
    close_menu: 'Close menu',
    mobile_menu: 'Mobile menu',
    account_login: 'Sign in to your account',
    phone: 'Phone',
    buses: 'Buses',
    rentals: 'Rentals',
    login: 'Sign in',
    contracts: 'Contracts',
    bus_services: 'Bus services',
    start_here: 'Start here',
    choose_service: 'Choose a service',
    buses_or_rent: 'Buses or Rentals',
    office_login: 'Office sign-in',
    vehicle_rentals: 'Vehicle rentals',
    rent_page: 'Rentals page',
    rent_page_em: 'Full experience · /rent',
    rent_em: 'Insurance · roadside · contract',
    nav_buses_excursions: 'Trips & buses',
    nav_buses_hint: 'Bookings, GPS, fleet',
    nav_trips_hint: 'Trip cards & bookings',
    nav_fleet_hint: 'Office coaches',
    nav_wallet_hint: 'QR ticket on your phone',
    nav_features: 'Features',
    nav_features_hint: 'GPS, QR, desk, email',
  },
};

function interpolate(template, vars = {}) {
  if (!vars || typeof vars !== 'object') return template;
  return String(template).replace(/\{(\w+)\}/g, (_, key) =>
    vars[key] == null ? `{${key}}` : String(vars[key]),
  );
}

/** @type {'el'|'en'|null} */
let memoryLang = null;

function readStoredLang() {
  try {
    const rent = localStorage.getItem(RENT_LANG_KEY);
    if (rent === 'en' || rent === 'el') return rent;
    const ui = localStorage.getItem(UI_LANG_KEY);
    if (ui === 'en' || ui === 'el') return ui;
  } catch {
    /* ignore */
  }
  return null;
}

export function getRentLang() {
  const stored = readStoredLang();
  if (stored) {
    memoryLang = stored;
    return stored;
  }
  if (memoryLang === 'en' || memoryLang === 'el') return memoryLang;
  return 'el';
}

export function setRentLang(lang) {
  const next = lang === 'en' ? 'en' : 'el';
  memoryLang = next;
  try {
    localStorage.setItem(RENT_LANG_KEY, next);
    localStorage.setItem(UI_LANG_KEY, next);
  } catch {
    /* ignore */
  }
  if (typeof document !== 'undefined') {
    document.documentElement.lang = next === 'en' ? 'en' : 'el';
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(RENT_LANG_EVENT, { detail: { lang: next } }));
    window.dispatchEvent(new CustomEvent(UI_LANG_EVENT, { detail: { lang: next } }));
  }
  return next;
}

/** @param {(lang: 'el'|'en') => void} listener */
export function subscribeRentLang(listener) {
  if (typeof window === 'undefined') return () => {};
  const onCustom = (e) => listener(e?.detail?.lang === 'en' ? 'en' : getRentLang());
  const onStorage = (e) => {
    if (e.key === RENT_LANG_KEY || e.key === UI_LANG_KEY) listener(getRentLang());
  };
  window.addEventListener(RENT_LANG_EVENT, onCustom);
  window.addEventListener(UI_LANG_EVENT, onCustom);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(RENT_LANG_EVENT, onCustom);
    window.removeEventListener(UI_LANG_EVENT, onCustom);
    window.removeEventListener('storage', onStorage);
  };
}

export function rentDateLocale(lang = getRentLang()) {
  return lang === 'en' ? 'en-GB' : 'el-GR';
}

export function t(key, langOrVars = getRentLang(), vars) {
  let lang = getRentLang();
  let values = vars;
  if (langOrVars && typeof langOrVars === 'object') {
    values = langOrVars;
  } else if (langOrVars === 'en' || langOrVars === 'el') {
    lang = langOrVars;
  }
  const dict = DICTS[lang] || DICTS.el;
  const raw = dict[key] || DICTS.el[key] || key;
  return values ? interpolate(raw, values) : raw;
}

export function rentStatusLabel(status, lang = getRentLang()) {
  const map = {
    CONFIRMED: 'status_confirmed',
    ACTIVE: 'status_active',
    COMPLETED: 'status_completed',
    CANCELLED: 'status_cancelled',
  };
  return t(map[status] || 'status_confirmed', lang);
}

export function rentHomeSteps(lang = getRentLang()) {
  return [
    {
      id: 'pick',
      icon: 'directions_car',
      title: t('step_pick_title', lang),
      copy: t('step_pick_copy', lang),
    },
    {
      id: 'dates',
      icon: 'calendar_month',
      title: t('step_dates_title', lang),
      copy: t('step_dates_copy', lang),
    },
    {
      id: 'wallet',
      icon: 'account_balance_wallet',
      title: t('step_wallet_title', lang),
      copy: t('step_wallet_copy', lang),
    },
  ];
}

export function rentHomeTrust(lang = getRentLang()) {
  return [
    { icon: 'verified_user', label: t('trust_cdw', lang), copy: t('trust_cdw_copy', lang) },
    {
      icon: 'support_agent',
      label: t('trust_support', lang),
      copy: t('trust_support_copy', lang),
    },
    {
      icon: 'tire_repair',
      label: t('trust_roadside', lang),
      copy: t('trust_roadside_copy', lang),
    },
    { icon: 'no_crash', label: t('trust_check', lang), copy: t('trust_check_copy', lang) },
  ];
}

export function rentHeroDefaults(lang = getRentLang()) {
  return {
    title: t('hero_title', lang),
    titleAccent: t('hero_title_accent', lang),
    tagline: t('hero_tagline', lang),
    benefits: [t('hero_benefit_1', lang), t('hero_benefit_2', lang), t('hero_benefit_3', lang)],
    submitLabel: t('see_vehicles', lang),
  };
}

export { DICTS };
