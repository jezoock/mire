'use strict';
// Remplaçant (alias de construction) de `utp-native`, module natif facultatif de WebTorrent : un module sans rien,
// que WebTorrent lit comme « uTP indisponible » (`Object.keys(utp).length === 0`) ; il passe par TCP, sans
// avertissement dans le journal.
module.exports = {};
