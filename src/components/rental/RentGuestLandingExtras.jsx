import { RENT_SERVICE_FEATURES, rentServiceCopy } from '../../lib/rental/rentServicesCatalog.js';
import { rentHomeSteps, rentHomeTrust } from '../../lib/rental/rentI18n.js';
import { useRentLang } from '../../hooks/useRentLang.js';
import '../../styles/rent-marketing-showcase.css';

const TRUST_TONE = ['teal', 'sky', 'mint', 'cyan'];
const TRUST_VISUAL = ['shield', 'chat', 'sos', 'check'];

function TrustVisual({ kind, t }) {
  if (kind === 'chat') {
    return (
      <div className="rent-stripe-viz rent-stripe-viz--chat" aria-hidden>
        <div className="rent-stripe-bubbles">
          <span>{t('viz_office_here')}</span>
          <span className="is-reply">{t('viz_pickup_q')}</span>
          <span>{t('viz_ready')}</span>
        </div>
      </div>
    );
  }
  if (kind === 'sos') {
    return (
      <div className="rent-stripe-viz rent-stripe-viz--sos" aria-hidden>
        <div className="rent-stripe-sos">
          <span className="material-symbols-outlined">health_and_safety</span>
          <strong>24/7</strong>
          <p>{t('viz_roadside_pass')}</p>
        </div>
      </div>
    );
  }
  if (kind === 'check') {
    return (
      <div className="rent-stripe-viz rent-stripe-viz--check" aria-hidden>
        <div className="rent-stripe-check">
          <ul>
            <li className="is-done">{t('viz_fuel')}</li>
            <li className="is-done">{t('viz_km')}</li>
            <li>{t('viz_photos')}</li>
          </ul>
        </div>
      </div>
    );
  }
  return (
    <div className="rent-stripe-viz rent-stripe-viz--shield" aria-hidden>
      <div className="rent-stripe-shield">
        <span className="material-symbols-outlined">verified_user</span>
        <strong>CDW / SCDW</strong>
        <p>{t('viz_terms')}</p>
      </div>
    </div>
  );
}

/**
 * Guest landing body — Stripe-inspired feature bands (hero teal theme).
 */
