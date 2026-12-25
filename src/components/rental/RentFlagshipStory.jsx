import { useEffect, useMemo, useState } from 'react';
import { useRentLang } from '../../hooks/useRentLang.js';
import {
  rentFlagshipBento,
  rentFlagshipDetails,
  rentFlagshipHighlights,
  rentFlagshipStats,
} from '../../lib/rental/rentFlagshipStory.js';

function useReveal() {
  const [node, setNode] = useState(null);
  useEffect(() => {
    if (!node || typeof IntersectionObserver === 'undefined') {
      node?.classList.add('is-in');
      return undefined;
    }
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          node.classList.add('is-in');
          io.disconnect();
        }
      },
      { threshold: 0.08, rootMargin: '0px 0px -8% 0px' },
    );
    io.observe(node);
    const fallback = window.setTimeout(() => node.classList.add('is-in'), 900);
    return () => {
      io.disconnect();
      window.clearTimeout(fallback);
    };
  }, [node]);
  return setNode;
}

function Reveal({ as: Tag = 'section', className = '', ...props }) {
  const ref = useReveal();
  return <Tag ref={ref} className={`rent-flagship-reveal ${className}`.trim()} {...props} />;
}

/**
 * Editorial story under the live fleet — booking stays first, craft follows.
 */
export default function RentFlagshipStory({
  brandLabel = '',
  fleetCount = 0,
  pickupLocations = [],
  footerAddress = '',
} = {}) {
  const { lang, t } = useRentLang();
  const highlights = useMemo(() => rentFlagshipHighlights(lang), [lang]);
  const details = useMemo(() => rentFlagshipDetails(lang), [lang]);
  const stats = useMemo(() => rentFlagshipStats({ fleetCount, lang }), [fleetCount, lang]);
  const bento = useMemo(
    () => rentFlagshipBento({ pickupLocations, footerAddress, brandLabel, lang }),
    [pickupLocations, footerAddress, brandLabel, lang],
  );
  const [activeHighlight, setActiveHighlight] = useState(highlights[0]?.id || 'instant');
  const [openDetail, setOpenDetail] = useState(details[0]?.id || 'handover');

  useEffect(() => {
    setActiveHighlight(highlights[0]?.id || 'instant');
  }, [highlights]);

  const current = highlights.find((item) => item.id === activeHighlight) || highlights[0];

  return (
    <div className="rent-flagship-story">
      <Reveal className="rent-flagship-intro" aria-labelledby="rent-flagship-intro-title">
        <p className="rent-flagship-kicker">{t('flagship_intro_kicker')}</p>
        <h2 id="rent-flagship-intro-title" className="rent-flagship-display">
          {t('flagship_intro_title')}
        </h2>
        <p className="rent-flagship-lead">{t('flagship_intro_copy')}</p>
      </Reveal>

      <Reveal
        id="rent-flagship-highlights"
        className="rent-flagship-highlights"
        aria-labelledby="rent-flagship-highlights-title"
      >
        <p className="rent-flagship-kicker">{t('flagship_highlights_kicker')}</p>
        <h2 id="rent-flagship-highlights-title" className="rent-flagship-h2">
          {t('flagship_highlights_title')}
        </h2>
        <div className="rent-flagship-highlight-layout">
          <div className="rent-flagship-highlight-tabs" role="tablist" aria-label={t('flagship_highlights_title')}>
            {highlights.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={item.id === current?.id}
                className={`rent-flagship-highlight-tab${item.id === current?.id ? ' is-active' : ''}`}
                onClick={() => setActiveHighlight(item.id)}
              >
                <span>{item.kicker}</span>
                {item.title}
              </button>
            ))}
          </div>
          {current ? (
            <article className="rent-flagship-highlight-panel" role="tabpanel">
              <p className="rent-flagship-kicker">{current.kicker}</p>
              <h3>{current.title}</h3>
              <p>{current.copy}</p>
            </article>
          ) : null}
        </div>
      </Reveal>

      <Reveal className="rent-flagship-stats" aria-label={t('flagship_stats_aria')}>
        {stats.map((stat) => (
          <div key={stat.id} className="rent-flagship-stat">
            <strong>{stat.value}</strong>
            <span>{stat.label}</span>
          </div>
        ))}
      </Reveal>

      <Reveal
        id="rent-flagship-anatomy"
        className="rent-flagship-anatomy"
        aria-labelledby="rent-flagship-anatomy-title"
      >
        <p className="rent-flagship-kicker">{t('flagship_anatomy_kicker')}</p>
        <h2 id="rent-flagship-anatomy-title" className="rent-flagship-h2">
          {t('flagship_anatomy_title')}
        </h2>
        <p className="rent-flagship-lead">{t('flagship_anatomy_copy')}</p>
        <div className="rent-flagship-detail-grid">
          {details.map((item) => {
            const open = openDetail === item.id;
            return (
              <article key={item.id} className={`rent-flagship-detail${open ? ' is-open' : ''}`}>
                <button
                  type="button"
                  className="rent-flagship-detail-toggle"
                  aria-expanded={open}
                  onClick={() => setOpenDetail(open ? '' : item.id)}
                >
                  <span>{item.title}</span>
                  <span className="rent-flagship-plus" aria-hidden>
                    {open ? '–' : '+'}
                  </span>
                </button>
                {open ? <p>{item.copy}</p> : null}
              </article>
            );
          })}
        </div>
      </Reveal>

      <Reveal
        id="rent-flagship-included"
        className="rent-flagship-bento-wrap"
        aria-labelledby="rent-flagship-included-title"
      >
        <p className="rent-flagship-kicker">{t('flagship_bento_kicker')}</p>
        <h2 id="rent-flagship-included-title" className="rent-flagship-display rent-flagship-display--sm">
          {t('flagship_bento_title')}
        </h2>
        <div className="rent-flagship-bento">
          {bento.map((box) => (
            <article key={box.id} className={`rent-flagship-bento-card rent-flagship-bento-card--${box.id}`}>
              <p className="rent-flagship-kicker">{box.kicker}</p>
              <h3>{box.title}</h3>
              <p>{box.copy}</p>
            </article>
          ))}
        </div>
      </Reveal>
    </div>
  );
}
