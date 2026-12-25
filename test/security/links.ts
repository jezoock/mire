// Liens symboliques des tests : créés pour de vrai dans un dossier temporaire ; `NO_LINKS` donne la raison de sauter les
// tests là où le système refuse d'en créer (Windows sans mode développeur).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function reason(): string | false {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mire-liens-essai-'));
  try {
    fs.writeFileSync(path.join(dir, 'cible'), '');
    fs.symlinkSync(path.join(dir, 'cible'), path.join(dir, 'lien'), 'file');
    fs.symlinkSync(dir, path.join(dir, 'dossier'), 'dir');
    return false;
  } catch (err) {
    return `liens symboliques refusés par le système (${(err as NodeJS.ErrnoException).code})`;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

export const NO_LINKS = reason();
