'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { path7za } = require('7zip-bin');
const { storedZip, zipOverhead } = require('./zip');

describe('storedZip', () => {
  it('écrit une archive que 7-Zip extrait telle quelle, à la taille annoncée', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mire-zip-'));
    try {
      const content = Buffer.from(Array.from({ length: 1000 }, (_, i) => i % 251));
      const zip = storedZip('programme.exe', content);
      assert.equal(zip.length, content.length + zipOverhead('programme.exe'));
      const archive = path.join(dir, 'a.zip');
      fs.writeFileSync(archive, zip);
      if (process.platform !== 'win32') fs.chmodSync(path7za, 0o755);
      execFileSync(path7za, ['x', '-y', `-o${dir}`, archive], { stdio: 'pipe' });
      assert.deepEqual(fs.readFileSync(path.join(dir, 'programme.exe')), content);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
