// The lint rules of padcom/vue-template for every file, with Node's globals where the code runs in Node, and the
// boundaries the architecture depends on (docs/MONOREPO.md, docs/ELECTRON-UI.md).
import javascript from '@padcom/eslint-config-javascript'
import vue from '@padcom/eslint-config-vue'

const NODE_FILES = ['apps/backend/**', 'apps/desktop/**', 'tools/**', 'e2e/**', '*.config.*', '**/vite.config.ts', '**/*.cjs']

export default [
  { ignores: ['packages/mavlink/src/dialects/**', 'tools/mp-extract/fixtures/**', '**/tsconfig.*.json', '**/dist/**', '**/out/**', '**/release/**', '**/node_modules/**', '**/*.d.ts'] },
  ...vue['flat/browser'],
  ...javascript.globals['globals/node'].map(config => ({ ...config, files: NODE_FILES })),
  {
    name: 'flight-deck:commonjs',
    files: ['**/*.cjs'],
    languageOptions: { sourceType: 'commonjs', globals: { require: 'readonly', module: 'writable' } },
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
  {
    // The renderer never reaches Node or Electron, and never talks MAVLink: everything goes through the contract.
    name: 'flight-deck:renderer-boundary',
    files: ['apps/ui/**', 'apps/gallery/**', 'packages/design/**', 'packages/ui-*/**'],
    ignores: ['**/vite.config.ts'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [
          { group: ['node:*', 'electron'], message: 'The renderer has no Node or Electron (docs/ELECTRON-UI.md).' },
          {
            group: ['@flight-deck/mavlink', '@flight-deck/vehicle', '@flight-deck/transports'],
            message: 'The UI never talks MAVLink: ask the backend through the contract.',
          },
        ],
      }],
    },
  },
]
