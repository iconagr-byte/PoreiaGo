/**
 * Flagship /rent editorial story — COROS-inspired sections, car-rental copy.
 * Stats stay honest: only product facts + live fleet / location counts.
 */

export const RENT_FLAGSHIP_HIGHLIGHT_IDS = [
  'instant',
  'fleet',
  'pricing',
  'cover',
  'flex',
  'wallet',
];

export const RENT_FLAGSHIP_DETAIL_IDS = ['handover', 'insurance', 'extras', 'checkin'];

export const RENT_FLAGSHIP_BENTO_IDS = [
  'insurance',
  'fuel',
  'km',
  'pickup',
  'pay',
  'support',
];

const HIGHLIGHTS = {
  el: [
    {
      id: 'instant',
      kicker: '01',
      title: 'Άμεση παραλαβή χωρίς αναμονές',
      copy: 'Κλείνεις online, ολοκληρώνεις τα στοιχεία πριν φτάσεις και παραλαμβάνεις χωρίς ουρά στο γκισέ.',
    },
    {
      id: 'fleet',
      kicker: '02',
      title: 'Σύγχρονος & ελεγμένος στόλος',
      copy: 'Κάθε όχημα περνά από έλεγχο πριν την παράδοση — καθαρό, έτοιμο και με τα έγγραφα στη θέση τους.',
    },
    {
      id: 'pricing',
      kicker: '03',
      title: 'Διαφανείς τιμές, 0€ κρυφές χρεώσεις',
      copy: 'Βλέπεις ημερήσια τιμή και σύνολο πριν κλείσεις. Ό,τι συμφωνείται στην κράτηση είναι αυτό που πληρώνεις.',
    },
    {
      id: 'cover',
      kicker: '04',
      title: 'Πλήρης κάλυψη & 24/7 οδική βοήθεια',
      copy: 'Η ασφάλεια εξηγείται πριν υπογράψεις. Στο δρόμο έχεις SOS και οδική βοήθεια από το My Wallet.',
    },
    {
      id: 'flex',
      kicker: '05',
      title: 'Ευέλικτη κράτηση & αλλαγές',
      copy: 'Άλλαξε ημερομηνίες ή σημείο όταν το επιτρέπει η διαθεσιμότητα — χωρίς τηλεφωνικό κυνήγι.',
    },
    {
      id: 'wallet',
      kicker: '06',
      title: 'Ψηφιακό My Wallet & e-voucher',
      copy: 'Η κράτηση, το voucher και το check-in μένουν στο κινητό. Ανοίγεις το pass και ξεκινάς.',
    },
  ],
  en: [
    {
      id: 'instant',
      kicker: '01',
      title: 'Instant pickup, zero queues',
      copy: 'Book online, finish your details before you arrive, and collect the car without a desk queue.',
    },
    {
      id: 'fleet',
      kicker: '02',
      title: 'Modern, inspected fleet',
      copy: 'Every vehicle is checked before handover — clean, ready, and with the paperwork in place.',
    },
    {
      id: 'pricing',
      kicker: '03',
      title: 'Transparent pricing, €0 hidden fees',
      copy: 'See the daily rate and trip total before you book. What the reservation states is what you pay.',
    },
    {
      id: 'cover',
      kicker: '04',
      title: 'Full coverage & 24/7 roadside help',
      copy: 'Cover is explained before you sign. On the road, SOS and roadside assistance live in My Wallet.',
    },
    {
      id: 'flex',
      kicker: '05',
      title: 'Flexible booking & changes',
      copy: 'Adjust dates or pickup point when availability allows — without chasing the office by phone.',
    },
    {
      id: 'wallet',
      kicker: '06',
      title: 'Digital My Wallet & e-voucher',
      copy: 'Booking, voucher, and check-in stay on your phone. Open the pass and go.',
    },
  ],
};

const DETAILS = {
  el: [
    {
      id: 'handover',
      title: 'Παραλαβή & Παράδοση',
      copy: 'Επίλεξε σημείο και ώρα στην αναζήτηση. Ίδια επιστροφή ή διαφορετικό σημείο παράδοσης, όταν το γραφείο το υποστηρίζει.',
    },
    {
      id: 'insurance',
      title: 'Ασφάλεια & Καλύψεις',
      copy: 'CDW, προαιρετική μηδενική απαλλαγή και όροι εγγύησης εμφανίζονται πριν την πληρωμή — χωρίς μικρά γράμματα στο τέλος.',
    },
    {
      id: 'extras',
      title: 'Extras & Εξοπλισμός',
      copy: 'Παιδικά καθίσματα, επιπλέον οδηγός και αξεσουάρ προστίθενται στο βήμα υπηρεσιών, με τιμή πριν επιβεβαιώσεις.',
    },
    {
      id: 'checkin',
      title: 'Ψηφιακό Check-in / Wallet',
      copy: 'Έγγραφα, QR και checklist μένουν στο My Wallet. Στο γραφείο μένει μόνο η παραλαβή του οχήματος.',
    },
  ],
  en: [
    {
      id: 'handover',
      title: 'Pickup & return',
      copy: 'Choose place and time in search. Same-point return or a different drop-off, when the office supports it.',
    },
    {
      id: 'insurance',
      title: 'Insurance & cover',
      copy: 'CDW, optional zero excess, and deposit terms appear before payment — not as fine print at the end.',
    },
    {
      id: 'extras',
      title: 'Extras & equipment',
      copy: 'Child seats, extra driver, and accessories are added in the services step, with the price shown before you confirm.',
    },
    {
      id: 'checkin',
      title: 'Digital check-in / Wallet',
      copy: 'Documents, QR, and the checklist stay in My Wallet. At the desk, only the vehicle handover remains.',
    },
  ],
};

