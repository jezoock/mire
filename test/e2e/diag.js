'use strict';
const { spawnSync } = require('node:child_process');
const cases = [
  ['provenance (site ouvert, rien d’autre)', 'un plugin d’une autre'],
  ['souris', 'la souris va au site'],
  ['plein écran + clavier', 'plein écran, clavier capturé'],
  ['plein écran sans clavier', 'plein écran sans capture'],
  ['F9', 'F9 rend'],
  ['cadres, caméra, appareils', 'le micro est refusé d’office'],
  ['boîte du micro', 'le micro est demandé'],
  ['micro accordé puis retiré', 'accordé par le bouton'],
  ['plugin désactivé', 'plugin désactivé'],
  ['tout', '.'],
  ['tout, sans faux micro', '.', { DIAG_NOFAKE: '1' }],
];
for (const [name, pattern, env] of cases) {
  const r = spawnSync(process.execPath, ['--test', '--test-reporter=spec', `--test-name-pattern=${pattern}`, 'test/e2e/site-permissions.e2e.js'], {
    encoding: 'utf8', timeout: 90000, env: { ...process.env, ...env },
  });
  const out = `${r.stdout}${r.stderr}`.split('\n').filter((l) => /DIAG|parent=|✔|✖|Error:/.test(l)).slice(0, 30).join('\n');
  console.log(`\n##### ${name} (statut ${r.status}, ${r.signal})\n${out}`);
}
