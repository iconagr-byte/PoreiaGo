import { Link } from 'react-router-dom';
import { resolveOfficeBrand } from '../../../lib/branding/officeBrand.js';
import { resolveFooterContact } from '../../../lib/storefront/footerContact.js';
import OfficeLoginLink from '../../storefront/OfficeLoginLink.jsx';
import { useRentLang } from '../../../hooks/useRentLang.js';

function scrollToId(id) {
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

export default function GraphiteDriveFooter({ siteAppearance = {}, brandLabel = '' } = {}) {
  const { t } = useRentLang();
  const brand = resolveOfficeBrand(siteAppearance);
  const contact = resolveFooterContact(siteAppearance);
  const officeName =
    String(brandLabel || '').trim() ||
    String(siteAppearance.rent_office_name || '').trim() ||
    brand.displayName ||
    brand.name ||
    'Rent';
  const privacyUrl = String(siteAppearance.footer_privacy_url || '').trim() || '#';
  const termsUrl = String(siteAppearance.footer_terms_url || '').trim() || '#';
  const privacyLabel = String(siteAppearance.footer_privacy_label || '').trim() || t('yd_privacy');
  const termsLabel = String(siteAppearance.footer_terms_label || '').trim() || t('yd_terms');
  const year = new Date().getFullYear();

  return (
    <footer className="yd-footer">
      <div className="yd-footer-inner">
        <div className="yd-footer-col">
          <h2>{t('yd_rent')}</h2>
          <button type="button" onClick={() => scrollToId('rent-guest-fleet')}>
            {t('fleet')}
          </button>
          <Link to="/rent/my-booking">{t('my_booking')}</Link>
          <Link to="/wallet?tab=rentals">{t('yd_wallet')}</Link>
          <Link to="/wallet?tab=rentals">{t('yd_checkin')}</Link>
        </div>
        <div className="yd-footer-col">
          <h2>{t('services')}</h2>
          <button type="button" onClick={() => scrollToId('yd-services')}>
            {t('services')}
          </button>
          <button type="button" onClick={() => scrollToId('yd-locations')}>
            {t('yd_locations')}
          </button>
          <Link to="/contact">{t('contact')}</Link>
        </div>
        <div className="yd-footer-col">
          <h2>{t('yd_info')}</h2>
          {termsUrl !== '#' ? <a href={termsUrl}>{termsLabel}</a> : <span>{termsLabel}</span>}
          {privacyUrl !== '#' ? <a href={privacyUrl}>{privacyLabel}</a> : <span>{privacyLabel}</span>}
          <button type="button" onClick={() => scrollToId('yd-trust')}>
            {t('yd_faq')}
          </button>
        </div>
        <div className="yd-footer-col">
          <h2>{t('contact')}</h2>
          {contact.phone ? (
            <a href={`tel:${contact.phone.replace(/[^\d+]/g, '')}`}>{contact.phone}</a>
          ) : null}
          {contact.email ? <a href={`mailto:${contact.email}`}>{contact.email}</a> : null}
          {contact.address ? <span>{contact.address}</span> : null}
          {!contact.phone && !contact.email ? <Link to="/contact">{t('contact')}</Link> : null}
        </div>
      </div>
      <div className="yd-footer-bottom">
        <p>
          © {year} {officeName}. {t('yd_copyright')}
        </p>
        <div className="yd-footer-legal">
          {termsUrl !== '#' ? <a href={termsUrl}>{termsLabel}</a> : null}
          {privacyUrl !== '#' ? <a href={privacyUrl}>{privacyLabel}</a> : null}
          <OfficeLoginLink variant="dark" />
        </div>
      </div>
    </footer>
  );
}
