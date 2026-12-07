// What a command of the catalog is, and a field of its form.
import type { PlanItem } from './model'

/** The kinds of vehicles whose missions differ. */
export type VehicleFamily = 'copter' | 'plane' | 'rover' | 'sub' | 'tracker' | 'blimp'

/** What a field is. */
export type FieldKind = 'number' | 'choice'

/** One field of an item's form. */
export interface Field {
  /** Unique within the command. */
  id: string
  /** The message that names it. */
  labelKey: string
  /** A unit shown beside it (a plain symbol: s, m, m/s, %). */
  unit?: string
  /** A number typed, or one of a few choices. */
  kind: FieldKind
  /** The vehicle keeps a whole number of it (the fraction is cut off). */
  keep?: 'whole'
  /** The least it takes (a number below is a problem). */
  min?: number
  /** The most it takes (a number above is a problem). */
  max?: number
  /** It may be left out (a NaN on the wire). */
  optional?: boolean
  /** The vehicles that keep it (default: all). */
  only?: readonly VehicleFamily[]
  /** The choices of a `choice` field (their values are what is stored). */
  choices?: readonly { value: number, labelKey: string }[]
  /** What the item says now. */
  read(item: PlanItem): number | null
  /** The change to an item that sets the field. */
  write(item: PlanItem, value: number | null): Partial<PlanItem>
}

/** Whether a command has a place: it needs one, it takes one or does with "here", or it has none. */
export type PlaceUse = 'required' | 'optional' | 'none'

/** One command of the catalog. */
export interface CommandDef {
  /** MAV_CMD. */
  command: number
  /** A short id, unique: the message `plan.cmd.<id>` names it. */
  id: string
  /** Whether it is a navigation command (the vehicle flies to it: it draws on the route and counts in the distance). */
  nav: boolean
  /** Whether it has a place. */
  place: PlaceUse
  /** Whether it has an altitude (m, in `frame`). */
  altitude: boolean
  /** The vehicles that know it (default: all). */
  only?: readonly VehicleFamily[]
  /** Its form. */
  fields: readonly Field[]
  /** What a new item of it is (the rest is what the plan's defaults say). */
  fresh: Partial<PlanItem>
}
