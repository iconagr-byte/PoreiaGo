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
export default function OfficeWalletShareCard() {
  const [walletUrl, setWalletUrl] = useState('');
  const [officeName, setOfficeName] = useState('');
  const [loading, setLoading] = useState(true);
  const qrRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    const contextHost =
      typeof window !== 'undefined' ? window.location.hostname : '';
    fetchTenantBrandingSettings()
      .then((branding) => {
        if (cancelled) return;
        const office = branding || {};
        setWalletUrl(getOfficeWalletUrl(office, { contextHost }));
        setOfficeName(getOfficeShareDisplayName(office));
      })
      .catch(() => {
        if (!cancelled) {
          setWalletUrl(getOfficeWalletUrl({}, { contextHost }));
          setOfficeName('Γραφείο');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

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
    const svg = qrRef.current?.querySelector('svg');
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

  return (
    <section className="dash-apple-panel">
      <div className="dash-apple-panel__head">
        <div>
          <h3 className="dash-apple-panel__title">My Wallet — QR</h3>
          <p className="dash-apple-panel__meta">
            {officeName ? `${officeName} · ` : ''}
            Σύνδεσμος εισιτηρίων λεωφορείου για πελάτες
          </p>
        </div>
      </div>

      <div className="dash-apple-wallet">
        <div ref={qrRef} className="dash-apple-wallet__qr">
          {loading || !walletUrl ? (
            <span className="text-xs font-semibold text-[#94a3b8]">Φόρτωση…</span>
          ) : (
            <QRCode value={walletUrl} size={88} bgColor="transparent" />
          )}
        </div>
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
  );
}
