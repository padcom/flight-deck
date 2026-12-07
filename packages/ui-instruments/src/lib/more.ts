// What the HUD draws besides its model.

/** What the HUD draws besides its model, in its units; what is not known is undefined. */
export interface HudMore {
  /** What the vehicle makes for. */
  targets: { speed?: number | undefined, altitude?: number | undefined, heading?: number | undefined }
  /** How fast it turns (degrees a second). */
  turn?: number | undefined
  /** How far it is beside its course. */
  crosstrack?: number | undefined
  /** Whether it flies slower than it may. */
  slow?: boolean
  /** The time, as text. */
  time?: string | undefined
}
