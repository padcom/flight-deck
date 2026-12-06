import { fileURLToPath } from 'node:url'
import vueI18n from '@intlify/unplugin-vue-i18n/vite'
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vitest/config'

// The build satisfies a strict CSP (`script-src 'self'; style-src 'self'`): the runtime-only Vue and vue-i18n builds,
// templates and messages compiled at build time, CSS in a file. Components use <script setup>: the Options API is off.
export default defineConfig({
  // Relative asset URLs: Electron loads the built UI from a file.
  base: './',
  resolve: { alias: { '@': fileURLToPath(new URL('src', import.meta.url)) } },
  plugins: [
    vue(),
    vueI18n({
      include: [fileURLToPath(new URL('src/i18n/locales/**', import.meta.url)).replaceAll('\\', '/')],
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
  },
})
