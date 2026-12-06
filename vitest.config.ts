import { defineConfig } from 'vitest/config'

// One run for the whole repository: the renderer's tests with its own Vite config (Vue, jsdom), everything else in Node.
export default defineConfig({
  test: {
    projects: [
      'apps/ui/vite.config.ts',
      {
        test: {
          name: 'node',
          environment: 'node',
          include: ['{apps,packages,tools}/*/src/**/*.test.ts'],
          exclude: ['apps/ui/**', 'e2e/**', '**/node_modules/**'],
        },
      },
    ],
  },
})
