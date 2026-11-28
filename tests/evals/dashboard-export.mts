import { mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';
import type { EmbeddedReport } from './dashboard-reports.mts';

const clientMarker = '<script id="board-client"></script>';
const directory = fileURLToPath(new URL('.', import.meta.url));

export function embedReports(template: string, reports: EmbeddedReport[]) {
  const marker = '<script type="application/json" id="board-data">[]</script>';
  if (!template.includes(marker)) throw new Error('Dashboard template is missing its data marker');
  const json = JSON.stringify(reports).replaceAll('<', '\\u003c');
  return template.replace(marker, () => marker.replace('[]', () => json));
}

function reportFiles(root: string, run: string) {
  const metadata = new Set(['results.json', 'run.json', 'catalog.json']);
  const files: EmbeddedReport[] = [];
  function collect(relative: string, isArtifact: boolean) {
    for (const entry of readdirSync(join(root, relative), { withFileTypes: true })) {
      const path = join(relative, entry.name);
      if (entry.isDirectory() && (isArtifact || entry.name === 'artifacts')) collect(path, true);
      if (entry.isFile() && (isArtifact ? entry.name.endsWith('.json') : metadata.has(entry.name))) {
        const source = join(root, path);
        files.push({ path: path.replaceAll('\\', '/'), modified: statSync(source).mtimeMs, content: readFileSync(source, 'utf8') });
      }
    }
  }
  collect(run, false);
  return files;
}

function embedBrowser(template: string): string {
  if (!template.includes(clientMarker)) throw new Error('Dashboard template is missing its browser script marker');
  const client = buildSync({
    entryPoints: [join(directory, 'dashboard-browser.mts')],
    bundle: true,
    format: 'iife',
    platform: 'browser',
    write: false,
  }).outputFiles[0];
  if (!client) throw new Error('Dashboard browser compilation emitted no script');
  return template.replace(clientMarker, () => '<script>' + client.text + '</script>');
}

export function exportDashboard(resultsDirectory = join(directory, 'results')) {
  mkdirSync(resultsDirectory, { recursive: true });
  const reports = readdirSync(resultsDirectory, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && /^(run|comparison)-/.test(entry.name))
    .flatMap((entry) => reportFiles(resultsDirectory, entry.name));
  const output = join(resultsDirectory, 'dashboard.html');
  const html = embedReports(embedBrowser(readFileSync(join(directory, 'dashboard.html'), 'utf8')), reports);
  const pending = output + '.' + process.pid + '.tmp';
  writeFileSync(pending, html, { mode: 0o600 });
  renameSync(pending, output);
  return output;
}

if (import.meta.main) console.log(exportDashboard());
