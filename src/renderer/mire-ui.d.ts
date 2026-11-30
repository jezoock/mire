// Point d'entrée des composants mire-* (`@mire/ui`) : construit par Stencil (packages/ui/dist/, `npm run build`). Sans
// construction (vérification des types de la CI), il n'existe pas encore : cette déclaration en donne ce que
// `main.ts` emploie. Une fois construit, c'est lui que TypeScript lit.
declare module '@mire/ui' {
  export function defineCustomElements(): void;
}
