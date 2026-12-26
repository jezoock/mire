'use strict';
/**
 * Archive `.zip` d'un seul fichier, sans compression : la « dernière version » d'un émulateur que le test de fumée
 * sert à Mire sous Windows, où les émulateurs sont publiés en archive.
 */
const { crc32 } = require('./screenshots');

/** Octets de plus que le contenu : deux en-têtes (30 et 46 octets), le nom dans chacun, et la fin d'archive (22). */
const zipOverhead = (name) => 98 + 2 * Buffer.byteLength(name);

function storedZip(name, content) {
  const file = Buffer.from(name);
  // Version 2.0, sans drapeau ni compression, date du 1er janvier 1980.
  const common = Buffer.alloc(26);
  common.writeUInt16LE(20, 0);
  common.writeUInt16LE(0x21, 8);
  common.writeUInt32LE(crc32(content), 10);
  common.writeUInt32LE(content.length, 14);
  common.writeUInt32LE(content.length, 18);
  common.writeUInt16LE(file.length, 22);
  const sig = (n) => Buffer.from([0x50, 0x4b, n, n + 1]);
  const local = Buffer.concat([sig(3), common, file, content]);
  const version = Buffer.from([20, 0]);
  const central = Buffer.concat([sig(1), version, common, Buffer.alloc(14), file]);
  const end = Buffer.alloc(18);
  end.writeUInt16LE(1, 4);
  end.writeUInt16LE(1, 6);
  end.writeUInt32LE(central.length, 8);
  end.writeUInt32LE(local.length, 12);
  return Buffer.concat([local, central, sig(5), end]);
}

module.exports = { storedZip, zipOverhead };
