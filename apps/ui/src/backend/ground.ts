// The ground under a mission as the UI has it.
import { type PlanItem, type Position, type ProfilePoint, profileOf, routeOf, samplesOf } from '@flight-deck/mission'
import type { FoundPlace, ServiceLayer } from '@flight-deck/contract'
import { type ShallowRef, shallowRef } from 'vue'
import type { ToolClient } from './toolStores'

/** How many places along the route are looked at. */
const SAMPLES = 300

/** The ground. */
export interface GroundStore {
  /** The mission seen from the side, or null while it is not shown. */
  profile: ShallowRef<readonly ProfilePoint[] | null>
  /** Where a distance is measured from, or null. */
  from: ShallowRef<Position | null>
  /** The places the maps were taken to last: they show all of them. */
  shown: ShallowRef<Position[]>
  /** Takes the maps to places. */
  show(places: readonly Position[]): void
  /** The maps of the server that was asked last. */
  services: ShallowRef<readonly ServiceLayer[]>
  /** Looks up where a place is by its name. */
  find(name: string): Promise<FoundPlace[]>
  /** Asks a WMS or WMTS server for its maps. */
  ask(url: string): Promise<readonly ServiceLayer[]>
  /** How high the ground is at places. */
  heights(places: readonly Position[]): Promise<(number | null)[]>
  /** Looks at a mission; `home` is where its altitudes are counted from. Whether it has a route. */
  look(items: readonly PlanItem[], home: Position): Promise<boolean>
}

/**
 * What the maps have besides the ground.
 *
 * @param client the client
 * @returns it
 */
function mapPart(client: ToolClient): Pick<GroundStore, 'shown' | 'show' | 'services' | 'find' | 'ask'> {
  const shown = shallowRef<Position[]>([])
  const services = shallowRef<readonly ServiceLayer[]>([])

  return {
    shown, services,
    show: places => {
      shown.value = places.map(({ lat, lon }) => ({ lat, lon }))
    },
    find: name => client.request('map.find', { name }),
    ask: async url => {
      services.value = await client.request('map.layers', { url })

      return services.value
    },
  }
}

/**
 * The ground over a backend client.
 *
 * @param client the client
 * @returns the store
 */
export function createGroundStore(client: ToolClient): GroundStore {
  const profile = shallowRef<readonly ProfilePoint[] | null>(null)
  const heights = (places: readonly Position[]): Promise<(number | null)[]> => client.request('terrain.heights', {
    places: places.map(({ lat, lon }) => ({ lat, lon })),
  })

  return {
    ...mapPart(client), profile, from: shallowRef(null), heights,
    look: async (items, home) => {
      const route = routeOf(items)
      const samples = samplesOf(route, SAMPLES)
      if (samples.length === 0) {
        profile.value = null

        return false
      }
      const [base = null, ...grounds] = await heights([home, ...samples])
      profile.value = profileOf(route, samples, grounds, base)

      return true
    },
  }
}
