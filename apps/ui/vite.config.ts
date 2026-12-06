import { fileURLToPath } from 'node:url'
import vueI18n from '@intlify/unplugin-vue-i18n/vite'
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vitest/config'

/**
 * A folder's files as a glob for the i18n plugin (forward slashes: on Windows the path has backslashes, which match nothing).
 *
 * @param folder the folder, relative to this file
 * @returns the glob
 */
function messagesIn(folder: string): string {
  return fileURLToPath(new URL(`${folder}/**`, import.meta.url)).replaceAll('\\', '/')
}

// The build satisfies a strict CSP (`script-src 'self'; style-src 'self'`): the runtime-only Vue and vue-i18n builds,
// templates and messages compiled at build time, CSS in a file. Components use <script setup>: the Options API is off.
export default defineConfig({
  // Relative asset URLs: Electron loads the built UI from a file.
  base: './',
  resolve: { alias: { '@': fileURLToPath(new URL('src', import.meta.url)) } },
  plugins: [
    vue(),
    vueI18n({
      include: [
        messagesIn('src/i18n/locales'),
        messagesIn('../../packages/design/src/i18n/locales'),
        messagesIn('../../packages/ui-map/src/i18n/locales'),
        messagesIn('../../packages/ui-instruments/src/i18n/locales'),
        messagesIn('../../packages/ui-commands/src/i18n/locales'),
        messagesIn('../../packages/ui-forms/src/i18n/locales'),
      ],
      runtimeOnly: true,
      compositionOnly: true,
      fullInstall: false,
      strictMessage: true,
    }),
  ],
  define: {
    __VUE_I18N_FULL_INSTALL__: 'false',
    __VUE_I18N_LEGACY_API__: 'false',
    __INTLIFY_PROD_DEVTOOLS__: 'false',
    __VUE_OPTIONS_API__: 'false',
  },
  build: { cssCodeSplit: false },
  test: {
    name: 'ui',
    environment: 'jsdom',
    include: ['src/**/*.test.ts'],
    setupFiles: ['./src/testing/setup.ts'],
  },
})
