/**
 * Controlled fields for /rent services mosaic — used by desk editor + Page Studio Builder.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import ImageDropField from '../ImageDropField.jsx';
import {
  resolveSiteAssetUrl,
  uploadSiteAsset,
} from '../../../services/siteAppearanceApi.js';
import {
  DEFAULT_RENT_SERVICES_MOSAIC_CARDS,
  DEFAULT_RENT_SERVICES_MOSAIC_CTA,
  RENT_SERVICES_MOSAIC_LINK_PRESETS,
  RENT_SERVICES_MOSAIC_MAX,
  mosaicCardsForStudio,
  resolveRentServicesMosaic,
} from '../../../lib/rental/rentServicesMosaic.js';

const CARD_ICONS = [
  { id: 'verified_user', label: 'Κάλυψη' },
  { id: 'shield', label: 'Ασφάλεια' },
  { id: 'child_care', label: 'Παιδικό' },
  { id: 'location_on', label: 'Σημείο' },
  { id: 'local_airport', label: 'Αεροδρόμιο' },
  { id: 'sailing', label: 'Λιμάνι' },
  { id: 'support_agent', label: 'Υποστήριξη' },
  { id: 'qr_code_2', label: 'Check-in' },
  { id: 'directions_car', label: 'Όχημα' },
  { id: 'key', label: 'Κλειδιά' },
  { id: 'schedule', label: 'Ώρα' },
  { id: 'spa', label: 'Extra' },
];

const fieldClass =
  'mt-1.5 w-full rounded-[12px] border border-black/[0.06] bg-[#f5f5f7] px-3.5 py-2.5 text-[14px] font-medium text-[#1d1d1f] outline-none transition focus:border-[#0a7a6c]/30 focus:bg-white focus:ring-2 focus:ring-[#0a7a6c]/15';

function blankCard() {
  return {
    id: `svc-${Date.now()}`,
    title: '',
    subtitle: '',
    body: '',
    href: '#rent-guest-search',
    cta_label: DEFAULT_RENT_SERVICES_MOSAIC_CTA,
    image_url: '',
    icon: 'spa',
  };
}

function linkPresetLabel(href) {
  const hit = RENT_SERVICES_MOSAIC_LINK_PRESETS.find((p) => p.value === href);
  if (hit) return hit.label;
  const raw = String(href || '').trim();
  if (!raw || raw === 'https://' || raw === 'http://') return 'Άλλο link';
  if (raw.startsWith('http://') || raw.startsWith('https://')) {
    try {
      const host = new URL(raw).host.replace(/^www\./, '');
      return host || 'Άλλο link';
    } catch {
      return 'Άλλο link';
    }
  }
  return raw.length > 32 ? `${raw.slice(0, 32)}…` : raw;
}

function isPresetHref(href) {
  return RENT_SERVICES_MOSAIC_LINK_PRESETS.some((p) => p.value === href);
}

/** Normalize appearance-shaped form so cards always exist for editing. */
export function ensureRentServicesMosaicForm(form = {}) {
  const resolved = resolveRentServicesMosaic(form);
  const cards = Array.isArray(form.rent_services_mosaic_cards)
    ? form.rent_services_mosaic_cards.map((c) => ({ ...c }))
    : [];
  return {
    rent_services_mosaic_enabled: form.rent_services_mosaic_enabled !== false,
    rent_services_mosaic_kicker:
      form.rent_services_mosaic_kicker ?? resolved.kicker,
    rent_services_mosaic_title: form.rent_services_mosaic_title ?? resolved.title,
    rent_services_mosaic_lead: form.rent_services_mosaic_lead ?? resolved.lead,
    rent_services_mosaic_cards: cards.length
      ? cards
      : resolved.cards.map((c) => ({ ...c })),
  };
}

