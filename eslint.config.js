'use strict';
const js = require('@eslint/js');
const globals = require('globals');

module.exports = [
  // Constructions (dist/ de la racine et des paquets, plugins inclus copiés dans resources/), cache de Stencil,
  // dépendances.
  { ignores: ['**/dist/', '**/.stencil/', 'release/', 'resources/', 'node_modules/', 'vendor/', 'examples/themes/*/web/mire-theme-client.mjs'] },
  js.configs.recommended,
  {
    files: ['**/*.js'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'commonjs', globals: globals.node },
    rules: {
      'no-duplicate-case': 'error',
      'no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      eqeqeq: ['error', 'smart'],
    },
  },
  {
    // Interface : modules ES assemblés par esbuild en un seul script (scripts/build.mjs).
    files: ['src/renderer/**/*.js'],
    languageOptions: { sourceType: 'module', globals: globals.browser },
  },
  {
    // Les preloads tournent dans une page web mais ont accès à `require`.
    files: ['src/preload/**/*.js'],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
  {
    // Scripts de construction en modules ES (esbuild).
    files: ['scripts/**/*.mjs'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'module', globals: globals.node },
  },
  {
    // Site de présentation (site/, publié sur GitHub Pages) : script classique chargé par la page.
    files: ['site/**/*.js'],
    languageOptions: { sourceType: 'script', globals: globals.browser },
  },
  {
    // Prototypes (spikes/, hors de dist/) : processus principal d'Electron, page cachée, Worker et utilityProcess.
    files: ['spikes/**/*.js', 'spikes/**/*.mjs'],
    languageOptions: { ecmaVersion: 'latest', globals: { ...globals.node, ...globals.browser, ...globals.worker } },
  },
  {
    // Plugins inclus (copie de mire-addons), plugins à installer de la PR en cours (`addons/`, retirés avant la revue) et
    // copies des tests : leur code tourne dans l'hôte isolé (Worker, sans Node) ; leurs tests tournent sous Node.
    files: ['plugins/**/*.mjs', 'addons/**/*.mjs', 'test/fixtures/plugins/**/*.mjs'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'module', globals: globals.worker },
  },
  {
    files: ['plugins/*/test/**/*.mjs', 'addons/*/test/**/*.mjs'],
    languageOptions: { globals: globals.node },
  },
  {
    // Tests de bout en bout et mesures de performance : les fonctions passées à page.evaluate s'exécutent dans la page.
    files: ['test/e2e/**/*.js', 'test/perf/**/*.js'],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
  {
    // Thèmes d'essai avec code (P4-27) : modules exécutés dans le cadre du thème.
    files: ['test/fixtures/themes/**/*.js'],
    languageOptions: { sourceType: 'module', globals: globals.browser },
  },
  {
    // Thèmes d'exemple avec code (P4-28) : modules exécutés dans le cadre du thème ; leurs tests tournent sous Node.
    files: ['examples/themes/*/web/**/*.mjs'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'module', globals: globals.browser },
  },
  {
    files: ['examples/themes/*/test/**/*.mjs', 'examples/themes/*/scripts/**/*.mjs'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'module', globals: globals.node },
  },
];
