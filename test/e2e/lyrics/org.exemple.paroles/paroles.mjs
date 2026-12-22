// Plugin d'essai (P6-18a) : un fournisseur de paroles, sans réseau. « Morceau un » a des paroles synchronisées (une ligne
// toutes les 2 s ; la 11e contient un balisage, la dernière ce que le plugin a reçu), « Morceau deux » un texte simple,
// les autres rien.
const synced = (track) =>
  Array.from({ length: 20 }, (_, i) => {
    const text = i === 10 ? 'Ligne <b>onze</b>' : i === 19 ? JSON.stringify(track) : `Ligne ${i + 1}`;
    return `[00:${String(i * 2).padStart(2, '0')}.00]${text}`;
  }).join('\n');

export default function paroles() {
  return {
    id: 'paroles',
    kinds: ['track'],
    group: 'music',
    concurrency: 1,
    key: () => '',
    collect: () => [],
    async scrape(track) {
      if (track.title === 'Morceau un') return { title: track.title, image: null, lyrics: synced(track) };
      if (track.title === 'Morceau deux') return { title: track.title, image: null, lyrics: 'Première ligne\n\nSeconde ligne' };
      return null;
    },
    byId: async () => undefined,
    candidates: async () => [],
  };
}