function CardPreview({ card }) {
  const src = card.image_url ? resolveSiteAssetUrl(card.image_url) : '';
  return (
    <div className="overflow-hidden rounded-[16px] border border-black/[0.06] bg-white shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
      <div className="relative h-28 bg-[#e8f3f1]">
        {src ? (
          <img src={src} alt="" className="h-full w-full object-cover" />
        ) : (
          <div className="flex h-full items-center justify-center text-[#0a7a6c]">
            <span className="material-symbols-outlined text-[36px]" aria-hidden>
              {card.icon || 'spa'}
            </span>
          </div>
        )}
      </div>
      <div className="space-y-1.5 px-3.5 py-3">
        <p className="text-[15px] font-semibold leading-snug text-[#1d1d1f]">
          {card.title || 'Χωρίς τίτλο'}
        </p>
        {card.subtitle ? (
          <p className="line-clamp-2 text-[13px] leading-snug text-[#6e6e73]">{card.subtitle}</p>
        ) : (
          <p className="text-[13px] text-[#aeaeb2]">Λείπει το σύντομο κείμενο</p>
        )}
        <p className="inline-flex items-center gap-1 pt-1 text-[13px] font-semibold text-[#0a7a6c]">
          {card.cta_label || DEFAULT_RENT_SERVICES_MOSAIC_CTA}
          <span className="material-symbols-outlined text-[16px]" aria-hidden>
            arrow_forward
          </span>
        </p>
      </div>
    </div>
  );
}

