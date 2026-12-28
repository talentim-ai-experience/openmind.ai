import { defineConfig } from 'vitest/config';
import { nxViteTsPaths } from '@nx/vite/plugins/nx-tsconfig-paths.plugin';
import react from '@vitejs/plugin-react';
export default defineConfig({
  plugins: [react(), nxViteTsPaths()],
  test: {
    globals: true,
    environment: 'node',
    include: [
      '{auth-service,bff-service,main-api,agent-service,shared,orchestrator-sdk}/src/**/*.spec.ts',
      'web/src/**/*.spec.tsx',
      'web/src/**/*.test.tsx',
      'scripts/**/*.spec.mjs',
    ],
    exclude: ['**/node_modules/**'],
    restoreMocks: true,
  },
});
