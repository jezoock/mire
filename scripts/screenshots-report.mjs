// Résumé de la comparaison des captures du test de fumée (P4-24b), lu dans test/e2e/__screenshots__/comparaison.*.json.
// Dans la CI, le résumé devient une annotation du job (lisible sans télécharger l'artefact des captures).
import fs from 'node:fs';
import path from 'node:path';

const dir = path.join(import.meta.dirname, '..', 'test', 'e2e', '__screenshots__');
const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /^comparaison\..+\.json$/.test(f)) : [];
const lines = [];
const pct = (v) => (v === undefined ? '?' : `${(v * 100).toFixed(3)} %`);
let failed = 0;
// Hors Linux, les captures ne sont pas comparées (test/e2e/screenshots.js, P7-13) : l'écart n'est qu'une information.
let skipped = 0;
for (const file of files.sort()) {
  const { suite, delta, ratio, results } = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
  lines.push(`${suite} (écart de couleur > ${delta}, seuil ${(ratio * 100).toFixed(2)} %)`);
  for (const r of [...results].sort((a, b) => (b.ratio ?? -1) - (a.ratio ?? -1))) {
    if (r.failed) failed++;
    if (r.compared === false) {
      skipped++;
      const gap = r.ratio === undefined ? 'pas de référence' : `écart à la référence Linux : ${pct(r.ratio)}`;
      lines.push(`    ${r.name} : ${r.width}×${r.height}, non comparée (${gap}${r.sizeMismatch ? ', tailles différentes' : ''})`);
      continue;
    }
    const text = r.written
      ? 'référence écrite'
      : `${(r.ratio * 100).toFixed(3)} % (> 64 : ${pct(r.over?.[64])}, > 128 : ${pct(r.over?.[128])}, écart max ${r.maxDelta}${r.area ? `, zone ${r.area.left},${r.area.top}–${r.area.right},${r.area.bottom}` : ''})${r.sizeMismatch ? ', tailles différentes' : ''}`;
    const own = r.limit !== undefined && r.limit !== ratio ? ` [seuil propre ${(r.limit * 100).toFixed(2)} %]` : '';
    lines.push(`  ${r.failed ? '✗' : ' '} ${r.name} : ${text}${own}`);
  }
}
if (!lines.length) lines.push('Aucune comparaison de captures trouvée.');
console.log(lines.join('\n'));
if (process.env.GITHUB_ACTIONS) {
  const level = failed ? 'warning' : 'notice';
  const body = lines.join('\n').replaceAll('%', '%25').replaceAll('\r', '').replaceAll('\n', '%0A');
  const title = skipped ? `Captures (${skipped} prises, non comparées)` : `Captures (${failed} au-delà du seuil)`;
  console.log(`::${level} title=${title}::${body}`);
}
