// Identifiant d'une pochette : empreinte de son contenu (deux FNV-1a de 32 bits, de bases différentes, et la taille),
// pour que les morceaux d'un même album désignent une seule image. Sans `crypto` : l'hôte isolé n'en a pas toujours.

/** Identifiant d'une image d'après ses octets : lettres, chiffres et `-` (permis par Mire). */
export function coverId(bytes) {
  let a = 0x811c9dc5;
  let b = 0x01000193 ^ 0x5bd1e995;
  for (let i = 0; i < bytes.length; i++) {
    a = Math.imul(a ^ bytes[i], 0x01000193);
    b = Math.imul(b ^ bytes[i], 0x01000193) ^ (b >>> 13);
  }
  const hex = (n) => (n >>> 0).toString(16).padStart(8, '0');
  return `c${bytes.length.toString(36)}-${hex(a)}${hex(b)}`;
}
