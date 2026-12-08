'use strict';
// Remplaçant (alias de construction) de `node-domexception` : `DOMException` fait partie de Node depuis la version 17.
module.exports = globalThis.DOMException;