function langKey(lang) {
  return lang === 'en' ? 'en' : 'el';
}

export function rentFlagshipHighlights(lang = 'el') {
  return HIGHLIGHTS[langKey(lang)].map((item) => ({ ...item }));
}

export function rentFlagshipDetails(lang = 'el') {
  return DETAILS[langKey(lang)].map((item) => ({ ...item }));
}

/**
 * Honest showcase numbers. Fleet count is live; never invent office volume metrics.
 * @param {{ fleetCount?: number, lang?: string }} [opts]
 */
export function rentFlagshipStats({ fleetCount = 0, lang = 'el' } = {}) {
  const en = langKey(lang) === 'en';
  const live = Math.max(0, Number(fleetCount) || 0);
  const stats = [
    {
      id: 'roadside',
      value: '24/7',
      label: en ? 'Roadside assistance' : 'Οδική βοήθεια',
    },
    {
      id: 'book',
      value: en ? "2'" : "2'",
      label: en ? 'Online booking' : 'Online κράτηση',
    },
    {
      id: 'fees',
      value: en ? '€0' : '0€',
      label: en ? 'Hidden fees' : 'Κρυφές χρεώσεις',
    },
  ];
  if (live > 0) {
    stats.push({
      id: 'fleet',
      value: String(live),
      label: en ? 'Vehicles in this fleet' : 'Οχήματα σε αυτόν τον στόλο',
    });
  }
  return stats;
}

/**
 * @param {{ pickupLocations?: string[], footerAddress?: string, brandLabel?: string, lang?: string }} [opts]
 */
export function rentFlagshipPickupCopy({
  pickupLocations = [],
  footerAddress = '',
  brandLabel = '',
  lang = 'el',
} = {}) {
  const en = langKey(lang) === 'en';
  const locs = (Array.isArray(pickupLocations) ? pickupLocations : [])
    .map((x) => String(x || '').trim())
    .filter(Boolean);
  if (locs.length) {
    const shown = locs.slice(0, 4);
    const extra = locs.length - shown.length;
    const list = shown.join(' · ');
    if (extra > 0) {
      return en ? `${list} · +${extra} more` : `${list} · +${extra} ακόμη`;
    }
    return list;
  }
  const address = String(footerAddress || '').trim();
  if (address) return address;
  const brand = String(brandLabel || '').trim();
  if (brand) {
    return en ? `${brand} office pickup` : `Παραλαβή από το γραφείο ${brand}`;
  }
  return en ? 'Office pickup points, chosen at booking' : 'Σημεία παραλαβής του γραφείου, στην κράτηση';
}

/**
 * @param {{ pickupLocations?: string[], footerAddress?: string, brandLabel?: string, lang?: string }} [opts]
 */
export function rentFlagshipBento(opts = {}) {
  const lang = langKey(opts.lang);
  const en = lang === 'en';
  const pickup = rentFlagshipPickupCopy({ ...opts, lang });
  if (en) {
    return [
      {
        id: 'insurance',
        kicker: 'Cover',
        title: 'Insurance',
        copy: 'Office cover and optional extras, explained before you sign.',
      },
      {
        id: 'fuel',
        kicker: 'Policy',
        title: 'Fuel',
        copy: 'Fuel policy follows the office terms shown at checkout.',
      },
      {
        id: 'km',
        kicker: 'Policy',
        title: 'Mileage',
        copy: 'Kilometre allowance is stated with the vehicle and the rental terms.',
      },
      {
        id: 'pickup',
        kicker: 'Locations',
        title: 'Pickup points',
        copy: pickup,
      },
      {
        id: 'pay',
        kicker: 'Checkout',
        title: 'Payments',
        copy: 'Card payment and deposit rules appear before you confirm.',
      },
      {
        id: 'support',
        kicker: 'Wallet',
        title: 'Support / My Wallet',
        copy: 'Voucher, SOS, and roadside help stay on the rental pass.',
      },
    ];
  }
  return [
    {
      id: 'insurance',
      kicker: 'Κάλυψη',
      title: 'Ασφάλεια',
      copy: 'Κάλυψη γραφείου και προαιρετικά extras, με εξήγηση πριν την υπογραφή.',
    },
    {
      id: 'fuel',
      kicker: 'Πολιτική',
      title: 'Καύσιμο',
      copy: 'Η πολιτική καυσίμου ακολουθεί τους όρους του γραφείου στο checkout.',
    },
    {
      id: 'km',
      kicker: 'Πολιτική',
      title: 'Χιλιόμετρα',
      copy: 'Το όριο χιλιομέτρων αναγράφεται με το όχημα και τους όρους μίσθωσης.',
    },
    {
      id: 'pickup',
      kicker: 'Σημεία',
      title: 'Παραλαβή',
      copy: pickup,
    },
    {
      id: 'pay',
      kicker: 'Checkout',
      title: 'Πληρωμές',
      copy: 'Πληρωμή με κάρτα και κανόνες εγγύησης εμφανίζονται πριν επιβεβαιώσεις.',
    },
    {
      id: 'support',
      kicker: 'Wallet',
      title: 'Υποστήριξη / My Wallet',
      copy: 'Voucher, SOS και οδική βοήθεια μένουν πάνω στο pass της ενοικίασης.',
    },
  ];
}
