// Source d'essai du test de bout en bout (P7-08) : trois épisodes d'un serveur saisi dans son réglage, que Mire peut
// télécharger, un en `http:` chez un hôte qu'il n'a pas déclaré, et un en `https:`, pour lequel l'utilisateur peut
// accepter l'hôte (P7-08b).
export default function copie(ctx) {
  const episode = (key, name, path) => ({
    key,
    name,
    open: { kind: 'file', path },
    tags: ['audio'],
    infos: { series: 'Émission', mediaType: 'audio' },
    images: {},
    download: true,
  });
  return {
    id: 'copie',
    tags: [],
    handles: () => false,
    instance: () => 'copie',
    async scan() {
      const base = ctx.settings.get('serveur');
      return [
        episode('un', 'Épisode : 1', `${base}/ep/1`),
        episode('page', 'Page de connexion', `${base}/ep/page.mp3`),
        episode('ailleurs', 'Redirigé ailleurs', `${base}/ep/ailleurs.mp3`),
        episode('hors', 'Hôte non déclaré', 'http://ailleurs.exemple.org/ep.mp3'),
        episode('accord', 'À accepter', 'https://mesure.exemple.org/ep'),
      ];
    },
  };
}