export default function RentGuestLandingExtras({
  brandLabel = 'Γραφείο',
  onRequireLogin,
  onStartSearch,
} = {}) {
  const { lang, t } = useRentLang();
  const services = RENT_SERVICE_FEATURES.slice(0, 4);
  const trustItems = rentHomeTrust(lang);
  const steps = rentHomeSteps(lang);
  const startSearch =
    typeof onStartSearch === 'function'
      ? onStartSearch
      : () => {
          document
            .getElementById('rent-guest-search')
            ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        };

  return (
    <div className="rent-land rent-land--stripe">
      <section className="rent-stripe-session" aria-label={t('guarantees')}>
        <div className="rent-stripe-inner">
          <header className="rent-stripe-head">
            <p className="rent-stripe-kicker">{t('why_us')}</p>
            <h2 className="rent-stripe-title">{t('why_us_title')}</h2>
            <p className="rent-stripe-sub">{t('why_us_sub')}</p>
          </header>

          <div className="rent-stripe-bento rent-stripe-bento--trust" role="list">
            {trustItems.map((item, i) => (
              <article
                key={item.label}
                className={`rent-stripe-card rent-stripe-card--quarter rent-stripe-card--${TRUST_TONE[i] || 'teal'}`}
                role="listitem"
              >
                <div className="rent-stripe-card-top">
                  <h3>{item.label}</h3>
                  <span className="rent-stripe-card-expand material-symbols-outlined" aria-hidden>
                    open_in_full
                  </span>
                </div>
                <p className="rent-stripe-card-copy">{item.copy}</p>
                <TrustVisual kind={TRUST_VISUAL[i] || 'shield'} t={t} />
              </article>
            ))}
          </div>
        </div>
      </section>

      <section id="rent-guest-how" className="rent-stripe-session rent-stripe-session--how" aria-label={t('how_aria')}>
        <div className="rent-stripe-inner">
          <header className="rent-stripe-head rent-stripe-head--center">
            <h2 className="rent-stripe-title">{t('how_title')}</h2>
            <p className="rent-stripe-sub">{t('how_sub')}</p>
          </header>

          <ol className="rent-stripe-steps">
            {steps.map((step, idx) => (
              <li key={step.id} className="rent-stripe-step">
                <span className="rent-stripe-step-num" aria-hidden>
                  {String(idx + 1).padStart(2, '0')}
                </span>
                <span className="rent-stripe-step-icon material-symbols-outlined" aria-hidden>
                  {step.icon}
                </span>
                <h3>{step.title}</h3>
                <p>{step.copy}</p>
              </li>
            ))}
          </ol>

          <div className="rent-stripe-cta-wrap">
            <button type="button" className="rent-stripe-cta" onClick={startSearch}>
              {t('start_search')}
              <span className="material-symbols-outlined" aria-hidden>
                arrow_forward
              </span>
            </button>
          </div>
        </div>
      </section>

      <section id="rent-guest-services" className="rent-stripe-session" aria-label={t('includes_aria')}>
        <div className="rent-stripe-inner">
          <header className="rent-stripe-head">
            <p className="rent-stripe-kicker">{t('service_kicker')}</p>
            <h2 className="rent-stripe-title">{t('includes_title')}</h2>
            <p className="rent-stripe-sub">{t('includes_sub', { brand: brandLabel })}</p>
          </header>

          <div className="rent-stripe-bento rent-stripe-bento--services" role="list">
            {services.map((feature, i) => {
              const { title, copy } = rentServiceCopy(feature, lang);
              const tones = ['sky', 'teal', 'mint', 'cyan'];
              return (
                <article
                  key={feature.id}
                  className={`rent-stripe-card rent-stripe-card--half rent-stripe-card--${tones[i] || 'teal'}`}
                  role="listitem"
                >
                  <div className="rent-stripe-card-top">
                    <h3>{title}</h3>
                    <span className="rent-stripe-card-expand material-symbols-outlined" aria-hidden>
                      {feature.icon || 'open_in_full'}
                    </span>
                  </div>
                  <p className="rent-stripe-card-copy">{copy}</p>
                  <div className="rent-stripe-viz rent-stripe-viz--soft" aria-hidden>
                    <span className="material-symbols-outlined">{feature.icon}</span>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      <section className="rent-stripe-session rent-stripe-session--cta" aria-label={t('pickup_aria')}>
        <div className="rent-stripe-inner rent-stripe-cta-band">
          <div>
            <p className="rent-stripe-kicker">{t('pickup_return_kicker')}</p>
            <h2 className="rent-stripe-title">{t('ready_title')}</h2>
            <p className="rent-stripe-sub">{t('ready_sub')}</p>
            <ul className="rent-stripe-checks">
              <li>
                <span className="material-symbols-outlined" aria-hidden>
                  check_circle
                </span>
                {t('check_license')}
              </li>
              <li>
                <span className="material-symbols-outlined" aria-hidden>
                  check_circle
                </span>
                {t('check_age')}
              </li>
              <li>
                <span className="material-symbols-outlined" aria-hidden>
                  check_circle
                </span>
                {t('check_card')}
              </li>
            </ul>
            <div className="rent-stripe-actions">
              <button type="button" className="rent-stripe-cta" onClick={startSearch}>
                {t('start_search')}
                <span className="material-symbols-outlined" aria-hidden>
                  arrow_forward
                </span>
              </button>
              {typeof onRequireLogin === 'function' ? (
                <button
                  type="button"
                  className="rent-stripe-cta rent-stripe-cta--secondary"
                  onClick={onRequireLogin}
                >
                  {t('have_account')}
                </button>
              ) : null}
            </div>
          </div>
          <aside className="rent-stripe-wallet-aside" aria-hidden>
            <p>My Wallet</p>
            <strong>{t('wallet_aside_title')}</strong>
            <span>{t('wallet_aside_meta')}</span>
            <div className="rent-stripe-qr rent-stripe-qr--lg">
              {Array.from({ length: 25 }).map((_, i) => (
                <i key={i} className={i % 2 === 0 || i % 5 === 0 ? 'on' : ''} />
              ))}
            </div>
          </aside>
        </div>
      </section>
    </div>
  );
}
