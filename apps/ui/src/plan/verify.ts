// Heights over the ground for what is put on the map or moved there, while that is on (Mission Planner's Verify Height): an item
// added gets the default altitude over the ground under it, and an item moved goes up and down with the ground.
import { FRAME_TERRAIN, type PlanItem, type Position, overGround } from '@flight-deck/mission'
import type { PlanState } from './state'

/** What sees to the heights. */
export interface Verified {
  /** An item was added, and is selected. */
  added(): Promise<void>
  /** An item is about to be moved; what is called once it has been. */
  moving(id: number): () => Promise<void>
}

/** What it needs. */
export interface VerifiedEnv {
  /** The mission. */
  state: PlanState
  /** How high the ground is at places. */
  heights(places: readonly Position[]): Promise<(number | null)[]>
  /** Where home is. */
  home(): Position | null | undefined
}

/** Sees to the heights. */
class Verifier implements Verified {
  constructor(private readonly env: VerifiedEnv) {}

  async added(): Promise<void> {
    await this.correct(this.find(this.env.state.selected.value), this.env.home(), overGround)
  }

  moving(id: number): () => Promise<void> {
    const before = this.find(id)
    const from = before && { lat: Number(before.lat), lon: Number(before.lon) }

    return () => this.correct(this.find(id), from, (item, ground, base) => (
      item.frame === FRAME_TERRAIN ? item.alt : Math.round(Number(item.alt) + ground - base)
    ))
  }

  /**
   * An item, while heights are seen to.
   *
   * @param id its id
   * @returns the item, or undefined
   */
  private find(id: number | null): PlanItem | undefined {
    const { state } = this.env

    return state.verify.value ? state.plan.value.items.find(item => item.id === id) : undefined
  }

  /**
   * Puts an item at another height.
   *
   * @param item the item
   * @param from the place its height is counted from
   * @param altitude its new altitude, by the ground under it and at that place
   */
  private async correct(
    item: PlanItem | undefined, from: Position | null | undefined,
    altitude: (item: PlanItem, ground: number, base: number) => number | null,
  ): Promise<void> {
    if (!item || !from) {
      return
    }
    const places = [{ lat: Number(item.lat), lon: Number(item.lon) }, from]
    const known = (await this.env.heights(places)).filter(height => height !== null)
    const [ground, base] = known
    if (known.length === 2) {
      this.env.state.update(item.id, { alt: altitude(item, ground!, base!) })
    }
  }
}

/**
 * What sees to the heights.
 *
 * @param env what it needs
 * @returns what does
 */
export function createVerified(env: VerifiedEnv): Verified {
  return new Verifier(env)
}
