import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import {
  DEFAULT_FISCAL_SETTINGS,
  FISCAL_PROVIDERS,
  FISCAL_PROVIDER_GROUPS,
  fetchFiscalSettings,
  updateFiscalSettings,
} from '../../services/fiscalSettingsApi.js';
import FiscalPipelineHelp from './FiscalPipelineHelp.jsx';
import FiscalProviderActivateWizard from './FiscalProviderActivateWizard.jsx';
import { API_BASE } from '../../config/api.js';
import { isValidGreekAfm, normalizeGreekAfm } from '../../lib/fiscal/greekAfm.js';
import {
  shouldHideGlobalFiscalSeries,
  shouldShowYpahesActivationBanner,
} from '../../lib/fiscal/fiscalWizardGuards.js';

const INPUT_CLASS =
  'mt-1.5 w-full rounded-xl border border-gray-200/90 bg-gray-50/50 px-4 py-2.5 text-sm text-gray-900 placeholder:text-gray-400 transition focus:border-primary/40 focus:bg-white focus:outline-none focus:ring-2 focus:ring-primary/20';

function readinessTone(ok) {
  if (ok === true) return 'bg-emerald-50 text-emerald-800 border-emerald-200';
  if (ok === false) return 'bg-rose-50 text-rose-800 border-rose-200';
  return 'bg-amber-50 text-amber-900 border-amber-200';
}

