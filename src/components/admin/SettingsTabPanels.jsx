import PlatformSettingsPanel from './PlatformSettingsPanel.jsx';
import PaymentManagementPanel from './PaymentManagementPanel.jsx';
import FiscalSettingsPanel from './FiscalSettingsPanel.jsx';
import SeatPricingPanel from './SeatPricingPanel.jsx';
import TripExtrasEditor from './TripExtrasEditor.jsx';
import UsersManagementPanel from './UsersManagementPanel.jsx';
import BrandingPanel from './BrandingPanel.jsx';
import HomepageSettingsPanel from './HomepageSettingsPanel.jsx';
import PartnerWebhooksPanel from './PartnerWebhooksPanel.jsx';
import GdprCompliancePanel from './GdprCompliancePanel.jsx';
import LoginAuditPanel from './LoginAuditPanel.jsx';
import ContractsPanel from './ContractsPanel.jsx';
import SuperAdminPanel from './SuperAdminPanel.jsx';
import AdminPasswordResetPanel from './AdminPasswordResetPanel.jsx';
import SaasConnectionPanel from './SaasConnectionPanel.jsx';
import BackupPanel from './BackupPanel.jsx';
import TeltonikaDevicesPanel from './TeltonikaDevicesPanel.jsx';
import TripReminderSettingsPanel from './TripReminderSettingsPanel.jsx';
import { isSaasSuperAdmin } from '../../lib/saasJwt.js';
import { PLATFORM_ONLY_TAB_IDS } from '../../lib/admin/settingsTabs.js';
import { officeShowsBusSeatTools } from '../../lib/admin/officeDesignPages.js';

/** Κοινό περιεχόμενο καρτελών ρυθμίσεων — tenant + super admin. */
export default function SettingsTabPanels({
  tab,
  onOpenPayments,
  contractPrefs,
  officeMode = 'trips_only',
  onOpenDesignMenu,
}) {
  const superAdmin = isSaasSuperAdmin();
  const showBusSeatTools = officeShowsBusSeatTools(officeMode);
  if (PLATFORM_ONLY_TAB_IDS.has(tab) && !superAdmin) {
    return (
      <div className="rounded-[24px] border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
        Η ενότητα «{tab}» είναι μόνο για διαχειριστή πλατφόρμας (super admin).
      </div>
    );
  }

  if (tab === 'tenants') return <SuperAdminPanel />;
  if (tab === 'password_reset') return <AdminPasswordResetPanel />;
  if (tab === 'saas_infra') return <SaasConnectionPanel />;
  if (tab === 'backup') return <BackupPanel />;
  if (tab === 'telematics') return <TeltonikaDevicesPanel />;
  if (tab === 'trip_reminder') {
    if (!showBusSeatTools) {
      return (
        <div className="rounded-[24px] border border-slate-200 bg-slate-50 p-6 text-sm text-slate-600">
          Η υπενθύμιση εκδρομής δεν ισχύει για γραφείο μόνο ενοικιάσεων.
        </div>
      );
    }
    return <TripReminderSettingsPanel />;
  }

  if (tab === 'platform') {
    return (
      <div className="space-y-8">
        <PlatformSettingsPanel
          onOpenPayments={onOpenPayments}
          officeMode={officeMode}
        />
        {showBusSeatTools ? (
          <>
            <div id="seat-pricing" className="scroll-mt-28 space-y-3">
              <div className="flex items-center gap-3 px-1">
                <div className="h-px flex-1 bg-slate-200" />
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Θέσεις & τιμές
                </p>
                <div className="h-px flex-1 bg-slate-200" />
              </div>
              <SeatPricingPanel />
            </div>
            <div id="trip-extras" className="scroll-mt-28 space-y-3">
              <div className="flex items-center gap-3 px-1">
                <div className="h-px flex-1 bg-slate-200" />
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Υπηρεσίες εκδρομής
                </p>
                <div className="h-px flex-1 bg-slate-200" />
              </div>
              <TripExtrasEditor />
            </div>
          </>
        ) : null}
      </div>
    );
  }
  if (tab === 'payments') return <PaymentManagementPanel />;
  if (tab === 'fiscal') return <FiscalSettingsPanel />;
  if (tab === 'contracts') {
    return (
      <ContractsPanel
        initialPlan={contractPrefs?.plan}
        initialInterval={contractPrefs?.interval}
        focusRentModule={Boolean(contractPrefs?.focusRentModule)}
      />
    );
  }
  if (tab === 'compliance') return <GdprCompliancePanel />;
  if (tab === 'logins') return <LoginAuditPanel />;
  if (tab === 'homepage') return <HomepageSettingsPanel onOpenMenu={onOpenDesignMenu} />;
  // Domain της προσωπικής σελίδας γραφείου — όχι κάτω από platform Growth.
  if (tab === 'domain') return <BrandingPanel />;
  if (tab === 'growth') {
    return (
      <div className="space-y-6">
        <PartnerWebhooksPanel />
      </div>
    );
  }
  if (tab === 'users') return <UsersManagementPanel />;

  return null;
}
