import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'node',
    include: [
      'src/lib/payments/**/*.test.js',
      'src/lib/ticketing/**/*.test.js',
      'src/lib/trips/tripBookingExtras.test.js',
      'src/lib/trips/tripSchedule.test.js',
      'src/lib/seats/generateSeatMap.test.js',
      'src/lib/branding/officeBrand.test.js',
      'src/lib/rental/rentAppBranding.vitest.js',
      'src/lib/rental/rentThemes.test.js',
      'src/lib/rental/rentFleetCardStyle.test.js',
      'src/styles/rentMobileLayout.test.js',
      'src/styles/rentLogoSizeCaps.test.js',
      'src/lib/homepage/rentPageThemes.test.js',
      'src/lib/homepage/pageDesignBridge.test.js',
      'src/lib/homepage/pageStudioSave.test.js',
      'src/services/officeModulesApi.test.js',
      'src/services/officeTripsApi.test.js',
      'src/lib/rental/rentPayment.test.js',
      'src/lib/fiscal/**/*.test.js',
      'src/lib/admin/adminTabAliases.test.js',
      'src/lib/admin/driverChatInboxLoad.test.js',
      'src/lib/admin/adminTelemetryWs.test.js',
      'src/lib/admin/excursionsTableLayout.test.js',
      'src/lib/admin/dashboardKpis.test.js',
      'src/lib/admin/dashboardAgenda.test.js',
      'src/lib/admin/fleetVehiclePhoto.test.js',
      'src/components/admin/AdminAccountMenu.test.js',
      'src/components/admin/homepage/pageStudioDrawerLayout.test.js',
    ],
  },
});
