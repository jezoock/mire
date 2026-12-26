// Plugin d'essai du test de bout en bout (P7-07) : garde dans son stockage les fins de lecture qu'il reçoit. Mire ne lui
// en donne qu'après l'accord de l'utilisateur.
export default function suivi(ctx) {
  const lues = [];
  ctx.events.on('playback.ended', (fin) => {
    lues.push(fin);
    void ctx.storage.set('lues', lues);
  });
  ctx.log.info('à l’écoute');
  return { id: 'suivi', search: async () => ({ ok: true, results: [] }) };
}
