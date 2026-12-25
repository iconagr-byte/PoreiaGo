/**
 * Compact /rent block editors opened by clicking the live preview.
 */
import ImageDropField from '../ImageDropField.jsx';
import TemplatePicker from './TemplatePicker.jsx';
import PageSliderEditor from './PageSliderEditor.jsx';
import RentLogoStudioFields from './RentLogoStudioFields.jsx';
import {
  RENT_FLEET_CARD_TEMPLATES,
  RENT_FLEET_LAYOUT_TEMPLATES,
} from '../../../lib/homepage/homepageTemplates.js';
import { pageSliderPatch } from '../../../lib/homepage/pageSlider.js';
import { DEFAULT_RENT_APP_BRANDING } from '../../../lib/rental/rentAppBranding.js';
import {
  RENT_GUEST_HERO_BENEFITS,
  resolveRentGuestHeroBenefits,
} from '../../../lib/rental/rentGuestHero.js';
import { DEFAULT_RENT_NEWSLETTER } from '../../../lib/rental/rentNewsletterStrip.js';
import { uploadSiteAsset } from '../../../services/siteAppearanceApi.js';

const inputClass =
  'mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm';

function Field({ label, children }) {
  return (
    <label className="block text-sm">
      <span className="font-semibold text-slate-700">{label}</span>
      {children}
    </label>
  );
}

export function RentBrandStudioFields({ form, setForm }) {
  return <RentLogoStudioFields form={form} setForm={setForm} />;
}

export function BusBrandStudioFields({ form, setForm }) {
  const set = (key) => (e) => {
    const value = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    setForm((p) => ({ ...p, [key]: value }));
  };
  return (
    <div className="pdw-builder__stack">
      <p className="pdw-builder__subhead">Λογότυπο λεωφορείων</p>
      <Field label="Επωνυμία γραφείου">
        <input
          className={inputClass}
          value={form.footer_brand_name || ''}
          onChange={set('footer_brand_name')}
          placeholder="π.χ. Achillio Travel"
        />
      </Field>
      <label className="flex items-center gap-2 text-sm font-semibold text-slate-800">
        <input
          type="checkbox"
          checked={form.logo_show_name !== false}
          onChange={set('logo_show_name')}
        />
        Εμφάνιση ονόματος δίπλα στο λογότυπο
      </label>
      <ImageDropField
        label="Λογότυπο"
        hint="PNG, JPG ή WebP — φαίνεται στο header των λεωφορείων"
        value={form.logo_url || ''}
        onChange={(url) => setForm((p) => ({ ...p, logo_url: url || '' }))}
        onUpload={async (file) => {
          const result = await uploadSiteAsset('logo', file);
          return result?.url || result;
        }}
      />
    </div>
  );
}

function benefitsText(form) {
  const list = resolveRentGuestHeroBenefits(form.rent_guest_hero_benefits, { allowEmpty: true });
  return list.join('\n');
}

