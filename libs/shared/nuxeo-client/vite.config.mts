/// <reference types='vitest' />
import { defineConfig } from 'vite';
import angular from '@analogjs/vite-plugin-angular';
import { nxViteTsPaths } from '@nx/vite/plugins/nx-tsconfig-paths.plugin';
import { nxCopyAssetsPlugin } from '@nx/vite/plugins/nx-copy-assets.plugin';

/**
 * Pin the time zone the suite runs in, to one that changes its clocks: the column filters' day
 * bounds are calendar days, and a day is 23 or 25 hours long on the two nights a year they change.
 * In UTC, or in a zone with no daylight saving, adding 24 hours and stepping the calendar agree, so
 * no assertion could tell them apart (the same reasoning as `browse` and `satori-components`,
 * which pin Asia/Calcutta; see `AGENTS/08-bug-patterns.md` pattern 29).
 *
 * It overrides an inherited `TZ`, so the verdict is the same on every machine. `SATORI_TEST_TZ`
 * asks for another zone, and `nx.json` lists it as an input of the `test` targets.
 */
process.env['TZ'] = process.env['SATORI_TEST_TZ'] ?? 'America/New_York';

export default defineConfig(() => ({
  root: import.meta.dirname,
  cacheDir: '../../../node_modules/.vite/libs/shared/nuxeo-client',
  plugins: [angular(), nxViteTsPaths(), nxCopyAssetsPlugin(['*.md'])],
  test: {
    name: 'nuxeo-client',
    watch: false,
    // Under full-suite load a spec can run several seconds. The 5s Vitest default turned
    // that load into failures, so the limit is set for the whole project.
    testTimeout: 30_000,
    passWithNoTests: true,
    globals: true,
    environment: 'jsdom',
    include: ['{src,tests}/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}'],
    setupFiles: ['src/test-setup.ts'],
    reporters: ['default'],
    // Pin the worker pool explicitly: the Vitest default pool hangs under
    // Node 20 in Nx/CI for this project after the first spec file completes.
    pool: 'threads',
    // zone.js keeps the Node.js event loop alive after Angular TestBed teardown;
    // forceExit ensures Vitest can always exit cleanly in CI.
    forceExit: true,
    coverage: {
      reportsDirectory: '../../../coverage/libs/shared/nuxeo-client',
      provider: 'v8' as const,
      reporter: ['text', 'html', 'clover', 'json', 'lcov'],
    },
  },
}));
