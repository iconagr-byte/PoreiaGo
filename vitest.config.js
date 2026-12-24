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
    ],
    exclude: ['src/lib/rental/rentPayment.test.js'],
  },
});
