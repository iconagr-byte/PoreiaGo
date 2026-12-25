import { Link } from 'react-router-dom';
import { resolveSiteAssetUrl } from '../../services/siteAppearanceApi.js';
import { resolveOfficeBrand } from '../../lib/branding/officeBrand.js';
import OfficeLogoMark from '../branding/OfficeLogoMark.jsx';
import { isTenantStorefrontHost } from '../../lib/platform/tenantHost.js';
import { resolveFooterContact } from '../../lib/storefront/footerContact.js';
import OfficeLoginLink from './OfficeLoginLink.jsx';
import { useRentLang } from '../../hooks/useRentLang.js';
import '../../styles/storefront-footer.css';
import '../../styles/storefront-sections.css';

function FooterBrandBlock({ siteAppearance, tone = 'light', tagline = '' }) {
  const brand = resolveOfficeBrand(siteAppearance);
  const logoSrc = brand.hasLogo ? resolveSiteAssetUrl(brand.logoUrl) : '';
  const nameClass = tone === 'dark' ? 'text-white' : 'sf-footer__brand-name';
  return (
    <div>
      {logoSrc ? (
        <OfficeLogoMark
          src={logoSrc}
          alt={brand.displayName || brand.name || 'Logo'}
          appearance={siteAppearance}
          heightPx={Math.max(Math.min(brand.heightPx, 56), 36)}
          maxWidthPx={Math.min(brand.maxWidthPx, 160)}
          className="mb-3"
        />
      ) : brand.displayName ? (
        <p className={nameClass}>{brand.displayName}</p>
      ) : null}
      {brand.displayName && logoSrc ? <p className={nameClass}>{brand.displayName}</p> : null}
      {tagline ? <p className="sf-footer__tagline">{tagline}</p> : null}
    </div>
  );
}

function ContactLines({ contact, tone = 'light' }) {
  const muted = tone === 'dark' ? 'text-white/70' : '';
  const iconTone = tone === 'dark' ? 'text-sky-300' : '';
  return (
    <div className="space-y-3">
      {contact.email ? (
        <p className={`sf-footer__contact-line ${muted}`}>
          <span className={`material-symbols-outlined ${iconTone}`} aria-hidden>
            mail
          </span>
          <Link to="/contact">{contact.email}</Link>
        </p>
      ) : null}
      {contact.phone ? (
        <p className={`sf-footer__contact-line ${muted}`}>
          <span className={`material-symbols-outlined ${iconTone}`} aria-hidden>
            call
          </span>
          <a href={`tel:${contact.phone.replace(/[^\d+]/g, '')}`}>{contact.phone}</a>
        </p>
      ) : null}
      {contact.address ? (
        <p className={`sf-footer__contact-line ${muted}`}>
          <span className={`material-symbols-outlined ${iconTone}`} aria-hidden>
            location_on
          </span>
          <span>{contact.address}</span>
        </p>
      ) : null}
      {contact.hours ? (
        <p className={`sf-footer__contact-line ${muted}`}>
          <span className={`material-symbols-outlined ${iconTone}`} aria-hidden>
            schedule
          </span>
          <span>{contact.hours}</span>
        </p>
      ) : null}
      {!contact.email && !contact.phone && !contact.address && !contact.hours ? (
        <p className={`text-sm ${tone === 'dark' ? 'text-white/55' : 'text-slate-500'}`}>
          Συμπληρώστε στοιχεία επικοινωνίας από το Design της αρχικής.
        </p>
      ) : null}
      <p className="pt-1">
        <Link
          to="/contact"
          className={
            tone === 'dark'
              ? 'inline-flex items-center gap-1.5 text-sm font-bold text-sky-300 hover:text-sky-200'
              : 'inline-flex items-center gap-1.5 text-sm font-bold text-sky-700 hover:text-sky-800'
          }
        >
          <span className="material-symbols-outlined text-[18px]" aria-hidden>
            edit_square
          </span>
          Φόρμα επικοινωνίας
        </Link>
      </p>
    </div>
  );
}

function SocialRow({ contact }) {
  if (!contact.facebook && !contact.instagram) return null;
  return (
    <div className="sf-footer__social" aria-label="Κοινωνικά δίκτυα">
      {contact.facebook ? (
        <a href={contact.facebook} target="_blank" rel="noopener noreferrer" aria-label="Facebook">
          <span className="material-symbols-outlined text-[18px]" aria-hidden>
            public
          </span>
        </a>
      ) : null}
      {contact.instagram ? (
        <a href={contact.instagram} target="_blank" rel="noopener noreferrer" aria-label="Instagram">
          <span className="material-symbols-outlined text-[18px]" aria-hidden>
            photo_camera
          </span>
        </a>
      ) : null}
    </div>
  );
}

