import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { computeMetricValues, loadDataSources, resolveTemplate } from './scripts/metrics_registry.mjs';

function injectLedgerMetricsHtml(): Plugin {
  return {
    name: 'inject-ledger-metrics-html',
    transformIndexHtml(html) {
      const { core, teams } = loadDataSources();
      const values = computeMetricValues(core, teams);
      return resolveTemplate(html, values, 'code/index.html');
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), injectLedgerMetricsHtml()],
  build: {
    outDir: 'dist',
    sourcemap: false,
    target: 'es2020',
  },
});