/** Hero copy + search labels bound to the parent appearance form (live preview). */
export function RentHeroCopyFields({ form, setForm }) {
  const set = (key) => (e) => setForm((p) => ({ ...p, [key]: e.target.value }));
  return (
    <div className="pdw-builder__stack">
      <Field label="Τίτλος επισκέπτη">
        <input
          className={inputClass}
          value={form.rent_guest_hero_title || ''}
          onChange={set('rent_guest_hero_title')}
          placeholder={DEFAULT_RENT_APP_BRANDING.rent_guest_hero_title}
        />
      </Field>
      <Field label="Έμφαση τίτλου">
        <input
          className={inputClass}
          value={form.rent_guest_hero_title_accent || ''}
          onChange={set('rent_guest_hero_title_accent')}
          placeholder={DEFAULT_RENT_APP_BRANDING.rent_guest_hero_title_accent}
        />
      </Field>
      <Field label="Υπότιτλος">
        <textarea
          className={inputClass}
          rows={3}
          value={form.rent_guest_hero_copy || ''}
          onChange={set('rent_guest_hero_copy')}
          placeholder={DEFAULT_RENT_APP_BRANDING.rent_guest_hero_copy}
        />
      </Field>
      <Field label="Κείμενο κουμπιού">
        <input
          className={inputClass}
          value={form.rent_cta_label || ''}
          onChange={set('rent_cta_label')}
          placeholder={DEFAULT_RENT_APP_BRANDING.rent_cta_label}
        />
      </Field>
      <Field label="Πλεονεκτήματα (ένα ανά γραμμή)">
        <textarea
          className={inputClass}
          rows={4}
          value={benefitsText(form)}
          placeholder={RENT_GUEST_HERO_BENEFITS.join('\n')}
          onChange={(e) =>
            setForm((p) => ({
              ...p,
              rent_guest_hero_benefits: resolveRentGuestHeroBenefits(e.target.value, {
                allowEmpty: true,
              }),
            }))
          }
        />
      </Field>
      <Field label="Τίτλος μετά τη σύνδεση">
        <input
          className={inputClass}
          value={form.rent_hero_title || ''}
          onChange={set('rent_hero_title')}
          placeholder={DEFAULT_RENT_APP_BRANDING.rent_hero_title}
        />
      </Field>
      <Field label="Κείμενο μετά τη σύνδεση">
        <textarea
          className={inputClass}
          rows={2}
          value={form.rent_hero_copy || ''}
          onChange={set('rent_hero_copy')}
          placeholder={DEFAULT_RENT_APP_BRANDING.rent_hero_copy}
        />
      </Field>
      <label className="flex items-center gap-2 text-sm font-semibold text-slate-800">
        <input
          type="checkbox"
          checked={form.rent_search_show_dropoff_toggle !== false}
          onChange={(e) =>
            setForm((p) => ({ ...p, rent_search_show_dropoff_toggle: e.target.checked }))
          }
        />
        Εμφάνιση «Παράδοση σε διαφορετικό σημείο»
      </label>
      <label className="flex items-center gap-2 text-sm font-semibold text-slate-800">
        <input
          type="checkbox"
          checked={form.rent_search_show_promo !== false}
          onChange={(e) => setForm((p) => ({ ...p, rent_search_show_promo: e.target.checked }))}
        />
        Εμφάνιση «Κωδικός προσφοράς»
      </label>
      <Field label="Κείμενο αναζήτησης">
        <input
          className={inputClass}
          value={form.rent_search_submit_label || ''}
          onChange={set('rent_search_submit_label')}
          placeholder={DEFAULT_RENT_APP_BRANDING.rent_search_submit_label}
        />
      </Field>
    </div>
  );
}

export function RentContactFields({ form, setForm }) {
  const set = (key) => (e) => setForm((p) => ({ ...p, [key]: e.target.value }));
  return (
    <div className="pdw-builder__stack">
      <Field label="Email επικοινωνίας">
        <input
          className={inputClass}
          type="email"
          value={form.footer_contact_email || ''}
          onChange={set('footer_contact_email')}
        />
      </Field>
      <Field label="Τηλέφωνο">
        <input
          className={inputClass}
          value={form.footer_contact_phone || ''}
          onChange={set('footer_contact_phone')}
        />
      </Field>
      <Field label="Διεύθυνση">
        <input
          className={inputClass}
          value={form.footer_address || ''}
          onChange={set('footer_address')}
        />
      </Field>
      <Field label="Ωράριο">
        <input
          className={inputClass}
          value={form.footer_hours || ''}
          onChange={set('footer_hours')}
        />
      </Field>
    </div>
  );
}

export function RentHeroStudioFields({ form, setForm, saving = false }) {
  const set = (key) => (e) => setForm((p) => ({ ...p, [key]: e.target.value }));
  return (
    <div className="pdw-builder__stack">
      <p className="pdw-builder__subhead">Κείμενα hero</p>
      <Field label="Τίτλος">
        <input
          className={inputClass}
          value={form.rent_guest_hero_title || ''}
          onChange={set('rent_guest_hero_title')}
          placeholder={DEFAULT_RENT_APP_BRANDING.rent_guest_hero_title}
        />
      </Field>
      <Field label="Τονισμένη γραμμή">
        <input
          className={inputClass}
          value={form.rent_guest_hero_title_accent || ''}
          onChange={set('rent_guest_hero_title_accent')}
          placeholder={DEFAULT_RENT_APP_BRANDING.rent_guest_hero_title_accent}
        />
      </Field>
      <Field label="Περιγραφή">
        <textarea
          className={inputClass}
          rows={3}
          value={form.rent_guest_hero_copy || ''}
          onChange={set('rent_guest_hero_copy')}
          placeholder={DEFAULT_RENT_APP_BRANDING.rent_guest_hero_copy}
        />
      </Field>
      <p className="pdw-builder__subhead">Φωτογραφίες hero</p>
      <PageSliderEditor
        page="rent"
        compact
        enabled={Boolean(form.rent_slider_enabled)}
        autoplay={form.rent_slider_autoplay !== false}
        intervalSec={form.rent_slider_interval_sec}
        options={form.rent_slider_options}
        slides={form.rent_slider_slides}
        saving={saving}
        onChange={(next) =>
          setForm((p) => ({
            ...p,
            ...pageSliderPatch('rent', next),
          }))
        }
      />
    </div>
  );
}

