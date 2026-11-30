// Point d'entrée de l'interface, assemblé par esbuild (scripts/build.mjs) en un seul script chargé par index.html.
// Les composants mire-* (@mire/ui) sont définis ici ; les composants ds-* le sont par le chargeur de dot-stash, chargé
// à part par index.html (docs/adr/0001-dot-stash.md). La coquille (<mire-app>, P4-07) est rendue d'abord : la racine
// de composition (root/) trouve alors le menu, l'en-tête et les lecteurs.
import { defineCustomElements } from '@mire/ui';
import { mountShell } from './shell/index.ts';

defineCustomElements();
void mountShell().then(() => import('./root/index.ts'));
