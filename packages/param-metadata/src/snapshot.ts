// Parameter snapshots: a vehicle's parameters saved as JSON, and what loading one would change, from Drone Configurator's
// lib/params/snapshot.ts (MIT). The format is Flight Deck's own (`flight-deck/params`). Nothing here writes, and nothing is in
// words: why a text is not a snapshot, and that it is of another vehicle, are codes with their details.
import { type Diff, type DiffOptions, diffValues } from './paramDiff'
import type { ParamFileFormat, VehicleInfo } from './paramFile'
import type { ListParam } from './paramList'

/** The `format` of a snapshot file. */
export const SNAPSHOT_FORMAT = 'flight-deck/params'

/** The `version` of a snapshot file that this package reads. */
export const SNAPSHOT_VERSION = 1

/** One parameter of a snapshot. */
export type SnapshotParam = Pick<ListParam, 'id' | 'kind' | 'type' | 'value'>

/** A snapshot file. */
export interface Snapshot {
  /** Always `SNAPSHOT_FORMAT`. */
  format: typeof SNAPSHOT_FORMAT
  /** Always `SNAPSHOT_VERSION`. */
  version: typeof SNAPSHOT_VERSION
  /** When it was saved (ISO 8601). */
  savedAt: string
  /** The vehicle the parameters are from, if known. */
  vehicle?: VehicleInfo
  /** The parameters. */
  params: SnapshotParam[]
}

/** Why a text is not a snapshot (or, for a comparison, not a parameter file either). */
export type SnapshotProblem
  = | { code: 'notJson' | 'notSnapshot' | 'malformed' | 'noParamLines' }
    | { code: 'snapshotVersion', version: string, supported: number }

/** A snapshot from a vehicle of another type or autopilot than the one connected. */
export interface OtherVehicle {
  /** The type of the vehicle the snapshot is from. */
  was: string
  /** Its autopilot. */
  wasAutopilot: string
  /** The type of the connected vehicle. */
  now: string
  /** Its autopilot. */
  nowAutopilot: string
}

/**
 * The parameters as a snapshot.
 *
 * @param params what the vehicle reported
 * @param vehicle the vehicle they're from
 * @param now when (for tests)
 * @returns the snapshot as JSON text
 */
export function saveSnapshot(params: readonly ListParam[], vehicle: VehicleInfo | undefined, now = new Date()): string {
  const snapshot: Snapshot = {
    format: SNAPSHOT_FORMAT,
    version: SNAPSHOT_VERSION,
    savedAt: now.toISOString(),
    ...(vehicle ? { vehicle } : {}),
    params: params.map(({ id, kind, type, value }) => ({ id, kind, type, value })),
  }

  return `${JSON.stringify(snapshot, null, 2)}\n`
}

/** The firmware's defaults, as the vehicle gives them. */
export interface DefaultsSource {
  /** Always `defaults`. */
  kind: 'defaults'
}

/** Where the values under review come from: a snapshot (and when it was saved), a parameter file (its format), the defaults. */
export type ReviewSource = { kind: 'snapshot', savedAt: string } | { kind: 'file', format: ParamFileFormat } | DefaultsSource

/** What a file has that is not a change: a name more than once, a line that is not a parameter (the first few, then a count). */
export type FileNote
  = | { code: 'duplicate', id: string, lines: number[] }
    | { code: 'malformed', line: number, text: string }
    | { code: 'moreMalformed', count: number }

/** What loading a snapshot or a parameter file would do. */
export interface Review extends Diff {
  /** Where the values come from. */
  source: ReviewSource
  /** A different vehicle type or autopilot than the one connected, if so. */
  vehicleWarning: OtherVehicle | null
  /** What the file has that is not a change. */
  notes: FileNote[]
}

/**
 * Whether a value is the kind of a parameter.
 *
 * @param kind anything
 * @returns true for `int` and `real`
 */
const isKind = (kind: unknown) => kind === 'int' || kind === 'real'

