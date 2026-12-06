import { createMemoryHistory, createRouter } from 'vue-router'

/** Two places for the SectionNav sample to link to: they show nothing, only the link of the current one is marked. */
const EMPTY = { render: () => null }

/**
 * The gallery's router: in memory, so the page's address doesn't change when a sample link is followed.
 *
 * @returns the router
 */
export function createGalleryRouter(): ReturnType<typeof createRouter> {
  return createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/', name: 'first', component: EMPTY }, { path: '/second', name: 'second', component: EMPTY }],
  })
}
