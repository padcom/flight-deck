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

// The same build as apps/ui (a strict CSP: runtime-only Vue and vue-i18n, templates and messages compiled at build time, CSS
// in a file), so the gallery shows the kit exactly as the app draws it. The packages' words are precompiled with the gallery's.
export default defineConfig({
  base: './',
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
  build: { cssCodeSplit: false, assetsInlineLimit: 0 },
  test: {
    name: 'gallery',
    environment: 'jsdom',
    include: ['src/**/*.test.ts'],
  },
})
