// Pochettes des tags automatiques qui lisent les fichiers (P6-01) : rangées par le cœur, vérifiées, retrouvées.
import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createTaggerImages, imageExtension, TAGGER_IMAGE_LIMITS } from '../../src/main/plugins/tagger-images.ts';

const root = mkdtempSync(path.join(os.tmpdir(), 'mire-tagger-images-'));
after(() => rmSync(root, { recursive: true, force: true }));

const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]);
const WEBP = Uint8Array.from([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);
const GIF = Uint8Array.from([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]);

describe('pochettes des tags automatiques', () => {
  it('reconnaît les images à leurs premiers octets', () => {
    assert.equal(imageExtension(JPEG), '.jpg');
    assert.equal(imageExtension(PNG), '.png');
    assert.equal(imageExtension(WEBP), '.webp');
    assert.equal(imageExtension(GIF), '.gif');
    assert.equal(imageExtension(Uint8Array.from([0x3c, 0x73, 0x76, 0x67])), null, 'SVG : non');
    assert.equal(imageExtension(new Uint8Array(0)), null);
  });

  it('range une image une fois, la retrouve par son identifiant, ne mêle pas deux plugins', async () => {
    const dir = path.join(root, 'a', 'meta', 'img', 'tags');
    const images = createTaggerImages({ dir });
    const file = await images.save('mire.tags.audio', { id: 'c1-abc', data: JPEG });
    assert.ok(file && file.startsWith(dir) && file.endsWith('.jpg'));
    assert.deepEqual(new Uint8Array(readFileSync(file)), JPEG);
    assert.equal(await images.save('mire.tags.audio', { id: 'c1-abc' }), file);
    assert.equal(await images.save('mire.tags.audio', { id: 'c1-abc', data: PNG }), file, 'déjà rangée : gardée');
    assert.equal(await images.save('org.autre', { id: 'c1-abc' }), null, 'un autre plugin ne la désigne pas');
    // Après un redémarrage : retrouvée sur le disque.
    assert.equal(await createTaggerImages({ dir }).save('mire.tags.audio', { id: 'c1-abc' }), file);
    assert.deepEqual(
      readdirSync(dir).filter((f) => f.endsWith('.tmp')),
      [],
    );
  });

  it('refuse ce qui n’est pas une image, trop gros, un identifiant invalide ; sans octets et inconnue : rien', async () => {
    const dir = path.join(root, 'b');
    const images = createTaggerImages({ dir });
    assert.equal(await images.save('p', { id: 'x', data: Uint8Array.from([1, 2, 3]) }), null);
    const big = new Uint8Array(TAGGER_IMAGE_LIMITS.bytes + 1);
    big.set(JPEG);
    assert.equal(await images.save('p', { id: 'x', data: big }), null);
    for (const id of ['', '../x', 'a/b', 'é', 'x'.repeat(65)]) assert.equal(await images.save('p', { id, data: JPEG }), null, id);
    assert.equal(await images.save('p', { id: 'inconnue' }), null);
    assert.equal(await images.save('p', { id: 'x', data: 'pas des octets' as never }), null);
    assert.equal(existsSync(dir), false, 'rien écrit');
  });
});
