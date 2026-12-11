/**
 * Deterministically renders variable-bound static surfaces (`public/llms.txt`) from
 * `templates/*.tmpl` + live `public/data/ledger_core.json`. Zero hardcoded numbers.
 */
import fs from 'node:fs';
import path from 'node:path';
import { CODE_DIR, computeMetricValues, loadDataSources, resolveTemplate } from './metrics_registry.mjs';

export function renderLlmsTxt(values) {
  const tmplPath = path.join(CODE_DIR, 'templates', 'llms.txt.tmpl');
  const tmpl = fs.readFileSync(tmplPath, 'utf8');
  return resolveTemplate(tmpl, values, 'code/templates/llms.txt.tmpl');
}

export function syncGeneratedSurfaces() {
  const { core, teams } = loadDataSources();
  const values = computeMetricValues(core, teams);
  const llmsContent = renderLlmsTxt(values);
  const llmsOut = path.join(CODE_DIR, 'public', 'llms.txt');
  const prev = fs.existsSync(llmsOut) ? fs.readFileSync(llmsOut, 'utf8') : null;
  if (prev !== llmsContent) {
    fs.writeFileSync(llmsOut, llmsContent, 'utf8');
    console.log(`Synced public/llms.txt from ledger_core.json (${Object.keys(values).length} metric bindings)`);
  } else {
    console.log(`public/llms.txt already in sync (${Object.keys(values).length} metric bindings)`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(CODE_DIR, 'scripts', 'sync_generated_surfaces.mjs')) {
  syncGeneratedSurfaces();
}