function revealRentFleetPreview() {
  if (typeof document === 'undefined') return;
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      document.getElementById('rent-guest-fleet')?.scrollIntoView({
        behavior: 'smooth',
        block: 'nearest',
      });
    });
  });
}

export function RentFleetStudioFields({ form, setForm, initialTab = 'layout' }) {
  const tab = initialTab === 'card' ? 'card' : 'layout';
  const pick = (key) => (id) => {
    setForm((p) => ({ ...p, [key]: id }));
    revealRentFleetPreview();
  };
  return (
    <div className="pdw-builder__stack">
      {tab === 'card' ? (
        <>
          <p className="pdw-builder__subhead">Στυλ κάρτας οχήματος</p>
          <TemplatePicker
            category="rent_fleet_card"
            templates={RENT_FLEET_CARD_TEMPLATES}
            value={form.rent_fleet_card_template || 'rent_premium'}
            onChange={pick('rent_fleet_card_template')}
            columns={2}
            compact
            accent="teal"
          />
        </>
      ) : (
        <>
          <p className="pdw-builder__subhead">Διάταξη στόλου</p>
          <TemplatePicker
            category="rent_fleet_layout"
            templates={RENT_FLEET_LAYOUT_TEMPLATES}
            value={form.rent_fleet_layout_template || 'rent_grid_three'}
            onChange={pick('rent_fleet_layout_template')}
            columns={2}
            compact
            accent="teal"
          />
        </>
      )}
    </div>
  );
}

export function RentNewsletterStudioFields({ form, setForm }) {
  const set = (key) => (e) => {
    const value = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    setForm((p) => ({ ...p, [key]: value }));
  };
  return (
    <div className="pdw-builder__stack">
      <p className="pdw-builder__subhead">Newsletter</p>
      <label className="flex items-center gap-2 text-sm font-semibold text-slate-800">
        <input
          type="checkbox"
          checked={form.rent_newsletter_enabled !== false}
          onChange={set('rent_newsletter_enabled')}
        />
        Εμφάνιση στο /rent
      </label>
      <Field label="Τίτλος">
        <textarea
          className={inputClass}
          rows={2}
          value={form.rent_newsletter_title || ''}
          onChange={set('rent_newsletter_title')}
          placeholder={DEFAULT_RENT_NEWSLETTER.title}
        />
      </Field>
      <Field label="Κείμενο κουμπιού">
        <input
          className={inputClass}
          value={form.rent_newsletter_button_label || ''}
          onChange={set('rent_newsletter_button_label')}
          placeholder={DEFAULT_RENT_NEWSLETTER.button_label}
        />
      </Field>
      <Field label="Placeholder email">
        <input
          className={inputClass}
          value={form.rent_newsletter_email_placeholder || ''}
          onChange={set('rent_newsletter_email_placeholder')}
          placeholder={DEFAULT_RENT_NEWSLETTER.email_placeholder}
        />
      </Field>
      <Field label="Χρώμα panel">
        <input
          className={inputClass}
          value={form.rent_newsletter_panel_color || DEFAULT_RENT_NEWSLETTER.panel_color}
          onChange={set('rent_newsletter_panel_color')}
          placeholder={DEFAULT_RENT_NEWSLETTER.panel_color}
        />
      </Field>
      <ImageDropField
        label="Φωτογραφία"
        hint="Αριστερά στη λωρίδα newsletter"
        value={form.rent_newsletter_image_url || ''}
        onChange={(url) => setForm((p) => ({ ...p, rent_newsletter_image_url: url || '' }))}
        onUpload={async (file) => {
          const result = await uploadSiteAsset('rent_newsletter', file);
          return result?.url || result;
        }}
      />
    </div>
  );
}