function ExploreLinks({ tripsEnabled, rentEnabled, showFleet, className = '' }) {
  const { t } = useRentLang();
  const rentOnly = Boolean(rentEnabled && !tripsEnabled);
  return (
    <ul className={`sf-footer__list ${className}`.trim()}>
      {tripsEnabled ? (
        <li>
          <a href="#search-results">{t('trips')}</a>
        </li>
      ) : null}
      {rentEnabled && !rentOnly ? (
        <li>
          <Link to="/rent">{t('rentals')}</Link>
        </li>
      ) : null}
      {rentOnly ? (
        <li>
          <a href="#rent-guest-fleet">{t('fleet')}</a>
        </li>
      ) : null}
      {showFleet ? (
        <li>
          <a href="#our-fleet">Στόλος λεωφορείων</a>
        </li>
      ) : null}
      {tripsEnabled ? (
        <li>
          <Link to="/my-booking">{t('my_booking')}</Link>
        </li>
      ) : null}
      {rentOnly ? (
        <li>
          <a href="#rent-guest-search">{t('book')}</a>
        </li>
      ) : null}
      <li>
        <Link to="/wallet">My Wallet</Link>
      </li>
      <li>
        <Link to="/contact">{t('contact')}</Link>
      </li>
    </ul>
  );
}

function LegalLinks({ siteAppearance, className = '' }) {
  const a = siteAppearance && typeof siteAppearance === 'object' ? siteAppearance : {};
  const privacyLabel = String(a.footer_privacy_label || '').trim() || 'Πολιτική Απορρήτου';
  const privacyUrl = String(a.footer_privacy_url || '').trim() || '#';
  const termsLabel = String(a.footer_terms_label || '').trim() || 'Όροι Χρήσης';
  const termsUrl = String(a.footer_terms_url || '').trim() || '#';
  const cookiesLabel = String(a.footer_cookies_label || '').trim() || 'Πολιτική Cookies';
  const cookiesUrl = String(a.footer_cookies_url || '').trim() || privacyUrl || '#';
  return (
    <ul className={`sf-footer__list ${className}`.trim()}>
      <li>
        <a href={privacyUrl}>{privacyLabel}</a>
      </li>
      <li>
        <a href={termsUrl}>{termsLabel}</a>
      </li>
      <li>
        <a href={cookiesUrl}>{cookiesLabel}</a>
      </li>
    </ul>
  );
}

function FooterOfficeLogin({ tone = 'light' }) {
  if (typeof window !== 'undefined' && !isTenantStorefrontHost()) {
    return null;
  }
  return <OfficeLoginLink variant={tone === 'dark' ? 'dark' : 'light'} density="footer" />;
}

