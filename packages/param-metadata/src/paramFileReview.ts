// A parameter file (`.param`, `.parm`, `.params`) or a snapshot under review, from Drone Configurator's
// lib/params/paramFileReview.ts (MIT): the changes it would make, with what a file has that is not a change in notes (a name more
// than once, a line that is not a parameter). Nothing here writes.
import { type ChangeProblem, type DiffOptions, type WantedValue, diffValues } from './paramDiff'
import { type ParamFile, type ParamFileEntry, type VehicleInfo, looksLikeJson, parseParamFile } from './paramFile'
import type { ListParam } from './paramList'
import { type FileNote, type Review, type SnapshotProblem, isSnapshot, parseSnapshot, reviewSnapshot } from './snapshot'

/** How many lines that are not parameters are listed one by one; the rest are counted. */
export const MALFORMED_LISTED = 5

/**
 * Why a line of a QGroundControl file is not applied: it is for another component of the vehicle (a gimbal, a camera).
 *
 * @param entry the line's parameter
 * @param vehicle the connected vehicle
 * @returns the problem, or undefined
 */
function componentProblem(entry: ParamFileEntry, vehicle: VehicleInfo | undefined): ChangeProblem | undefined {
  if (entry.compid === undefined || !vehicle || entry.compid === vehicle.compid) {
    return undefined
  }

  return { code: 'otherComponent', file: entry.compid, vehicle: vehicle.compid }
}

/**
 * The value a line wants. The type of a QGroundControl line is not held against the vehicle's: the value is what counts, and it
 * is checked against the vehicle's type (a firmware that widened a parameter still takes the value).
 *
 * @param entry the line's parameter
 * @param vehicle the connected vehicle
 * @returns the wanted value
 */
export function wantedOf(entry: ParamFileEntry, vehicle: VehicleInfo | undefined): WantedValue {
  const problem = componentProblem(entry, vehicle)

  return { id: entry.id, value: entry.value, ...(problem === undefined ? {} : { problem }) }
}

/**
 * The notes of the lines that are not parameters: the first few with their numbers, then how many more.
 *
 * @param file the file
 * @returns the notes
 */
function malformedNotes(file: ParamFile): FileNote[] {
  const listed = file.malformed.slice(0, MALFORMED_LISTED).map(({ line, text }): FileNote => ({ code: 'malformed', line, text }))
  const more = file.malformed.length - listed.length

  return more > 0 ? [...listed, { code: 'moreMalformed', count: more }] : listed
}

/**
 * What the file has that is not a change.
 *
 * @param file the file
 * @returns the notes: names in it more than once, then lines that are not parameters
 */
export function fileNotes(file: ParamFile): FileNote[] {
  const duplicates = file.duplicates.map(({ id, lines }): FileNote => ({ code: 'duplicate', id, lines }))

  return [...duplicates, ...malformedNotes(file)]
}

/**
 * What loading a parameter file would change on a vehicle with `params`. A name the vehicle does not have is a change that
 * cannot be made ("not on this vehicle"), not left out.
 *
 * @param file the file, read
 * @param params the vehicle's parameters now
 * @param vehicle the connected vehicle
 * @param options the metadata, if loaded
 * @returns the review
 */
export function reviewFile(
  file: ParamFile,
  params: readonly ListParam[],
  vehicle: VehicleInfo | undefined,
  options: DiffOptions = {},
): Review {
  const wanted = file.entries.map(entry => wantedOf(entry, vehicle))

  return {
    source: { kind: 'file', format: file.format },
    ...diffValues(wanted, params, options),
    vehicleWarning: null,
    notes: fileNotes(file),
  }
}

/** What a review of a file's text needs besides the text: the vehicle's parameters, the vehicle, the metadata. */
export interface ReviewContext {
  /** The vehicle's parameters now. */
  params: readonly ListParam[]
  /** The connected vehicle, if known. */
  vehicle?: VehicleInfo | undefined
  /** The metadata, if loaded. */
  options?: DiffOptions
}

/**
 * What loading a snapshot's text would change.
 *
 * @param text the snapshot's JSON
 * @param context the vehicle's parameters, the vehicle and the metadata
 * @returns the review, or why the text is not a snapshot
 */
function snapshotReview(text: string, context: ReviewContext): Review | SnapshotProblem {
  const snapshot = parseSnapshot(text)

  return isSnapshot(snapshot) ? reviewSnapshot(snapshot, context.params, context.vehicle, context.options) : snapshot
}

/**
 * What loading a parameter file would change, unless it has no parameter lines (then it is not one).
 *
 * @param file the file, read
 * @param params the vehicle's parameters now
 * @param vehicle the connected vehicle
 * @param options the metadata
 * @returns the review, or why it is not a parameter file
 */
function fileReview(
  file: ParamFile,
  params: readonly ListParam[],
  vehicle: VehicleInfo | undefined,
  options: DiffOptions,
): Review | SnapshotProblem {
  return file.entries.length === 0 ? { code: 'noParamLines' } : reviewFile(file, params, vehicle, options)
}

/**
 * What loading a file would change: a snapshot (JSON) or one of ArduPilot's parameter files, whichever the text is.
 *
 * @param text the file's text
 * @param context the vehicle's parameters, the vehicle and the metadata
 * @returns the review, or why the text is neither (a parameter file with no parameter lines is not one)
 */
export function reviewText(text: string, context: ReviewContext): Review | SnapshotProblem {
  const { params, vehicle, options = {} } = context

  return looksLikeJson(text) ? snapshotReview(text, context) : fileReview(parseParamFile(text), params, vehicle, options)
}

/**
 * Whether what `reviewText` gave is a review.
 *
 * @param reviewed what it gave
 * @returns true for a review, false for why the text is not a file
 */
export function isReview(reviewed: Review | SnapshotProblem): reviewed is Review {
  return 'changes' in reviewed
}
