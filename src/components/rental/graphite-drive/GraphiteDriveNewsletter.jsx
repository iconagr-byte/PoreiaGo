/**
 * Graphite Drive newsletter — isolated from Light Studio's RentNewsletterStrip.
 * Always uses the slate coastal road photo so this theme stays yellow-free.
 */
import { useEffect, useRef, useState } from 'react';
import { resolveSiteAssetUrl } from '../../../services/siteAppearanceApi.js';
import { subscribeNewsletter } from '../../../services/newsletterApi.js';
import { resolveRentNewsletterStrip } from '../../../lib/rental/rentNewsletterStrip.js';
import { usePreviewDesignMode } from '../../storefront/preview/PreviewDesignMode.jsx';
import { useRentLang } from '../../../hooks/useRentLang.js';

export const GRAPHITE_NEWSLETTER_IMAGE = '/images/rent-nl-graphite.jpg';

function isDefaultYellowVan(url) {
  const raw = String(url || '').trim().toLowerCase();
  return !raw || raw.includes('rent-nl-coast');
}

export default function GraphiteDriveNewsletter({ appearance = {} } = {}) {
  const { t } = useRentLang();
  const preview = usePreviewDesignMode();
  const cfg = resolveRentNewsletterStrip(preview?.form || appearance);
  const rootRef = useRef(null);
  const [visible, setVisible] = useState(false);
  const [email, setEmail] = useState('');
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const el = rootRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return undefined;
    }
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          setVisible(true);
          io.disconnect();
        }
      },
      { threshold: 0.16 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  if (!cfg.enabled && !preview?.enabled) return null;

  const imageSrc = isDefaultYellowVan(cfg.image_url)
    ? GRAPHITE_NEWSLETTER_IMAGE
    : resolveSiteAssetUrl(cfg.image_url);

  const onSubmit = async (e) => {
    e.preventDefault();
    if (preview?.enabled) return;
    setError('');
    if (!email.trim() || !email.includes('@')) {
      setError(t('yd_nl_email_invalid'));
      return;
    }
    if (!consent) {
      setError(t('yd_nl_consent_needed'));
      return;
    }
    setBusy(true);
    try {
      await subscribeNewsletter({
        email,
        preferredCity: '',
        consent,
        source: 'rent',
      });
      setDone(true);
      setEmail('');
      setConsent(false);
    } catch (err) {
      setError(err?.message || t('yd_nl_error'));
    } finally {
      setBusy(false);
    }
  };

  const openStudio = (e) => {
    if (!preview?.enabled || !preview.openBlock) return;
    e.preventDefault();
    e.stopPropagation();
    preview.openBlock({
      sectionId: 'rent-newsletter',
      instanceId: 'rent-newsletter',
      title: 'Newsletter',
    });
  };

  return (
    <section
      ref={rootRef}
      id="rent-newsletter-strip"
      className={`yd-nl${visible ? ' is-in' : ''}${preview?.enabled ? ' pdw-click-block' : ''}`}
      aria-labelledby="rent-nl-title"
      data-pdw-block={preview?.enabled ? '1' : undefined}
      onClick={preview?.enabled ? openStudio : undefined}
    >
      {!cfg.enabled && preview?.enabled ? (
        <p className="yd-nl-preview-note">
          Το newsletter είναι κρυφό στο live /rent — πάτα για να το ενεργοποιήσεις.
        </p>
      ) : null}
      <div className="yd-nl-shell">
        <div className="yd-nl-media">
          <img src={imageSrc} alt="" loading="lazy" decoding="async" />
        </div>

        <div className="yd-nl-panel">
          <span className="yd-nl-kicker">{t('yd_nl_kicker')}</span>
          <h2 id="rent-nl-title" className="yd-nl-title">
            {cfg.title}
          </h2>

          {done ? (
            <p className="yd-nl-success" role="status">
              {t('yd_nl_success')}
            </p>
          ) : (
            <form className="yd-nl-form" onSubmit={onSubmit} noValidate>
              <div className="yd-nl-email-row">
                <label className="yd-nl-email-field">
                  <span className="yd-nl-email-label">Email</span>
                  <input
                    type="email"
                    name="email"
                    autoComplete="email"
                    required
                    placeholder={cfg.email_placeholder}
                    value={email}
                    onChange={(ev) => {
                      setEmail(ev.target.value);
                      if (error) setError('');
                    }}
                    disabled={busy}
                    aria-invalid={Boolean(error)}
                  />
                </label>
                <button type="submit" className="yd-nl-submit" disabled={busy}>
                  {busy ? t('yd_nl_sending') : cfg.button_label}
                </button>
              </div>

              <label className="yd-nl-consent">
                <input
                  type="checkbox"
                  checked={consent}
                  onChange={(ev) => setConsent(ev.target.checked)}
                  disabled={busy}
                />
                <span>
                  {t('yd_nl_consent')}{' '}
                  <a href={cfg.privacy_url || '#'} target="_blank" rel="noreferrer">
                    {cfg.privacy_label || t('yd_privacy')}
                  </a>
                </span>
              </label>

              {error ? (
                <p className="yd-nl-error" role="alert">
                  {error}
                </p>
              ) : null}
            </form>
          )}
        </div>
      </div>
    </section>
  );
}
