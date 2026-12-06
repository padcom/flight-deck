import { fileURLToPath } from 'node:url'
import vueI18n from '@intlify/unplugin-vue-i18n/vite'
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vitest/config'

// Only for the tests: the package has no build of its own (apps consume its sources). The same plugins as the apps, so the
// components and the kit's messages are compiled as they are there; jsdom, with the stand-ins of src/testing/setup.ts.
export default defineConfig({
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
  test: {
    name: 'design',
    environment: 'jsdom',
    include: ['src/**/*.test.ts'],
    setupFiles: ['./src/testing/setup.ts'],
    // The tests of the stylesheets read them as text (`?raw`): Vitest would otherwise give every CSS file as empty.
    css: true,
  },
})