/**
 * Whether something names a parameter and says what kind it is.
 *
 * @param param anything from a snapshot file
 * @returns true if it has a text id and a kind
 */
const identifies = (param: Partial<SnapshotParam> | null) => typeof param?.id === 'string' && isKind(param.kind)

/**
 * Whether something is a parameter of a snapshot: an id, a kind, a type and a value.
 *
 * @param param anything from a snapshot file
 * @returns true if it is well formed
 */
function isSnapshotParam(param: Partial<SnapshotParam> | null): boolean {
  return identifies(param) && typeof param?.type === 'string' && typeof param.value === 'number'
}

/**
 * Why the snapshot's version is not the one this package reads.
 *
 * @param version the file's version
 * @returns the problem, or null
 */
function versionProblem(version: unknown): SnapshotProblem | null {
  return version === SNAPSHOT_VERSION
    ? null
    : { code: 'snapshotVersion', version: String(version).slice(0, 20), supported: SNAPSHOT_VERSION }
}

/**
 * Why a snapshot's parameters are not well formed, if they are not.
 *
 * @param params what the file held as parameters
 * @returns the problem, or null
 */
function paramsProblem(params: unknown): SnapshotProblem | null {
  return Array.isArray(params) && params.every(isSnapshotParam) ? null : { code: 'malformed' }
}

/**
 * Why a parsed file is not a snapshot.
 *
 * @param snapshot what the file held
 * @returns the problem, or null
 */
function problemWith(snapshot: Partial<Snapshot> | null): SnapshotProblem | null {
  if (snapshot?.format !== SNAPSHOT_FORMAT) {
    return { code: 'notSnapshot' }
  }

  return versionProblem(snapshot.version) ?? paramsProblem(snapshot.params)
}

/**
 * Whether what `parseSnapshot` gave is a snapshot.
 *
 * @param parsed what it gave
 * @returns true for a snapshot, false for a problem
 */
export function isSnapshot(parsed: Snapshot | SnapshotProblem): parsed is Snapshot {
  return 'params' in parsed
}

/**
 * Reads a snapshot.
 *
 * @param text the file's text
 * @returns the snapshot, or why it isn't one
 */
export function parseSnapshot(text: string): Snapshot | SnapshotProblem {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return { code: 'notJson' }
  }
  const snapshot = data as Partial<Snapshot> | null

  return problemWith(snapshot) ?? snapshot as Snapshot
}

/**
 * Whether two vehicles are of different types or autopilots.
 *
 * @param was the vehicle the snapshot is from
 * @param now the connected vehicle
 * @returns true if they differ
 */
const differs = (was: VehicleInfo, now: VehicleInfo) => was.type !== now.type || was.autopilot !== now.autopilot

/**
 * The warning for a snapshot from a different vehicle.
 *
 * @param was the vehicle the snapshot is from, if known
 * @param now the connected vehicle, if any
 * @returns the warning, or null
 */
export function warningFor(was: VehicleInfo | undefined, now: VehicleInfo | undefined): OtherVehicle | null {
  if (!was || !now || !differs(was, now)) {
    return null
  }

  return { was: was.type, wasAutopilot: was.autopilot, now: now.type, nowAutopilot: now.autopilot }
}

/**
 * What loading `snapshot` would change on a vehicle with `params`.
 *
 * @param snapshot the snapshot
 * @param params the vehicle's parameters now
 * @param vehicle the connected vehicle
 * @param options the metadata, if loaded (read-only parameters are not written, and its ranges give warnings)
 * @returns the review
 */
export function reviewSnapshot(
  snapshot: Snapshot,
  params: readonly ListParam[],
  vehicle: VehicleInfo | undefined,
  options: DiffOptions = {},
): Review {
  return {
    source: { kind: 'snapshot', savedAt: snapshot.savedAt },
    ...diffValues(snapshot.params, params, options),
    vehicleWarning: warningFor(snapshot.vehicle, vehicle),
    notes: [],
  }
}
