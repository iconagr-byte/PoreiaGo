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
import { usePreviewDesignMode } from '../storefront/preview/PreviewDesignMode.jsx';
import { resolveRentAppBranding } from '../../lib/rental/rentAppBranding.js';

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
  logoBgColor,
  logoShadow,
  logoZoomPct,
  logoShape,
  logoFit,
  showName = true,
  showLogo = true,
  hideFallbackBadge = false,
  heroAlign = 'left',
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
  const preview = usePreviewDesignMode();
  const liveBrand = preview?.form
    ? resolveRentAppBranding(preview.form, { guest: true })
    : null;
  const brandShowName = liveBrand ? liveBrand.showName : showName;
  const brandShowLogo = liveBrand ? liveBrand.showLogoInHero !== false : showLogo;
  const brandHideBadge = liveBrand ? liveBrand.hideFallbackBadge === true : hideFallbackBadge;
  const brandLogoUrl = liveBrand ? liveBrand.logoUrl : logoUrl;
  const brandAlign = liveBrand?.heroAlign || heroAlign || 'left';
  const liveSliderAppearance = preview?.form || siteAppearance;

  const rawTitle = String((liveBrand && liveBrand.title) || title || '').trim();
  const rawAccent = String((liveBrand && liveBrand.titleAccent) || titleAccent || '').trim();
  const headline =
    !rawTitle || rawTitle === RENT_GUEST_HERO.title ? defaults.title : rawTitle;
  const accent =
    !rawAccent || rawAccent === RENT_GUEST_HERO.titleAccent
      ? defaults.titleAccent
      : rawAccent;
  const subtitle = String((liveBrand && liveBrand.copy) || copy || '').trim();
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
  const slider = readPageSlider(liveSliderAppearance, 'rent');
  const openHeroStudio = (e) => {
    if (!preview?.enabled || !preview.openBlock) return;
    if (e.target.closest?.('.rent-hero-search-slot, a, button, input, select, textarea, label')) {
      return;
    }
    e.preventDefault();
    preview.openBlock({
      sectionId: 'rent-hero',
      instanceId: 'rent-hero',
      title: 'Hero',
    });
  };

  const heroMode = String(heroStyle || 'coastal').trim().toLowerCase() || 'coastal';
  const heroLayout = String(heroLayoutProp || 'strip').trim().toLowerCase() || 'strip';
  const photoSrc = String(heroImageUrl || '').trim() || RENT_GUEST_HERO_IMAGE;

  return (
    <section
      className={`rent-hero rent-hero--landing rent-hero--booking rent-hero--bookfirst rent-hero--${heroMode} rent-hero-layout--${heroLayout}${
        preview?.enabled ? ' pdw-click-block' : ''
      }`}
      data-rent-hero={heroMode}
      data-rent-hero-layout={heroLayout}
      aria-label={t('rental_aria')}
      data-pdw-block={preview?.enabled ? '1' : undefined}
      onClick={preview?.enabled ? openHeroStudio : undefined}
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
        <div
          className={`rent-hero-booking-brand${
            brandAlign === 'center' ? ' rent-hero-booking-brand--center' : ''
          }${preview?.enabled ? ' pdw-click-block' : ''}`}
          data-pdw-block={preview?.enabled ? '1' : undefined}
          onClick={
            preview?.enabled && preview.openBlock
              ? (e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  preview.openBlock({
                    sectionId: 'rent-brand',
                    instanceId: 'rent-hero-brand',
                    title: liveBrand?.brandLabel || brandLabel || 'Header',
                  });
                }
              : undefined
          }
        >
          <RentBrandMark
            label={liveBrand?.brandLabel || brandLabel}
            logoUrl={brandLogoUrl}
            showName={brandShowName}
            showLogo={brandShowLogo}
            hideFallbackBadge={brandHideBadge}
            subtitle={liveBrand?.brandSubtitle || brandSubtitle}
            variant="onDark"
            logoHeightPx={liveBrand?.logoHeroHeightPx ?? logoHeightPx}
            logoMaxWidthPx={liveBrand?.logoHeroMaxWidthPx ?? logoMaxWidthPx}
            logoSurface="hero"
            logoRadiusPx={liveBrand?.logoRadiusPx ?? logoRadiusPx}
            logoPaddingPx={liveBrand?.logoPaddingPx ?? logoPaddingPx}
            logoBgMode={liveBrand?.logoBgMode || logoBgMode}
            logoBgColor={liveBrand?.logoBgColor || logoBgColor}
            logoShadow={liveBrand?.logoShadow ?? logoShadow}
            logoZoomPct={liveBrand?.logoZoomPct ?? logoZoomPct}
            logoShape={liveBrand?.logoShape || logoShape}
            logoFit={liveBrand?.logoFit || logoFit}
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