function ReadinessChip({ label, ok, detail }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold ${readinessTone(ok)}`}
      title={detail || ''}
    >
      <span className="material-symbols-outlined text-[14px]">
        {ok === true ? 'check_circle' : ok === false ? 'error' : 'pending'}
      </span>
      {label}
    </span>
  );
}
function SectionHeader({ icon, title, subtitle }) {
  return (
    <div className="mb-5">
      <h4 className="font-bold text-gray-900 flex items-center gap-2">
        <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <span className="material-symbols-outlined text-[20px]">{icon}</span>
        </span>
        {title}
      </h4>
      {subtitle ? <p className="text-sm text-gray-500 mt-2 ml-11">{subtitle}</p> : null}
    </div>
  );
}

function SecretField({ label, configured, value, onChange, placeholder }) {
  return (
    <label className="block">
      <span className="text-sm font-bold text-gray-700">{label}</span>
      <input
        type="password"
        autoComplete="off"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={configured ? '••••••••  (αφήστε κενό για να μείνει)' : placeholder}
        className={INPUT_CLASS}
      />
      {configured ? (
        <span className="mt-1.5 inline-flex items-center gap-1 text-xs font-semibold text-emerald-600">
          <span className="material-symbols-outlined text-[14px]">check_circle</span>
          Ρυθμισμένο — συμπληρώστε μόνο για αλλαγή
        </span>
      ) : null}
    </label>
  );
}

function TextField({ label, value, onChange, type = 'text', hint }) {
  return (
    <label className="block">
      <span className="text-sm font-bold text-gray-700">{label}</span>
      <input
        type={type}
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value)}
        className={INPUT_CLASS}
      />
      {hint ? <span className="text-xs text-gray-400 mt-1.5 block">{hint}</span> : null}
    </label>
  );
}

function NumberField({ label, value, onChange }) {
  return (
    <label className="block">
      <span className="text-sm font-bold text-gray-700">{label}</span>
      <input
        type="number"
        value={value ?? ''}
        onChange={(e) => onChange(Number(e.target.value))}
        className={INPUT_CLASS}
      />
    </label>
  );
}

function ProviderCard({ provider, active, onSelect }) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className={`group relative flex flex-col gap-3 rounded-2xl border p-4 text-left transition-all duration-200 ${
        active
          ? 'border-primary bg-gradient-to-br from-primary/[0.08] to-primary/[0.02] shadow-[0_8px_24px_rgba(0,64,223,0.08)] ring-1 ring-primary/20'
          : 'border-gray-200/90 bg-white hover:border-primary/25 hover:shadow-md'
      }`}
    >
      {active ? (
        <span className="absolute top-3 right-3 flex h-6 w-6 items-center justify-center rounded-full bg-primary text-white shadow-sm">
          <span className="material-symbols-outlined text-[16px]">check</span>
        </span>
      ) : null}
      <span
        className={`flex h-11 w-11 items-center justify-center rounded-xl transition-colors ${
          active ? 'bg-primary text-white' : 'bg-gray-100 text-gray-500 group-hover:bg-primary/10 group-hover:text-primary'
        }`}
      >
        <span className="material-symbols-outlined text-[22px]">{provider.icon}</span>
      </span>
      <div className="pr-6">
        <span className={`block text-sm font-bold ${active ? 'text-primary' : 'text-gray-900'}`}>
          {provider.label}
        </span>
        {provider.badge ? (
          <span className="mt-1 inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-800">
            {provider.badge}
          </span>
        ) : null}
        <span className="mt-1 block text-xs leading-relaxed text-gray-500">{provider.description}</span>
      </div>
    </button>
  );
}

export default function FiscalSettingsPanel() {
  const [form, setForm] = useState(DEFAULT_FISCAL_SETTINGS);
  const [secrets, setSecrets] = useState({
    prosvasis_s1code: '',
    prosvasis_bearer: '',
    epsilon_jwt: '',
    softone_api_key: '',
    impact_api_key: '',
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [pipeline, setPipeline] = useState(null);
  const [wizardOpen, setWizardOpen] = useState(false);

  const activeProvider = FISCAL_PROVIDERS.find((p) => p.id === form.provider);

  const loadPipeline = useCallback(async () => {
    try {
      const res = await fetch(`${API_BASE}/api/v1/health`, { credentials: 'omit' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setPipeline(await res.json());
    } catch {
      setPipeline(null);
    }
  }, []);

  const blankSecrets = () => ({
    prosvasis_s1code: '',
    prosvasis_bearer: '',
    epsilon_jwt: '',
    softone_api_key: '',
    impact_api_key: '',
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setForm(await fetchFiscalSettings());
      setSecrets(blankSecrets());
      await loadPipeline();
    } catch (err) {
      toast.error(err.message || 'Αποτυχία φόρτωσης ρυθμίσεων φορολογίας');
    } finally {
      setLoading(false);
    }
  }, [loadPipeline]);

  useEffect(() => {
    load();
  }, [load]);

  const providerReady =
    form.provider === 'native_aade'
      ? Boolean(String(form.issuer_vat || '').trim())
      : form.provider === 'prosvasis'
        ? Boolean(
            form.prosvasis?.app_id &&
              form.prosvasis?.s1code_configured &&
              form.prosvasis?.bearer_token_configured,
          )
        : form.provider === 'epsilon'
          ? Boolean(form.epsilon?.jwt_configured)
          : form.provider === 'softone'
            ? Boolean(form.softone?.api_key_configured)
            : form.provider === 'impact'
              ? Boolean(form.impact?.api_key_configured)
              : false;

  const redisOk = pipeline?.redis?.status === 'ok';
  const celeryOk = pipeline?.celery?.status === 'ok';
  const fiscalHealth = pipeline?.fiscal?.health;
  const setProvider = (provider) => setForm((prev) => ({ ...prev, provider }));
  const setProsvasis = (patch) =>
    setForm((prev) => ({ ...prev, prosvasis: { ...prev.prosvasis, ...patch } }));
  const setEpsilon = (patch) =>
    setForm((prev) => ({ ...prev, epsilon: { ...prev.epsilon, ...patch } }));
  const setSoftone = (patch) =>
    setForm((prev) => ({ ...prev, softone: { ...prev.softone, ...patch } }));
  const setImpact = (patch) =>
    setForm((prev) => ({ ...prev, impact: { ...prev.impact, ...patch } }));

  const issuerVatNormalized = normalizeGreekAfm(form.issuer_vat);
  const issuerVatOk = !issuerVatNormalized || isValidGreekAfm(issuerVatNormalized);

  const onSave = async (e) => {
    e.preventDefault();
    if (issuerVatNormalized && !isValidGreekAfm(issuerVatNormalized)) {
      toast.error('Μη έγκυρο ΑΦΜ εκδότη (απαιτούνται 9 ψηφία με σωστό ψηφίο ελέγχου)');
      return;
    }
    setSaving(true);
    try {
      const patch = {
        provider: form.provider,
        issuer_vat: issuerVatNormalized,
        series_retail: form.series_retail,
        series_invoice: form.series_invoice,
        series_credit_retail: form.series_credit_retail,
        series_credit_invoice: form.series_credit_invoice,
      };

      if (form.provider === 'prosvasis') {
        patch.prosvasis = {
          api_url: form.prosvasis.api_url,
          app_id: form.prosvasis.app_id,
          series_retail: form.prosvasis.series_retail,
          series_invoice: form.prosvasis.series_invoice,
          series_credit_retail: form.prosvasis.series_credit_retail,
          series_credit_invoice: form.prosvasis.series_credit_invoice,
          branch: form.prosvasis.branch,
          default_trdr: form.prosvasis.default_trdr,
          service_mtrl_code: form.prosvasis.service_mtrl_code,
          payment_codes: form.prosvasis.payment_codes,
        };
        if (secrets.prosvasis_s1code.trim()) patch.prosvasis.s1code = secrets.prosvasis_s1code.trim();
        if (secrets.prosvasis_bearer.trim()) patch.prosvasis.bearer_token = secrets.prosvasis_bearer.trim();
      }

      if (form.provider === 'epsilon') {
        patch.epsilon = {
          smart_url: form.epsilon.smart_url,
          retail_item_code: form.epsilon.retail_item_code,
          wholesale_item_code: form.epsilon.wholesale_item_code,
        };
        if (secrets.epsilon_jwt.trim()) patch.epsilon.jwt = secrets.epsilon_jwt.trim();
      }

      if (form.provider === 'softone') {
        patch.softone = {
          api_url: form.softone.api_url,
          issuer_name: form.softone.issuer_name,
          branch_code: form.softone.branch_code,
          item_code: form.softone.item_code,
        };
        if (secrets.softone_api_key.trim()) patch.softone.api_key = secrets.softone_api_key.trim();
      }

      if (form.provider === 'impact') {
        patch.impact = {
          api_url: form.impact.api_url,
          issuer_name: form.impact.issuer_name,
          branch_code: form.impact.branch_code,
          item_code: form.impact.item_code,
        };
        if (secrets.impact_api_key.trim()) patch.impact.api_key = secrets.impact_api_key.trim();
      }

      const data = await updateFiscalSettings(patch);
      setForm(data);
      setSecrets(blankSecrets());
      toast.success('Οι ρυθμίσεις φορολογικής έκδοσης αποθηκεύτηκαν');
    } catch (err) {
      toast.error(err.message || 'Αποτυχία αποθήκευσης');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <section className="bg-white rounded-[28px] border border-black/[0.06] p-10 text-center text-gray-400 shadow-sm">
        <span className="material-symbols-outlined text-4xl mb-3 animate-pulse text-primary/40">receipt_long</span>
        <p>Φόρτωση ρυθμίσεων φορολογίας…</p>
      </section>
    );
  }

  return (
    <section className="bg-white rounded-[28px] border border-black/[0.06] shadow-sm overflow-hidden">
      <div className="px-6 py-5 border-b border-gray-100 flex flex-wrap items-center justify-between gap-4 bg-gradient-to-r from-primary/5 via-violet-500/[0.04] to-white">
        <div>
          <h3 className="font-bold text-xl flex items-center gap-2 text-gray-900">
            <span className="material-symbols-outlined text-primary">receipt_long</span>
            Φορολογική έκδοση
          </h3>
          <p className="text-sm text-gray-500 mt-1 max-w-xl">
            ΑΠΥ & τιμολόγια μετά την πληρωμή — myDATA MARK, Celery pipeline, email/SMS επιβεβαίωση
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {activeProvider ? (
            <span className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-full bg-primary/10 text-primary border border-primary/15">
              <span className="material-symbols-outlined text-[16px]">{activeProvider.icon}</span>
              {activeProvider.label}
            </span>
          ) : null}
          <button
            type="button"
            onClick={() => setWizardOpen(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-teal-700 text-white text-xs font-bold shadow-lg shadow-teal-700/20 hover:bg-teal-800 transition-colors"
          >
            <span className="material-symbols-outlined text-[16px]">rocket_launch</span>
            Ενεργοποίηση παρόχου
          </button>
          <FiscalPipelineHelp className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-violet-200/80 bg-white text-violet-800 text-xs font-bold hover:bg-violet-50 shadow-sm transition-colors" />
        </div>
      </div>

      {shouldShowYpahesActivationBanner({ provider: form.provider, providerReady }) ? (
        <div className="mx-6 mt-6 rounded-2xl border border-teal-200/80 bg-gradient-to-br from-teal-50 via-white to-emerald-50/50 p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center gap-4">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-teal-600 text-white shadow-md shadow-teal-600/25">
            <span className="material-symbols-outlined text-[26px]">verified</span>
          </span>
          <div className="flex-1 min-w-0">
            <p className="font-bold text-gray-900">Οδηγός ενεργοποίησης ΥΠΑΗΕΣ</p>
            <p className="text-sm text-gray-600 mt-1 leading-relaxed">
              SoftOne ή Impact σε λίγα βήματα: επιλογή παρόχου → API key → έλεγχος σύνδεσης →
              ενεργοποίηση για το γραφείο.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setWizardOpen(true)}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-full bg-teal-700 text-white text-sm font-bold shrink-0 shadow-lg shadow-teal-700/20 hover:bg-teal-800"
          >
            Ξεκίνα wizard
            <span className="material-symbols-outlined text-[18px]">arrow_forward</span>
          </button>
        </div>
      ) : null}

      <form onSubmit={onSave} className="p-6 space-y-8">
        <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-sm font-bold text-slate-900">Κατάσταση pipeline</p>
              <p className="text-xs text-slate-500 mt-0.5">
                Redis / Celery από `/health` · κλειδιά παρόχου από τις ρυθμίσεις γραφείου
              </p>
            </div>
            <button
              type="button"
              onClick={loadPipeline}
              className="text-xs font-bold text-primary hover:underline"
            >
              Ανανέωση
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            <ReadinessChip label="Redis" ok={pipeline ? redisOk : null} detail={pipeline?.redis?.detail} />
            <ReadinessChip
              label="Celery worker"
              ok={pipeline?.celery ? celeryOk : null}
              detail={
                pipeline?.celery?.detail ||
                (pipeline?.celery?.workers || []).join(', ') ||
                'Μετά το deploy θα εμφανίζεται εδώ'
              }
            />
            <ReadinessChip
              label={`Fiscal ${fiscalHealth || '—'}`}
              ok={fiscalHealth === 'ok' ? true : fiscalHealth === 'degraded' ? false : null}
              detail={
                pipeline?.fiscal
                  ? `issued=${pipeline.fiscal.issued} pending=${pipeline.fiscal.pending} stuck=${pipeline.fiscal.stuck_candidates}`
                  : ''
              }
            />
            <ReadinessChip
              label="Κλειδιά παρόχου"
              ok={providerReady}
              detail={
                providerReady
                  ? 'Τα απαραίτητα secrets/πεδία φαίνονται συμπληρωμένα'
                  : 'Συμπλήρωσε secrets παρόχου ή ΑΦΜ για native AADE'
              }
            />
          </div>
          <p className="text-[11px] text-slate-500 leading-relaxed">
            Οδηγός: <code className="text-[11px]">docs/FISCAL-PROVIDER-SETUP.md</code> · Πάροχοι
            ΥΠΑΗΕΣ: SoftOne, Impact · Άλλα: myDATA απευθείας, Prosvasis/Epsilon ERP.
          </p>
        </div>

        <div className="space-y-8">
          {FISCAL_PROVIDER_GROUPS.map((group) => {
            const items = FISCAL_PROVIDERS.filter((p) => p.group === group.id);
            if (!items.length) return null;
            return (
              <div key={group.id}>
                <SectionHeader icon="storefront" title={group.title} subtitle={group.subtitle} />
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {items.map((p) => (
                    <ProviderCard
                      key={p.id}
                      provider={p}
                      active={form.provider === p.id}
                      onSelect={() => setProvider(p.id)}
                    />
                  ))}
                </div>
              </div>
            );
          })}
        </div>

        <div className="rounded-2xl border border-gray-100 bg-gray-50/40 p-5 sm:p-6">
          <SectionHeader icon="badge" title="Στοιχεία εκδότη" />
          <div className="grid gap-4 sm:grid-cols-3">
            <label className="block">
              <span className="text-sm font-bold text-gray-700">ΑΦΜ εκδότη</span>
              <input
                type="text"
                inputMode="numeric"
                maxLength={9}
                value={form.issuer_vat ?? ''}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    issuer_vat: e.target.value.replace(/\D/g, '').slice(0, 9),
                  }))
                }
                className={INPUT_CLASS}
              />
              {form.issuer_vat && !issuerVatOk ? (
                <span className="mt-1.5 block text-xs font-semibold text-rose-600">
                  Απαιτείται έγκυρο ελληνικό ΑΦΜ 9 ψηφίων
                </span>
              ) : null}
            </label>
            {shouldHideGlobalFiscalSeries(form.provider) ? (
              <p className="sm:col-span-2 text-sm text-gray-500 leading-relaxed self-end pb-2">
                {form.provider === 'prosvasis'
                  ? 'Οι σειρές Prosvasis GO ορίζονται στα αριθμητικά πεδία του καναλιού παρακάτω — όχι εδώ.'
                  : 'Οι σειρές Epsilon Smart ρυθμίζονται μέσα στις ρυθμίσεις e-Shop του Epsilon Smart — το κανάλι αγνοεί τις σειρές ΑΠΥ/ΤΠΥ.'}
              </p>
            ) : (
              <>
                <TextField
                  label="Σειρά λιανικής (ΑΠΥ)"
                  value={form.series_retail}
                  onChange={(v) => setForm((prev) => ({ ...prev, series_retail: v }))}
                />
                <TextField
                  label="Σειρά τιμολογίου"
                  value={form.series_invoice}
                  onChange={(v) => setForm((prev) => ({ ...prev, series_invoice: v }))}
                />
              </>
            )}
            {form.provider === 'softone' || form.provider === 'impact' ? (
              <>
                <TextField
                  label="Σειρά πιστωτικού λιανικής"
                  value={form.series_credit_retail}
                  onChange={(v) => setForm((prev) => ({ ...prev, series_credit_retail: v }))}
                />
                <TextField
                  label="Σειρά πιστωτικού τιμολογίου"
                  value={form.series_credit_invoice}
                  onChange={(v) => setForm((prev) => ({ ...prev, series_credit_invoice: v }))}
                />
              </>
            ) : null}
          </div>
          {form.provider === 'native_aade' ? (
            <div className="mt-5 flex gap-3 rounded-2xl border border-amber-200/80 bg-gradient-to-r from-amber-50 to-orange-50/50 p-4">
              <span className="material-symbols-outlined text-amber-600 shrink-0">info</span>
              <p className="text-sm text-amber-900/90 leading-relaxed">
                Για <strong>Native AADE</strong>, τα credentials (
                <code className="text-xs bg-white/70 px-1 rounded">AADE_USER_ID</code>,{' '}
                <code className="text-xs bg-white/70 px-1 rounded">AADE_SUBSCRIPTION_KEY</code>,{' '}
                <code className="text-xs bg-white/70 px-1 rounded">AADE_VAT_NUMBER</code>) ρυθμίζονται στο
                περιβάλλον του server — όχι εδώ.
              </p>
            </div>
          ) : null}
        </div>

        {form.provider === 'prosvasis' ? (
          <div className="rounded-2xl border border-sky-100 bg-sky-50/30 p-5 sm:p-6 space-y-4">
            <SectionHeader
              icon="cloud_sync"
              title="Prosvasis GO"
              subtitle="ENTERSOFTONE GO API. Τα στοιχεία τα δίνει η ENTERSOFTONE ή ο συνεργάτης σας. Οι κωδικοί αποθηκεύονται κρυπτογραφημένοι."
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField label="API URL" value={form.prosvasis.api_url} onChange={(v) => setProsvasis({ api_url: v })} />
              <TextField label="App ID" value={form.prosvasis.app_id} onChange={(v) => setProsvasis({ app_id: v })} />
              <SecretField
                label="Username (s1code)"
                configured={form.prosvasis.s1code_configured}
                value={secrets.prosvasis_s1code}
                onChange={(v) => setSecrets((s) => ({ ...s, prosvasis_s1code: v }))}
                placeholder="Username API"
              />
              <SecretField
                label="Token"
                configured={form.prosvasis.bearer_token_configured}
                value={secrets.prosvasis_bearer}
                onChange={(v) => setSecrets((s) => ({ ...s, prosvasis_bearer: v }))}
                placeholder="Token API"
              />
              <NumberField
                label="Σειρά απόδειξης ΑΠΥ (αριθμός)"
                value={form.prosvasis.series_retail}
                onChange={(v) => setProsvasis({ series_retail: v })}
              />
              <NumberField
                label="Σειρά τιμολογίου ΤΠΥ (αριθμός)"
                value={form.prosvasis.series_invoice}
                onChange={(v) => setProsvasis({ series_invoice: v })}
              />
              <NumberField
                label="Σειρά πιστωτικού λιανικής (αριθμός)"
                value={form.prosvasis.series_credit_retail ?? ''}
                onChange={(v) => setProsvasis({ series_credit_retail: v })}
              />
              <NumberField
                label="Σειρά πιστωτικού τιμολογίου (αριθμός)"
                value={form.prosvasis.series_credit_invoice ?? ''}
                onChange={(v) => setProsvasis({ series_credit_invoice: v })}
              />
              <NumberField
                label="Πελάτης λιανικής (TRDR)"
                value={form.prosvasis.default_trdr}
                onChange={(v) => setProsvasis({ default_trdr: v })}
              />
              <NumberField label="Υποκατάστημα (branch)" value={form.prosvasis.branch} onChange={(v) => setProsvasis({ branch: v })} />
              <TextField
                label="Κωδικός υπηρεσίας (mtrl)"
                value={form.prosvasis.service_mtrl_code}
                onChange={(v) => setProsvasis({ service_mtrl_code: v })}
              />
            </div>
          </div>
        ) : null}

        {form.provider === 'epsilon' ? (
          <div className="rounded-2xl border border-violet-100 bg-violet-50/25 p-5 sm:p-6 space-y-4">
            <SectionHeader
              icon="hub"
              title="Epsilon Smart"
              subtitle="Beta / Πειραματικό · JWT Bearer και κωδικοί ειδών για λιανική / χονδρική."
            />
            <div className="flex gap-3 rounded-2xl border border-amber-200/80 bg-amber-50/70 p-4">
              <span className="material-symbols-outlined text-amber-600 shrink-0">science</span>
              <p className="text-sm text-amber-950/90 leading-relaxed">
                Το κανάλι είναι πειραματικό: το στατικό JWT λήγει σε 30 λεπτά χωρίς login/refresh,
                τα πιστωτικά δεν υποστηρίζονται από το e-Shop API (εκδίδονται μέσα στο Epsilon Smart)
                και το <code className="text-xs bg-white/70 px-1 rounded">InsertDocuments</code> επιστρέφει
                μόνο SmartDocId, όχι myDATA MARK. Το Smart URL πρέπει να είναι HTTPS σε{' '}
                <code className="text-xs bg-white/70 px-1 rounded">*.epsilonnet.gr</code>.
              </p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField
                label="Smart URL"
                value={form.epsilon.smart_url}
                onChange={(v) => setEpsilon({ smart_url: v })}
                hint="Μόνο https://*.epsilonnet.gr (π.χ. https://epsilonsmart.epsilonnet.gr)"
              />
              <SecretField
                label="JWT / Bearer"
                configured={form.epsilon.jwt_configured}
                value={secrets.epsilon_jwt}
                onChange={(v) => setSecrets((s) => ({ ...s, epsilon_jwt: v }))}
                placeholder="JWT token"
              />
              <TextField
                label="Κωδικός είδους λιανικής"
                value={form.epsilon.retail_item_code}
                onChange={(v) => setEpsilon({ retail_item_code: v })}
              />
              <TextField
                label="Κωδικός είδους χονδρικής"
                value={form.epsilon.wholesale_item_code}
                onChange={(v) => setEpsilon({ wholesale_item_code: v })}
              />
            </div>
          </div>
        ) : null}

        {form.provider === 'softone' || form.provider === 'impact' ? (
          <div
            className={`rounded-2xl border p-5 sm:p-6 space-y-4 ${
              form.provider === 'softone'
                ? 'border-teal-100 bg-teal-50/25'
                : 'border-indigo-100 bg-indigo-50/25'
            }`}
          >
            <SectionHeader
              icon={form.provider === 'softone' ? 'apartment' : 'receipt_long'}
              title={form.provider === 'softone' ? 'SoftOne eINVOICING' : 'Impact EINVOICING'}
              subtitle="Login με ΑΦΜ + API key · αποστολή μέσω /Invoice/json (EliseCore)."
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField
                label="API URL"
                value={form[form.provider].api_url}
                onChange={(v) =>
                  form.provider === 'softone' ? setSoftone({ api_url: v }) : setImpact({ api_url: v })
                }
                hint={
                  form.provider === 'softone'
                    ? 'Prod: https://einvoice.s1ecos.gr · Demo: https://einvoice-demo.s1ecos.gr'
                    : 'Prod: https://einvoiceapi.impact.gr · UAT: https://einvoiceapiuat.impact.gr'
                }
              />
              <SecretField
                label="API Key"
                configured={form[form.provider].api_key_configured}
                value={secrets[`${form.provider}_api_key`]}
                onChange={(v) =>
                  setSecrets((s) => ({
                    ...s,
                    [`${form.provider}_api_key`]: v,
                  }))
                }
                placeholder="API key από portal παρόχου"
              />
              <TextField
                label="Επωνυμία εκδότη"
                value={form[form.provider].issuer_name}
                onChange={(v) =>
                  form.provider === 'softone'
                    ? setSoftone({ issuer_name: v })
                    : setImpact({ issuer_name: v })
                }
              />
              <NumberField
                label="Υποκατάστημα (branch code)"
                value={form[form.provider].branch_code}
                onChange={(v) =>
                  form.provider === 'softone'
                    ? setSoftone({ branch_code: v })
                    : setImpact({ branch_code: v })
                }
              />
              <TextField
                label="Κωδικός είδους / υπηρεσίας"
                value={form[form.provider].item_code}
                onChange={(v) =>
                  form.provider === 'softone' ? setSoftone({ item_code: v }) : setImpact({ item_code: v })
                }
              />
            </div>
          </div>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-gray-100">
          <p className="text-xs text-gray-400 max-w-md">
            Οι αλλαγές ισχύουν για νέες εκδόσεις μετά την αποθήκευση. Για ουρά & σφάλματα, δείτε Πληρωμές → Fiscal.
          </p>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-6 py-2.5 rounded-full bg-primary text-white font-bold text-sm shadow-lg shadow-primary/20 disabled:opacity-50 hover:opacity-90 transition-opacity"
          >
            <span className="material-symbols-outlined text-[18px]">save</span>
            {saving ? 'Αποθήκευση…' : 'Αποθήκευση'}
          </button>
        </div>
      </form>

      <FiscalProviderActivateWizard
        open={wizardOpen}
        initialSettings={form}
        onCancel={async () => {
          setWizardOpen(false);
          await load();
        }}
        onActivated={async () => {
          setWizardOpen(false);
          await load();
        }}
      />
    </section>
  );
}
