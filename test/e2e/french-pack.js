'use strict';
// Le français n'est plus au cœur (P5-08c) : le pack `mire.lang.fr` du dépôt est posé dans un dossier de données comme Mire
// l'installe (`origin.json`), sans réseau ; les attentes des tests de fumée restent en français.
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..', '..', 'plugins', 'mire.lang.fr');

function installFrenchPack(data) {
  const { version } = JSON.parse(fs.readFileSync(path.join(SRC, 'mire-plugin.json'), 'utf8'));
  fs.cpSync(SRC, path.join(data, 'plugins', 'mire.lang.fr', version), { recursive: true });
  fs.writeFileSync(path.join(data, 'plugins', 'mire.lang.fr', 'origin.json'), JSON.stringify({ repository: 'official', version }));
}

module.exports = { installFrenchPack };