export default function RentServicesMosaicFields({
  form,
  setForm,
  compact = false,
  /** 'all' | 'heading' | 'card' — card opens only the clicked service. */
  part = 'all',
  focusCardId = '',
}) {
  const mosaic = ensureRentServicesMosaicForm(form);
  const cards = mosaic.rent_services_mosaic_cards;
  const shown = mosaicCardsForStudio(cards, { part, focusCardId });
  const showHeading = part !== 'card';
  const showCards = part !== 'heading';
  const singleCard = part === 'card';
  const [openId, setOpenId] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState('');
  const [confirmReset, setConfirmReset] = useState(false);
  const closedByUser = useRef(false);

  const cardIds = useMemo(() => cards.map((c) => String(c.id || '')).join('|'), [cards]);

  useEffect(() => {
    if (singleCard) return;
    const ids = cardIds.split('|').filter(Boolean);
    if (openId && ids.includes(openId)) return;
    if (closedByUser.current && openId === '') return;
    setOpenId(ids[0] || '');
  }, [cardIds, openId, singleCard]);

  const setField = (key, value) => setForm((p) => ({ ...p, [key]: value }));

  const updateCard = (index, patch) => {
    setForm((p) => {
      const current = ensureRentServicesMosaicForm(p);
      return {
        ...p,
        ...current,
        rent_services_mosaic_cards: current.rent_services_mosaic_cards.map((row, i) =>
          i === index ? { ...row, ...patch } : row,
        ),
      };
    });
  };

  const addCard = () => {
    const next = blankCard();
    setForm((p) => {
      const current = ensureRentServicesMosaicForm(p);
      if (current.rent_services_mosaic_cards.length >= RENT_SERVICES_MOSAIC_MAX) {
        return p;
      }
      return {
        ...p,
        ...current,
        rent_services_mosaic_cards: [...current.rent_services_mosaic_cards, next],
      };
    });
    closedByUser.current = false;
    setOpenId(next.id);
    setConfirmReset(false);
  };

  const duplicateCard = (index) => {
    const source = cards[index];
    if (!source || cards.length >= RENT_SERVICES_MOSAIC_MAX) return;
    const copy = {
      ...source,
      id: `svc-${Date.now()}`,
      title: source.title
        ? `${String(source.title).replace(/\s+αντίγραφο$/, '')} αντίγραφο`
        : 'Αντίγραφο',
    };
    setForm((p) => {
      const current = ensureRentServicesMosaicForm(p);
      if (current.rent_services_mosaic_cards.length >= RENT_SERVICES_MOSAIC_MAX) return p;
      const list = current.rent_services_mosaic_cards;
      return {
        ...p,
        ...current,
        rent_services_mosaic_cards: [
          ...list.slice(0, index + 1),
          copy,
          ...list.slice(index + 1),
        ],
      };
    });
    closedByUser.current = false;
    setOpenId(copy.id);
  };

  const moveCard = (index, direction) => {
    const target = index + direction;
    if (target < 0 || target >= cards.length) return;
    setForm((p) => {
      const current = ensureRentServicesMosaicForm(p);
      const list = [...current.rent_services_mosaic_cards];
      const [row] = list.splice(index, 1);
      list.splice(target, 0, row);
      return { ...p, ...current, rent_services_mosaic_cards: list };
    });
  };

  const removeCard = (index) => {
    const id = String(cards[index]?.id || '');
    setForm((p) => {
      const current = ensureRentServicesMosaicForm(p);
      return {
        ...p,
        ...current,
        rent_services_mosaic_cards: current.rent_services_mosaic_cards.filter(
          (_, i) => i !== index,
        ),
      };
    });
    setConfirmDeleteId('');
    if (openId === id) setOpenId('');
  };

  const resetDefaults = () => {
    setForm((p) => ({
      ...p,
      rent_services_mosaic_cards: DEFAULT_RENT_SERVICES_MOSAIC_CARDS.map((c) => ({
        ...c,
      })),
    }));
    setConfirmReset(false);
    setOpenId(DEFAULT_RENT_SERVICES_MOSAIC_CARDS[0]?.id || '');
  };

  return (
    <div className={compact ? 'space-y-4' : 'space-y-5'}>
      {showHeading ? (
        <div className="rounded-[18px] border border-black/[0.06] bg-white p-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[15px] font-semibold text-[#1d1d1f]">Ενότητα στο /rent</p>
              <p className="mt-0.5 text-[13px] leading-snug text-[#6e6e73]">
                {mosaic.rent_services_mosaic_enabled
                  ? 'Φαίνεται κάτω από τον στόλο.'
                  : 'Κρυφή από τους πελάτες. Οι κάρτες μένουν αποθηκευμένες.'}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={Boolean(mosaic.rent_services_mosaic_enabled)}
              onClick={() =>
                setField('rent_services_mosaic_enabled', !mosaic.rent_services_mosaic_enabled)
              }
              className={`relative h-7 w-12 shrink-0 rounded-full transition ${
                mosaic.rent_services_mosaic_enabled ? 'bg-[#0a7a6c]' : 'bg-[#d2d2d7]'
              }`}
            >
              <span
                className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition ${
                  mosaic.rent_services_mosaic_enabled ? 'left-5' : 'left-0.5'
                }`}
              />
              <span className="sr-only">Εμφάνιση ενότητας στο /rent</span>
            </button>
          </div>
          <div className={`mt-4 grid gap-3 ${compact ? '' : 'sm:grid-cols-2'}`}>
            <label className="block">
              <span className="text-[12px] font-medium text-[#6e6e73]">Μικρός τίτλος</span>
              <input
                className={fieldClass}
                value={mosaic.rent_services_mosaic_kicker}
                onChange={(e) => setField('rent_services_mosaic_kicker', e.target.value)}
                placeholder="Γραφείο"
              />
            </label>
            <label className={`block ${compact ? '' : 'sm:col-span-2'}`}>
              <span className="text-[12px] font-medium text-[#6e6e73]">Τίτλος</span>
              <input
                className={fieldClass}
                value={mosaic.rent_services_mosaic_title}
                onChange={(e) => setField('rent_services_mosaic_title', e.target.value)}
                placeholder="Υπηρεσίες του γραφείου μας"
              />
            </label>
            <label className={`block ${compact ? '' : 'sm:col-span-2'}`}>
              <span className="text-[12px] font-medium text-[#6e6e73]">Εισαγωγή</span>
              <textarea
                className={fieldClass}
                rows={2}
                value={mosaic.rent_services_mosaic_lead}
                onChange={(e) => setField('rent_services_mosaic_lead', e.target.value)}
              />
            </label>
          </div>
        </div>
      ) : null}

      {showCards && !singleCard ? (
        <div className="flex flex-wrap items-center gap-2">
          <p className="mr-auto text-[13px] font-medium text-[#6e6e73]">
            {cards.length} από {RENT_SERVICES_MOSAIC_MAX} κάρτες
          </p>
          <button
            type="button"
            className="inline-flex h-10 items-center gap-1.5 rounded-[12px] bg-[#1d1d1f] px-3.5 text-[13px] font-semibold text-white hover:bg-black disabled:opacity-40"
            onClick={addCard}
            disabled={cards.length >= RENT_SERVICES_MOSAIC_MAX}
          >
            <span className="material-symbols-outlined text-[18px]">add</span>
            Κάρτα
          </button>
          <button
            type="button"
            className="inline-flex h-10 items-center rounded-[12px] border border-black/[0.08] bg-white px-3.5 text-[13px] font-semibold text-[#1d1d1f] hover:bg-[#f5f5f7]"
            onClick={() => setConfirmReset((v) => !v)}
          >
            {confirmReset ? 'Άκυρο' : 'Επαναφορά προεπιλογών'}
          </button>
          {confirmReset ? (
            <button
              type="button"
              className="inline-flex h-10 items-center rounded-[12px] bg-[#0a7a6c] px-3.5 text-[13px] font-semibold text-white"
              onClick={resetDefaults}
            >
              Επαναφορά καρτών
            </button>
          ) : null}
        </div>
      ) : null}

      {showCards ? (
        <div className="space-y-3">
          {shown.map(({ card, index }) => {
            const id = String(card.id || index);
            const open = singleCard || openId === id;
            const src = card.image_url ? resolveSiteAssetUrl(card.image_url) : '';
            const customLink = !isPresetHref(card.href);
            const titleLong = String(card.title || '').length > 42;
            const subtitleLong = String(card.subtitle || '').length > 140;
            return (
              <article
                key={id}
                className={`overflow-hidden rounded-[18px] border bg-white ${
                  open ? 'border-[#0a7a6c]/40 shadow-[0_8px_24px_rgba(10,122,108,0.06)]' : 'border-black/[0.06]'
                }`}
              >
                <div className="flex items-center gap-2 px-3 py-2.5 sm:px-4">
                  {!singleCard ? (
                    <div className="flex flex-col">
                      <button
                        type="button"
                        className="grid h-6 w-7 place-items-center rounded-md text-[#6e6e73] hover:bg-[#f5f5f7] disabled:opacity-30"
                        aria-label="Μετακίνηση πάνω"
                        disabled={index === 0}
                        onClick={() => moveCard(index, -1)}
                      >
                        <span className="material-symbols-outlined text-[16px]">expand_less</span>
                      </button>
                      <button
                        type="button"
                        className="grid h-6 w-7 place-items-center rounded-md text-[#6e6e73] hover:bg-[#f5f5f7] disabled:opacity-30"
                        aria-label="Μετακίνηση κάτω"
                        disabled={index === cards.length - 1}
                        onClick={() => moveCard(index, 1)}
                      >
                        <span className="material-symbols-outlined text-[16px]">expand_more</span>
                      </button>
                    </div>
                  ) : null}
                  <button
                    type="button"
                    className="flex min-w-0 flex-1 items-center gap-3 text-left"
                    aria-expanded={open}
                    onClick={() => {
                      if (singleCard) return;
                      closedByUser.current = open;
                      setOpenId(open ? '' : id);
                      setConfirmDeleteId('');
                    }}
                  >
                    <span className="grid h-12 w-14 shrink-0 place-items-center overflow-hidden rounded-[10px] bg-[#e8f3f1] text-[#0a7a6c]">
                      {src ? (
                        <img src={src} alt="" className="h-full w-full object-cover" />
                      ) : (
                        <span className="material-symbols-outlined text-[22px]" aria-hidden>
                          {card.icon || 'spa'}
                        </span>
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2">
                        <span className="text-[11px] font-semibold uppercase tracking-wide text-[#aeaeb2]">
                          {String(index + 1).padStart(2, '0')}
                        </span>
                        <span className="truncate text-[14px] font-semibold text-[#1d1d1f]">
                          {card.title || 'Χωρίς τίτλο'}
                        </span>
                      </span>
                      <span className="mt-0.5 block truncate text-[12px] text-[#6e6e73]">
                        {linkPresetLabel(card.href)}
                        {card.body ? ' · με popup' : ' · κατευθείαν στο link'}
                      </span>
                    </span>
                    {!singleCard ? (
                      <span className="material-symbols-outlined text-[20px] text-[#6e6e73]" aria-hidden>
                        {open ? 'expand_less' : 'expand_more'}
                      </span>
                    ) : null}
                  </button>
                </div>

                {open ? (
                  <div className="border-t border-black/[0.05] px-3 py-4 sm:px-4">
                    <div className={`grid gap-4 ${compact ? '' : 'lg:grid-cols-[220px_minmax(0,1fr)]'}`}>
                      <div>
                        <p className="mb-2 text-[12px] font-medium text-[#6e6e73]">Προεπισκόπηση</p>
                        <CardPreview card={card} />
                      </div>
                      <div className="space-y-3">
                        <label className="block">
                          <span className="text-[12px] font-medium text-[#6e6e73]">Τίτλος</span>
                          <input
                            className={fieldClass}
                            value={card.title || ''}
                            onChange={(e) => updateCard(index, { title: e.target.value })}
                            placeholder="Τι προσφέρει το γραφείο"
                          />
                          {titleLong ? (
                            <span className="mt-1 block text-[12px] text-amber-700">
                              Μακρύς τίτλος — στην κάρτα του /rent κόβεται.
                            </span>
                          ) : null}
                        </label>
                        <label className="block">
                          <span className="text-[12px] font-medium text-[#6e6e73]">Σύντομο κείμενο (κάρτα)</span>
                          <textarea
                            className={fieldClass}
                            rows={2}
                            value={card.subtitle || ''}
                            onChange={(e) => updateCard(index, { subtitle: e.target.value })}
                          />
                          {subtitleLong ? (
                            <span className="mt-1 block text-[12px] text-amber-700">
                              Μακρύ κείμενο — στην κάρτα φαίνονται δύο γραμμές.
                            </span>
                          ) : null}
                        </label>
                        <label className="block">
                          <span className="text-[12px] font-medium text-[#6e6e73]">Λεπτομέρειες (popup)</span>
                          <textarea
                            className={fieldClass}
                            rows={3}
                            value={card.body || ''}
                            onChange={(e) => updateCard(index, { body: e.target.value })}
                            placeholder="Άδειο: το κουμπί πηγαίνει κατευθείαν στο link."
                          />
                          <span className="mt-1 block text-[12px] text-[#6e6e73]">
                            {card.body
                              ? 'Το κουμπί ανοίγει παράθυρο με αυτό το κείμενο και μετά το link.'
                              : 'Χωρίς λεπτομέρειες, το κουμπί πηγαίνει κατευθείαν στο link.'}
                          </span>
                        </label>
                        <label className="block">
                          <span className="text-[12px] font-medium text-[#6e6e73]">Κείμενο κουμπιού</span>
                          <input
                            className={fieldClass}
                            value={card.cta_label || ''}
                            onChange={(e) => updateCard(index, { cta_label: e.target.value })}
                            placeholder={DEFAULT_RENT_SERVICES_MOSAIC_CTA}
                          />
                        </label>
                        <div>
                          <p className="text-[12px] font-medium text-[#6e6e73]">Πού πάει το κουμπί</p>
                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                            {RENT_SERVICES_MOSAIC_LINK_PRESETS.map((preset) => {
                              const active = card.href === preset.value;
                              return (
                                <button
                                  key={preset.value}
                                  type="button"
                                  aria-pressed={active}
                                  className={`rounded-full px-3 py-1.5 text-[12px] font-semibold ${
                                    active
                                      ? 'bg-[#0a7a6c] text-white'
                                      : 'bg-[#f5f5f7] text-[#1d1d1f] hover:bg-[#ececef]'
                                  }`}
                                  onClick={() => updateCard(index, { href: preset.value })}
                                >
                                  {preset.label}
                                </button>
                              );
                            })}
                            <button
                              type="button"
                              className={`rounded-full px-3 py-1.5 text-[12px] font-semibold ${
                                customLink
                                  ? 'bg-[#1d1d1f] text-white'
                                  : 'bg-[#f5f5f7] text-[#1d1d1f] hover:bg-[#ececef]'
                              }`}
                              onClick={() => {
                                if (!customLink) updateCard(index, { href: 'https://' });
                              }}
                            >
                              Άλλο link
                            </button>
                          </div>
                          {customLink ? (
                            <input
                              className={fieldClass}
                              value={card.href || ''}
                              onChange={(e) => updateCard(index, { href: e.target.value })}
                              placeholder="https:// ή /διαδρομή ή #άγκυρα"
                            />
                          ) : null}
                        </div>
                        <div>
                          <p className="text-[12px] font-medium text-[#6e6e73]">
                            Εικονίδιο όταν δεν υπάρχει φωτογραφία
                          </p>
                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                            {CARD_ICONS.map((icon) => {
                              const active = (card.icon || 'spa') === icon.id;
                              return (
                                <button
                                  key={icon.id}
                                  type="button"
                                  title={icon.label}
                                  aria-label={icon.label}
                                  aria-pressed={active}
                                  className={`grid h-9 w-9 place-items-center rounded-[10px] ${
                                    active
                                      ? 'bg-[#0a7a6c] text-white'
                                      : 'bg-[#f5f5f7] text-[#1d1d1f] hover:bg-[#ececef]'
                                  }`}
                                  onClick={() => updateCard(index, { icon: icon.id })}
                                >
                                  <span className="material-symbols-outlined text-[18px]" aria-hidden>
                                    {icon.id}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    </div>
                    <div className="mt-4">
                      <ImageDropField
                        label="Φωτογραφία κάρτας"
                        hint="JPG, PNG ή WebP · έως 4 MB. Χωρίς φωτό φαίνεται το εικονίδιο."
                        value={card.image_url || ''}
                        onChange={(url) => updateCard(index, { image_url: url })}
                        onUpload={async (file) => {
                          const kind = `rent_svc_${index}`;
                          const result = await uploadSiteAsset(kind, file);
                          return result?.url || result;
                        }}
                      />
                    </div>
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      {!singleCard ? (
                        <button
                          type="button"
                          className="inline-flex h-9 items-center gap-1 rounded-[10px] px-2.5 text-[13px] font-semibold text-[#1d1d1f] hover:bg-[#f5f5f7] disabled:opacity-40"
                          disabled={cards.length >= RENT_SERVICES_MOSAIC_MAX}
                          onClick={() => duplicateCard(index)}
                        >
                          <span className="material-symbols-outlined text-[16px]">content_copy</span>
                          Αντίγραφο
                        </button>
                      ) : null}
                      {confirmDeleteId === id ? (
                        <>
                          <button
                            type="button"
                            className="inline-flex h-9 items-center rounded-[10px] bg-rose-600 px-3 text-[13px] font-semibold text-white"
                            onClick={() => removeCard(index)}
                          >
                            Διαγραφή κάρτας
                          </button>
                          <button
                            type="button"
                            className="inline-flex h-9 items-center rounded-[10px] px-2.5 text-[13px] font-semibold text-[#6e6e73]"
                            onClick={() => setConfirmDeleteId('')}
                          >
                            Άκυρο
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          className="ml-auto inline-flex h-9 items-center gap-1 rounded-[10px] px-2.5 text-[13px] font-semibold text-rose-600 hover:bg-rose-50"
                          onClick={() => setConfirmDeleteId(id)}
                        >
                          <span className="material-symbols-outlined text-[16px]">delete</span>
                          Διαγραφή
                        </button>
                      )}
                    </div>
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