export default function StorefrontFooter({
  siteAppearance,
  templateId = 'classic_columns',
  tripsEnabled = true,
  rentEnabled = false,
}) {
  const { t, lang } = useRentLang();

  const brand = resolveOfficeBrand(siteAppearance);
  const contact = resolveFooterContact(siteAppearance);
  const rentOnly = Boolean(rentEnabled && !tripsEnabled);
  const showFleet = tripsEnabled && siteAppearance?.show_fleet_section !== false;
  const tagline =
    String(siteAppearance.footer_tagline || '').trim() ||
    (tripsEnabled
      ? brand.displayName
        ? `${brand.displayName} — οργανωμένες εκδρομές με λεωφορείο.`
        : 'Οργανωμένες εκδρομές με λεωφορείο — από το γραφείο σας, στον προορισμό.'
      : brand.displayName
        ? `${brand.displayName} — καθαρά οχήματα και ξεκάθαροι όροι στην παραλαβή.`
        : 'Το γραφείο σας — καθαρά οχήματα και ξεκάθαροι όροι στην παραλαβή.');

  // Prefer the modern multi-column layout for classic + contact-forward templates.
  if (
    templateId === 'classic_columns' ||
    templateId === 'split_contact' ||
    !templateId
  ) {
    return (
      <footer id="contact" className="sf-footer">
        <div className="sf-footer__aurora" aria-hidden />
        <div className="sf-footer__inner">
          <div className="sf-footer__hook">
            <p className="sf-footer__hook-kicker">
              {rentOnly ? (lang === 'en' ? 'Ready for the next drive?' : 'Έτοιμοι για την επόμενη διαδρομή;') : t('ready_next_trip')}
            </p>
            <p className="sf-footer__hook-text">
              {tripsEnabled
                ? 'Δείτε το πρόγραμμα του γραφείου, διαλέξτε ημερομηνία και ταξιδέψτε μαζί μας.'
                : rentOnly
                  ? 'Δείτε τον στόλο του γραφείου, διαλέξτε ημερομηνίες και κλείστε online.'
                  : 'Μιλήστε μαζί μας για την εκδρομή σας — το γραφείο είναι δίπλα σας σε κάθε χιλιόμετρο.'}
            </p>
            <div className="sf-footer__hook-actions">
              {tripsEnabled ? (
                <a href="#search-results" className="sf-footer__hook-cta">
                  {t('see_trips')}
                </a>
              ) : null}
              {rentOnly ? (
                <a href="#rent-guest-fleet" className="sf-footer__hook-cta">
                  {t('see_vehicles_cta')}
                </a>
              ) : null}
              <Link to="/contact" className="sf-footer__hook-link">
                Επικοινωνία
              </Link>
            </div>
          </div>

          <div className="sf-footer__grid">
            <div className="sf-footer__brand-col">
              <FooterBrandBlock siteAppearance={siteAppearance} tone="light" tagline={tagline} />
              <SocialRow contact={contact} />
            </div>

            <div>
              <p className="sf-footer__heading">{t('navigation')}</p>
              <ExploreLinks
                tripsEnabled={tripsEnabled}
                rentEnabled={rentEnabled}
                showFleet={showFleet}
              />
            </div>

            <div>
              <p className="sf-footer__heading">{t('contact')}</p>
              <ContactLines contact={contact} tone="light" />
            </div>

            <div>
              <p className="sf-footer__heading">{t('legal')}</p>
              <LegalLinks siteAppearance={siteAppearance} />
            </div>
          </div>

          <div className="sf-footer__bottom">
            <p className="sf-footer__copy">
              {brand.copyright ||
                (brand.displayName ? `© ${new Date().getFullYear()} ${brand.displayName}` : '')}
            </p>
            <div className="sf-footer__bottom-links">
              <Link to="/contact">Φόρμα επικοινωνίας</Link>
              <FooterOfficeLogin tone="light" />
            </div>
          </div>
        </div>
      </footer>
    );
  }

  if (templateId === 'minimal_center') {
    return (
      <footer id="contact" className="scroll-mt-24 bg-surface-container-lowest py-16 border-t border-surface-container text-center">
        <div className="max-w-container-max mx-auto px-4 sm:px-margin-desktop flex flex-col items-center">
          <FooterBrandBlock siteAppearance={siteAppearance} tagline={tagline} />
          <div className="mt-8 max-w-md w-full text-left sm:text-center">
            <p className="sf-footer__heading sm:!text-center">{t('contact')}</p>
            <ContactLines contact={contact} />
          </div>
          <div className="mt-8 flex flex-wrap justify-center gap-6 text-sm text-secondary">
            <LegalLinks siteAppearance={siteAppearance} className="!flex-row !gap-6" />
          </div>
          <div className="mt-8">
            <FooterOfficeLogin />
          </div>
        </div>
      </footer>
    );
  }

  if (templateId === 'dark_band') {
    return (
      <footer id="contact" className="scroll-mt-24 bg-slate-950 text-white py-16">
        <div className="max-w-container-max mx-auto px-4 sm:px-margin-desktop">
          <div className="grid md:grid-cols-3 gap-10">
            <div>
              <FooterBrandBlock siteAppearance={siteAppearance} tone="dark" tagline={tagline} />
              <SocialRow contact={contact} />
            </div>
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.08em] text-white/45 mb-3">
                Επικοινωνία
              </p>
              <ContactLines contact={contact} tone="dark" />
            </div>
            <div className="space-y-6">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.08em] text-white/45 mb-3">
                  Πλοήγηση
                </p>
                <ExploreLinks
                  tripsEnabled={tripsEnabled}
                  rentEnabled={rentEnabled}
                  showFleet={showFleet}
                  className="[&_a]:text-white/80"
                />
              </div>
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.08em] text-white/45 mb-3">
                  Νομικά
                </p>
                <LegalLinks siteAppearance={siteAppearance} className="[&_a]:text-white/80" />
              </div>
            </div>
          </div>
          <div className="mt-10 pt-4 border-t border-white/10 flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-white/55">
              {brand.copyright ||
                (brand.displayName ? `© ${new Date().getFullYear()} ${brand.displayName}` : '')}
            </p>
            <FooterOfficeLogin tone="dark" />
          </div>
        </div>
      </footer>
    );
  }

  if (templateId === 'newsletter_cta') {
    return (
      <footer id="contact" className="scroll-mt-24 bg-gradient-to-b from-surface-container-lowest to-slate-100 border-t py-16">
        <div className="max-w-container-max mx-auto px-4 sm:px-margin-desktop">
          <div className="rounded-3xl bg-slate-900 text-white p-8 md:p-10 mb-12 flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div>
              <p className="text-xl font-bold mb-1">{t('stay_updated')}</p>
              <p className="text-white/70 text-sm">Νέες εκδρομές και προσφορές στο inbox σας.</p>
            </div>
            <div className="flex gap-2 w-full md:w-auto">
              <input
                type="email"
                placeholder="email@example.com"
                className="flex-1 md:w-64 px-4 py-3 rounded-full text-slate-900 text-sm"
                readOnly
                aria-label="Newsletter email"
              />
              <button type="button" className="px-6 py-3 rounded-full bg-sky-500 font-bold text-sm shrink-0">
                Εγγραφή
              </button>
            </div>
          </div>
          <div className="grid md:grid-cols-3 gap-8">
            <FooterBrandBlock siteAppearance={siteAppearance} tagline={tagline} />
            <div>
              <p className="sf-footer__heading">{t('contact')}</p>
              <ContactLines contact={contact} />
            </div>
            <div>
              <p className="sf-footer__heading">{t('legal')}</p>
              <LegalLinks siteAppearance={siteAppearance} />
            </div>
          </div>
          <div className="mt-8 flex justify-end">
            <FooterOfficeLogin />
          </div>
        </div>
      </footer>
    );
  }

  if (templateId === 'compact_inline') {
    const logoSrc = brand.hasLogo ? resolveSiteAssetUrl(brand.logoUrl) : '';
    return (
      <footer id="contact" className="scroll-mt-24 bg-surface-container-low py-8 border-t">
        <div className="max-w-container-max mx-auto px-4 sm:px-margin-desktop space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-sm text-secondary">
            <div className="flex items-center gap-3 min-w-0">
              {logoSrc ? (
                <OfficeLogoMark
                  src={logoSrc}
                  alt={brand.displayName || 'Logo'}
                  appearance={siteAppearance}
                />
              ) : brand.displayName ? (
                <span className="font-bold text-on-surface">{brand.displayName}</span>
              ) : null}
              {brand.copyright ? <span className="truncate">· {brand.copyright}</span> : null}
            </div>
            <div className="flex flex-wrap items-center gap-4">
              <LegalLinks siteAppearance={siteAppearance} className="!flex-row !gap-4" />
              <FooterOfficeLogin />
            </div>
          </div>
          <div className="pt-2 border-t border-black/[0.05]">
            <p className="sf-footer__heading">{t('contact')}</p>
            <ContactLines contact={contact} />
          </div>
        </div>
      </footer>
    );
  }

  // Fallback → same modern classic
  return (
    <footer id="contact" className="sf-footer">
      <div className="sf-footer__inner">
        <div className="sf-footer__grid">
          <FooterBrandBlock siteAppearance={siteAppearance} tagline={tagline} />
          <div>
            <p className="sf-footer__heading">{t('navigation')}</p>
            <ExploreLinks tripsEnabled={tripsEnabled} rentEnabled={rentEnabled} showFleet={showFleet} />
          </div>
          <div>
            <p className="sf-footer__heading">{t('contact')}</p>
            <ContactLines contact={contact} />
          </div>
          <div>
            <p className="sf-footer__heading">{t('legal')}</p>
            <LegalLinks siteAppearance={siteAppearance} />
          </div>
        </div>
        <div className="sf-footer__bottom">
          <p className="sf-footer__copy">
            {brand.copyright ||
              (brand.displayName ? `© ${new Date().getFullYear()} ${brand.displayName}` : '')}
          </p>
          <FooterOfficeLogin />
        </div>
      </div>
    </footer>
  );
}
