import { useEffect, useRef, useState } from 'react';
import { QRCode } from 'react-qr-code';
import toast from 'react-hot-toast';
import { fetchTenantBrandingSettings } from '../../services/growthApi.js';
import {
  getOfficeShareDisplayName,
  getOfficeWalletUrl,
} from '../../lib/platform/officePublicUrl.js';

/**
 * Dashboard card: per-office My Wallet QR + public link for customers.
 */
export default function OfficeWalletShareCard({ compact = false }) {
  const [walletUrl, setWalletUrl] = useState('');
  const [officeName, setOfficeName] = useState('');
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState(false);
  const qrRef = useRef(null);
  const modalQrRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    const contextHost =
      typeof window !== 'undefined' ? window.location.hostname : '';
    const applyFallback = () => {
      setWalletUrl(getOfficeWalletUrl({}, { contextHost }));
      setOfficeName((prev) => prev || 'Γραφείο');
      setLoading(false);
    };
    const timeoutId = window.setTimeout(() => {
      if (!cancelled) applyFallback();
    }, 2200);
    fetchTenantBrandingSettings()
      .then((branding) => {
        if (cancelled) return;
        const office = branding || {};
        setWalletUrl(getOfficeWalletUrl(office, { contextHost }));
        setOfficeName(getOfficeShareDisplayName(office));
        setLoading(false);
      })
      .catch(() => {
        if (!cancelled) applyFallback();
      })
      .finally(() => {
        window.clearTimeout(timeoutId);
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
      window.clearTimeout(timeoutId);
    };
  }, []);

  useEffect(() => {
    if (!expanded) return undefined;
    const onKey = (event) => {
      if (event.key === 'Escape') setExpanded(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [expanded]);

  const copyLink = async () => {
    if (!walletUrl) return;
    try {
      await navigator.clipboard.writeText(walletUrl);
      toast.success('Ο σύνδεσμος My Wallet αντιγράφηκε');
    } catch {
      toast.error('Αποτυχία αντιγραφής');
    }
  };

  const openLink = () => {
    if (!walletUrl) return;
    window.open(walletUrl, '_blank', 'noopener,noreferrer');
  };

  const printSheet = () => {
    if (!walletUrl) return;
    const w = window.open('', '_blank', 'width=720,height=900');
    if (!w) {
      toast.error('Επιτρέψτε pop-up για εκτύπωση');
      return;
    }
    const title = officeName ? `My Wallet — ${officeName}` : 'My Wallet';
    const svg =
      modalQrRef.current?.querySelector('svg') || qrRef.current?.querySelector('svg');
    const qrHtml = svg
      ? new XMLSerializer().serializeToString(svg)
      : `<p style="font-family:monospace;font-size:12px;word-break:break-all">${walletUrl}</p>`;
    w.document.write(`
      <!DOCTYPE html><html lang="el"><head><meta charset="utf-8"/>
      <title>${title.replace(/</g, '')}</title>
      <style>
        body { font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", sans-serif; padding: 36px; max-width: 640px; margin: 0 auto; color: #1d1d1f; }
        h1 { font-size: 1.45rem; letter-spacing: -0.035em; margin: 0 0 8px; font-weight: 700; }
        p { color: #6e6e73; line-height: 1.55; letter-spacing: -0.01em; }
        .url { font-family: ui-monospace, monospace; font-size: 13px; word-break: break-all; background: #f5f5f7; padding: 14px; border-radius: 14px; color: #1d1d1f; }
        .qr { margin: 28px auto; width: 220px; height: 220px; display: flex; align-items: center; justify-content: center; background: #fff; border-radius: 18px; border: 1px solid rgba(0,0,0,0.06); }
        .qr svg { width: 180px; height: 180px; }
        .note { font-size: 13px; color: #86868b; margin-top: 24px; }
      </style></head><body>
      <h1>${title.replace(/</g, '')}</h1>
      <p>Σκανάρετε για να ανοίξετε το My Wallet και το εισιτήριό σας.</p>
      <div class="qr">${qrHtml}</div>
      <p class="url">${walletUrl.replace(/</g, '')}</p>
      <p class="note">Μετά τη σύνδεση εμφανίζεται το QR επιβίβασης.</p>
      </body></html>`);
    w.document.close();
    w.focus();
    w.print();
  };

  const qrSize = compact ? 56 : 88;

  return (
    <>
      <section className={`dash-apple-panel${compact ? ' dash-apple-panel--compact' : ''}`}>
        <div className="dash-apple-panel__head">
          <div>
            <h3 className="dash-apple-panel__title">My Wallet — QR</h3>
            <p className="dash-apple-panel__meta">
              {officeName ? `${officeName} · ` : ''}
              Σύνδεσμος εισιτηρίων για πελάτες
            </p>
          </div>
          {compact ? (
            <button
              type="button"
              onClick={() => setExpanded(true)}
              disabled={!walletUrl}
              className="dash-apple-link"
            >
              Μεγέθυνση
              <span className="material-symbols-outlined">open_in_full</span>
            </button>
          ) : null}
        </div>

        <div className={`dash-apple-wallet${compact ? ' dash-apple-wallet--compact' : ''}`}>
          <button
            type="button"
            ref={qrRef}
            className="dash-apple-wallet__qr"
            onClick={() => walletUrl && setExpanded(true)}
            disabled={!walletUrl}
            aria-label="Μεγέθυνση QR My Wallet"
          >
            {loading || !walletUrl ? (
              <span className="text-xs font-semibold text-[#94a3b8]">Φόρτωση…</span>
            ) : (
              <QRCode value={walletUrl} size={qrSize} bgColor="transparent" />
            )}
          </button>
          <div className="dash-apple-wallet__body">
            <div className="dash-apple-wallet__url">
              <p className="dash-apple-wallet__url-label">Σύνδεσμος</p>
              <code>{loading ? '…' : walletUrl || '—'}</code>
            </div>
            <div className="dash-apple-wallet__actions">
              <button type="button" onClick={copyLink} disabled={!walletUrl} className="dash-apple-btn dash-apple-btn--primary">
                <span className="material-symbols-outlined">content_copy</span>
                Αντιγραφή
              </button>
              <button type="button" onClick={openLink} disabled={!walletUrl} className="dash-apple-btn dash-apple-btn--secondary">
                <span className="material-symbols-outlined">open_in_new</span>
                Άνοιγμα
              </button>
              <button type="button" onClick={printSheet} disabled={!walletUrl} className="dash-apple-btn dash-apple-btn--ghost">
                <span className="material-symbols-outlined">print</span>
                Εκτύπωση
              </button>
            </div>
          </div>
        </div>
      </section>

      {expanded ? (
        <div
          className="dash-apple-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="wallet-qr-title"
          onClick={() => setExpanded(false)}
        >
          <div className="dash-apple-modal__card" onClick={(event) => event.stopPropagation()}>
            <div className="dash-apple-modal__head">
              <div>
                <h3 id="wallet-qr-title" className="dash-apple-panel__title">
                  My Wallet — QR
                </h3>
                <p className="dash-apple-panel__meta">
                  {officeName ? `${officeName} · ` : ''}
                  Σκανάρετε για είσοδο πελατών
                </p>
              </div>
              <button
                type="button"
                className="dash-apple-pill"
                onClick={() => setExpanded(false)}
              >
                Κλείσιμο
              </button>
            </div>
            <div ref={modalQrRef} className="dash-apple-modal__qr">
              {walletUrl ? <QRCode value={walletUrl} size={196} bgColor="transparent" /> : null}
            </div>
            <code className="dash-apple-modal__url">{walletUrl}</code>
            <div className="dash-apple-wallet__actions">
              <button type="button" onClick={copyLink} disabled={!walletUrl} className="dash-apple-btn dash-apple-btn--primary">
                <span className="material-symbols-outlined">content_copy</span>
                Αντιγραφή
              </button>
              <button type="button" onClick={openLink} disabled={!walletUrl} className="dash-apple-btn dash-apple-btn--secondary">
                <span className="material-symbols-outlined">open_in_new</span>
                Άνοιγμα
              </button>
              <button type="button" onClick={printSheet} disabled={!walletUrl} className="dash-apple-btn dash-apple-btn--ghost">
                <span className="material-symbols-outlined">print</span>
                Εκτύπωση
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
