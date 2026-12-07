import { resolveSiteAssetUrl } from '../../services/siteAppearanceApi.js';
import { readPageSlider } from '../../lib/homepage/pageSlider.js';
import { heroFocalCss } from '../../lib/homepage/heroFocal.js';
import {
  heroBackgroundSize,
  heroMinHeightCss,
} from '../../lib/homepage/heroPhoto.js';
import SiteHeroSlider from '../shared/SiteHeroSlider.jsx';
import { usePreviewDesignMode } from './preview/PreviewDesignMode.jsx';

function HeroMedia({ siteAppearance, heroUrl }) {
  const slider = readPageSlider(siteAppearance, 'home');
  const focal = heroFocalCss(siteAppearance?.hero_image_focal || 'center');
  const fit = heroBackgroundSize(siteAppearance);
  if (slider.enabled) {
    return (
      <div className="absolute inset-0" data-pdw-hero-photo="">
      <SiteHeroSlider
        slides={slider.slides}
        autoplay={slider.autoplay}
        intervalSec={slider.interval_sec}
        options={slider.options}
        variant="media"
        accent="bus"
        ariaLabel="Hero slider εκδρομών"
      />
      </div>
    );
  }
  return (
    <div
      data-pdw-hero-photo=""
      className="absolute inset-0 bg-no-repeat"
      style={{
        backgroundImage: `url('${heroUrl}')`,
        backgroundPosition: focal,
        backgroundSize: fit,
      }}
      aria-hidden
    />
  );
}

/**
 * Fade-to-black hero wash removed — photo shows clean edge-to-edge.
 * Overlay strength is kept in appearance for Page Studio, but no black
 * gradient is painted on the live storefront.
 */
function HeroOverlays() {
  return null;
}

