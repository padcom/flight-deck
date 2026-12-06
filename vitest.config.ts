import { defineConfig } from 'vitest/config'

// One run for the whole repository: the renderer's tests with their own Vite configs (Vue, jsdom), everything else in Node.
export default defineConfig({
  test: {
    projects: [
      'apps/ui/vite.config.ts',
      'apps/gallery/vite.config.ts',
      'packages/design/vite.config.ts',
      'packages/ui-map/vite.config.ts',
      'packages/ui-instruments/vite.config.ts',
      'packages/ui-commands/vite.config.ts',
      'packages/ui-forms/vite.config.ts',
      {
        test: {
          name: 'node',
          environment: 'node',
          include: ['{apps,packages,tools}/*/src/**/*.test.ts'],
          exclude: [
            'apps/ui/**',
            'apps/gallery/**',
            'packages/design/**',
            'packages/ui-commands/**',
            'packages/ui-forms/**',
            'packages/ui-map/**',
            'packages/ui-instruments/**',
            'e2e/**',
            '**/node_modules/**',
          ],
        },
      },
    ],
  },
})
