import { useMemo } from 'react';
import {
  RENT_GUEST_HERO,
  RENT_GUEST_HERO_IMAGE,
  resolveRentGuestHeroBenefits,
} from '../../lib/rental/rentGuestHero.js';
import { rentHeroDefaults } from '../../lib/rental/rentI18n.js';
import { useRentLang } from '../../hooks/useRentLang.js';
import { readPageSlider } from '../../lib/homepage/pageSlider.js';
import SiteHeroSlider from '../shared/SiteHeroSlider.jsx';
import RentBrandMark from './RentBrandMark.jsx';

/**
 * Full-bleed guest /rent hero — book-first: brand, short welcome, search card.
 * Benefits stay out of the first viewport (hero budget).
 */
export default function RentGuestHero({
  brandLabel = 'Poreiago Rent',
  logoUrl = '',
  brandSubtitle = '',
  logoHeightPx,
  logoMaxWidthPx,
  logoRadiusPx,
  logoPaddingPx,
  logoBgMode,
  logoShadow,
  heroStyle = 'coastal',
  heroLayout: heroLayoutProp = 'strip',
  heroImageUrl = '',
  title,
  titleAccent,
  copy,
  welcomeName = '',
  showBenefits = false,
  benefits: benefitsProp,
  siteAppearance,
  children,
} = {}) {
  const { lang, t } = useRentLang();
  const defaults = rentHeroDefaults(lang);

  const rawTitle = String(title || '').trim();
  const rawAccent = String(titleAccent || '').trim();
  const headline =
    !rawTitle || rawTitle === RENT_GUEST_HERO.title ? defaults.title : rawTitle;
  const accent =
    !rawAccent || rawAccent === RENT_GUEST_HERO.titleAccent
      ? defaults.titleAccent
      : rawAccent;
  const subtitle = String(copy || '').trim();
  const guestFirst = String(welcomeName || '')
    .trim()
    .split(/\s+/)[0];
  const welcomeLine = guestFirst
    ? t('welcome_named', { name: guestFirst })
    : t('welcome_guest');
  const benefits = useMemo(() => {
    if (!showBenefits) return [];
    const resolved = resolveRentGuestHeroBenefits(benefitsProp, { allowEmpty: true });
    if (resolved.length) return resolved;
    return defaults.benefits;
  }, [benefitsProp, showBenefits, defaults.benefits]);
  const slider = readPageSlider(siteAppearance, 'rent');

  const heroMode = String(heroStyle || 'coastal').trim().toLowerCase() || 'coastal';
  const heroLayout = String(heroLayoutProp || 'strip').trim().toLowerCase() || 'strip';
  const photoSrc = String(heroImageUrl || '').trim() || RENT_GUEST_HERO_IMAGE;

  return (
    <section
      className={`rent-hero rent-hero--landing rent-hero--booking rent-hero--bookfirst rent-hero--${heroMode} rent-hero-layout--${heroLayout}`}
      data-rent-hero={heroMode}
      data-rent-hero-layout={heroLayout}
      aria-label={t('rental_aria')}
    >
      <div className="rent-hero-media" aria-hidden={!slider.enabled}>
        {slider.enabled ? (
          <SiteHeroSlider
            slides={slider.slides}
            autoplay={slider.autoplay}
            intervalSec={slider.interval_sec}
            options={slider.options}
            variant="media"
            accent="rent"
            ariaLabel={t('rental_aria')}
            className="rent-hero-slider"
          />
        ) : (
          <img
            key={photoSrc}
            src={photoSrc}
            alt=""
            width={3840}
            height={2160}
            decoding="async"
            fetchPriority="high"
          />
        )}
        <div className="rent-hero-shade rent-hero-shade--x" />
        <div className="rent-hero-shade rent-hero-shade--y" />
        <div className="rent-hero-shade rent-hero-shade--bluefade" aria-hidden />
        <div className="rent-hero-shade rent-hero-shade--booking" />
      </div>

      <div className="rent-hero-landing-inner rent-hero-booking-inner">
        <div className="rent-hero-booking-brand">
          <RentBrandMark
            label={brandLabel}
            logoUrl={logoUrl}
            showName
            subtitle={brandSubtitle}
            variant="onDark"
            logoHeightPx={logoHeightPx}
            logoMaxWidthPx={logoMaxWidthPx}
            logoRadiusPx={logoRadiusPx}
            logoPaddingPx={logoPaddingPx}
            logoBgMode={logoBgMode}
            logoShadow={logoShadow}
          />
        </div>

        <p className="rent-hero-welcome">{welcomeLine}</p>

        <h1 className="rent-hero-landing-title rent-hero-booking-title">
          <span className="rent-hero-title-main">{headline}</span>
          {accent ? <span className="rent-hero-accent">{accent}</span> : null}
        </h1>

        {subtitle ? <p className="rent-hero-landing-copy rent-hero-booking-copy">{subtitle}</p> : null}

        {benefits.length ? (
          <ul className="rent-hero-benefits" aria-label={t('why_us')}>
            {benefits.map((item) => (
              <li key={item}>
                <span className="material-symbols-outlined" aria-hidden>
                  check_circle
                </span>
                <span>{item}</span>
              </li>
            ))}
          </ul>
        ) : null}

        {children ? <div className="rent-hero-search-slot">{children}</div> : null}
      </div>
    </section>
  );
}