export default function StorefrontHero({
  siteAppearance,
  templateId = 'fullscreen_overlay',
  searchForm,
  /** Override bus demo fallback (rent-only offices use coastal sea hero). */
  imageFallback = '/images/hero-bus-achillio.png',
}) {
  const previewCtx = usePreviewDesignMode();
  // Page Studio draft wins so photo/carousel edits paint live in ?preview=1.
  const appearance =
    previewCtx?.enabled && previewCtx.form
      ? { ...siteAppearance, ...previewCtx.form }
      : siteAppearance;

  const heroUrl =
    resolveSiteAssetUrl(appearance.hero_image_url) || imageFallback;
  const sliderOn = readPageSlider(appearance, 'home').enabled;
  const minHeight = heroMinHeightCss(appearance, 820);
  const compactMinHeight = heroMinHeightCss(
    {
      ...appearance,
      hero_height_vh: Math.min(70, appearance?.hero_height_vh ?? 70),
    },
    640,
  );
  const focal = heroFocalCss(appearance?.hero_image_focal || 'center');
  const fit = heroBackgroundSize(appearance);

  const openHeroStudio = (e) => {
    if (!previewCtx?.enabled || !previewCtx.openBlock) return;
    if (e.target.closest?.('.sf-preview-builder, .sf-studio')) return;
    if (e.target.closest?.('[data-pdw-hero-copy], h1')) {
      e.preventDefault();
      e.stopPropagation();
      previewCtx.openBlock({
        sectionId: 'hero',
        instanceId: 'hero-copy',
        title: 'Κείμενα hero',
        initialTab: 'copy',
      });
      return;
    }
    if (e.target.closest?.('input, select, textarea, button, label, a')) return;
    e.preventDefault();
    e.stopPropagation();
    const onPhoto = e.target.closest?.('[data-pdw-hero-photo]');
    if (sliderOn && onPhoto) {
      previewCtx.openBlock({
        sectionId: 'slider',
        instanceId: 'hero-slider',
        title: 'Slider',
      });
      return;
    }
    previewCtx.openBlock({
      sectionId: 'hero',
      instanceId: 'hero-photo',
      title: 'Hero',
      initialTab: 'photo',
    });
  };
  const studioProps = previewCtx?.enabled
    ? { 'data-pdw-block': '1', onClick: openHeroStudio }
    : {};
  const studioClass = previewCtx?.enabled ? ' pdw-click-block' : '';

  const badge = appearance.hero_badge ? (
    <span data-pdw-hero-copy="" className="inline-flex items-center gap-2 px-4 py-1.5 bg-white/10 text-white/95 font-bold text-[11px] uppercase tracking-[0.2em] rounded-full mb-6 border border-white/20 backdrop-blur-md">
      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
      {appearance.hero_badge}
    </span>
  ) : null;

  const titleBlock = (
    <div className="contents" data-pdw-hero-copy="">
      <h1 className="text-[1.75rem] sm:text-3xl md:text-[2rem] lg:text-[2.25rem] font-display-md font-bold text-white mb-5 leading-snug tracking-tight">
        {appearance.hero_title}
        {appearance.hero_title_accent && (
          <>
            {' '}
            <span className="text-sky-300">{appearance.hero_title_accent}</span>
          </>
        )}
      </h1>
      {appearance.hero_subtitle && (
        <p className="text-base md:text-lg text-white/80 font-body-md mb-8 max-w-xl leading-relaxed">
          {appearance.hero_subtitle}
        </p>
      )}
    </div>
  );

  if (templateId === 'split_left') {
    return (
      <section className={`relative grid md:grid-cols-2 bg-slate-950${studioClass}`} style={{ minHeight }} {...studioProps}>
        <div className="flex items-center px-margin-desktop py-28 lg:py-32 pt-36 order-2 md:order-1">
          <div className="max-w-xl">
            {badge}
            {titleBlock}
            {searchForm}
          </div>
        </div>
        <div className="relative min-h-[40vh] md:min-h-full order-1 md:order-2 overflow-hidden">
          {sliderOn ? (
            <HeroMedia siteAppearance={appearance} heroUrl={heroUrl} />
          ) : (
            <div
              className="absolute inset-0 bg-no-repeat"
              style={{
                backgroundImage: `url('${heroUrl}')`,
                backgroundPosition: focal,
                backgroundSize: fit,
              }}
            />
          )}
        </div>
      </section>
    );
  }

  if (templateId === 'centered_compact') {
    return (
      <section
        className={`relative flex items-center justify-center px-margin-desktop overflow-hidden bg-slate-900${studioClass}`}
        style={{ minHeight: compactMinHeight }}
        {...studioProps}
      >
        <div className="absolute inset-0 opacity-40">
          <HeroMedia siteAppearance={appearance} heroUrl={heroUrl} />
        </div>
        <HeroOverlays />
        <div className="relative z-10 w-full max-w-3xl mx-auto text-center py-32 pt-40">
          <div className="flex flex-col items-center">
            {badge}
            <h1 className="text-3xl md:text-4xl font-bold text-white mb-4 leading-tight">
              {appearance.hero_title}
              {appearance.hero_title_accent && (
                <span className="block text-sky-300 mt-2">{appearance.hero_title_accent}</span>
              )}
            </h1>
            {appearance.hero_subtitle && (
              <p className="text-white/75 mb-8 max-w-lg" data-pdw-hero-copy="">{appearance.hero_subtitle}</p>
            )}
          </div>
          <div className="text-left">{searchForm}</div>
        </div>
      </section>
    );
  }

  if (templateId === 'bottom_search') {
    return (
      <section
        className={`relative flex flex-col justify-end px-margin-desktop overflow-hidden${studioClass}`}
        style={{ minHeight: heroMinHeightCss(appearance, 880) }}
        {...studioProps}
      >
        <HeroMedia siteAppearance={appearance} heroUrl={heroUrl} />
        <HeroOverlays />
        <div className="relative z-10 w-full max-w-container-max mx-auto pb-12 pt-36">
          <div className="max-w-2xl mb-8">
            {badge}
            {titleBlock}
          </div>
          {searchForm}
        </div>
      </section>
    );
  }

  if (templateId === 'gradient_mesh') {
    return (
      <section
        className={`relative flex items-center px-margin-desktop overflow-hidden bg-gradient-to-br from-indigo-950 via-violet-900 to-sky-900${studioClass}`}
        style={{ minHeight: heroMinHeightCss(appearance, 760) }}
        {...studioProps}
      >
        <div className="absolute inset-0 opacity-20 mix-blend-overlay">
          <HeroMedia siteAppearance={appearance} heroUrl={heroUrl} />
        </div>
        <div className="absolute top-1/4 -left-20 w-96 h-96 bg-sky-400/30 rounded-full blur-3xl" />
        <div className="absolute bottom-0 right-0 w-[28rem] h-[28rem] bg-violet-500/25 rounded-full blur-3xl" />
        <div className="relative z-10 w-full max-w-container-max mx-auto py-32 pt-40">
          <div className="max-w-2xl">
            {badge}
            {titleBlock}
            {searchForm}
          </div>
        </div>
      </section>
    );
  }

  if (templateId === 'card_inset') {
    return (
      <section className={`relative px-margin-desktop py-28 lg:py-32 pt-36 bg-slate-100${studioClass}`} {...studioProps}>
        <div
          className="max-w-container-max mx-auto rounded-[40px] overflow-hidden shadow-2xl border border-black/[0.06] flex items-center relative"
          style={{ minHeight: heroMinHeightCss(appearance, 680) }}
        >
          <HeroMedia siteAppearance={appearance} heroUrl={heroUrl} />
          <HeroOverlays />
          <div className="relative z-10 p-8 md:p-14 max-w-2xl">
            {badge}
            {titleBlock}
            {searchForm}
          </div>
        </div>
      </section>
    );
  }

  // fullscreen_overlay (default)
  // overflow-x only — overflow-y:hidden clipped hero title/search on short phones.
  return (
    <section
      className={`sf-hero-fullscreen relative w-full flex items-center justify-center px-4 sm:px-margin-desktop overflow-x-clip${studioClass}`}
      style={{ minHeight }}
      {...studioProps}
    >
      <HeroMedia siteAppearance={appearance} heroUrl={heroUrl} />
      <HeroOverlays />
      <div className="sf-hero-copy relative z-10 w-full max-w-container-max mx-auto py-16 sm:py-28 lg:py-32 pt-28 sm:pt-36">
        <div className="max-w-2xl min-w-0">
          {badge}
          {titleBlock}
          {searchForm}
        </div>
      </div>
    </section>
  );
}
