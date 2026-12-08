'use strict';
// Remplaçant (alias de construction) de `bufferutil` et `utf-8-validate`, modules natifs facultatifs de `ws`, et de
// `supports-color`, module facultatif de `debug` : le chargement échoue comme si le module était absent, et leur
// utilisateur passe à sa version JavaScript, ou sans couleurs (il le prévoit).
throw Object.assign(new Error('module natif non installé (remplaçant de mire.torrents)'), { code: 'MODULE_NOT_FOUND' });
