'use strict';
const { spawnSync } = require('node:child_process');
const P = 'un plugin d’une autre';
for (const [name, env] of [['tel quel', {}], ['site fermé avant', { DIAG_BEFORE: 'close' }], ['unhandle avant', { DIAG_BEFORE: 'unhandle' }], ['focus à Mire avant', { DIAG_BEFORE: 'focus' }]]) {
  const r = spawnSync(process.execPath, ['--test', '--test-reporter=spec', `--test-name-pattern=${P}`, 'test/e2e/site-permissions.e2e.js'], { encoding: 'utf8', timeout: 80000, env: { ...process.env, ...env } });
  console.log(`\n#### [vrai test] ${name} (statut ${r.status})\n${`${r.stdout}${r.stderr}`.split('\n').filter((l) => /DIAG/.test(l)).slice(0, 30).join('\n')}`);
}
