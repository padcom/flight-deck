// @flight-deck/param-metadata: ArduPilot's parameter metadata as typed values, and the rules of a parameter's value, from Drone
// Configurator (MIT). Pure: no DOM, no Node, no dependency (the XML is read by xml.ts). Nothing here is in words: problems and
// warnings are codes, which the interface puts in words (@flight-deck/ui-forms has the English).

// Reading the metadata: ArduPilot's apm.pdef.xml and apm.pdef.json, and our own JSON format.
export {
  type Loose,
  METADATA_FORMAT,
  type MetaWarning,
  type Metadata,
  type MetadataProblem,
  type ParamMeta,
  type RangeWarning,
  type ValuesWarning,
  type VersionProblem,
  checkMeta,
  compact,
  descriptions,
  flagOf,
  isMetadata,
  numberOf,
  parseMetadata,
  userOf,
  withGroup,
} from './metadata'

export { isPdefXml, parsePdefXml } from './metadataXml'

export { type XmlElement, childrenNamed, parseXml } from './xml'

// What a field is made of: its control, its options, whole numbers or not.
export { type ControlKind, type EnumOption, controlOf, enumOptions, isWholeType } from './fields'

// Units: the stored unit and the one a person reads.
export { type UnitView, shownText, toDisplay, toStored, viewOf } from './units'

// Bitmasks.
export {
  type BitOption,
  bitOptions,
  bitsOf,
  fitsType,
  hexOf,
  isSet,
  namesLine,
  setOptions,
  unknownBits,
  valueOfBits,
  widthOf,
  withBit,
} from './bitmask'

// A number field's rules: parse, show, step, clamp, round to what the vehicle holds.
export {
  type NumberSpec,
  type Parsed as ParsedNumber,
  type Problem as NumberProblem,
  clamped,
  parseNumber,
  showStored,
  stepped,
} from './numberField'

// A value as the vehicle holds it, and as text.
export { type ValueType, canonParam, canonical, fieldText, plainNumber, typedValue } from './paramValue'

export { numberText, rounded, showNumber, textsOf } from '@flight-deck/numbers'

// What a field bound to a parameter says of it: the vehicle's value, a draft, a write, a conflict.
export {
  type FieldFacts,
  type FieldStatus,
  type KeepOrTake,
  type WriteState,
  settled,
  shownValue,
  statusOf,
} from './fieldState'

// The natural order of names, and searching the parameters.
export { type Named, compareNames, sortedByName, withInPlace } from './naturalOrder'

export {
  CLOSE_BELOW,
  NO_WORDS,
  type Piece,
  type Reason as SearchReason,
  type SearchHit,
  type SearchIndex,
  buildIndex,
  highlight,
  indexFor,
  search,
  tokensOf,
  withinOneEdit,
} from './paramSearch'

// The parameter list: the parameters as the app gives them, the groups (by name, by the metadata, the user's own), the view
// (Standard or Full), the firmware's defaults and the initial values, and the vehicle's own bookkeeping.
export { type ListParam, type ParamEntry, listParams, visibleParams } from './paramList'

export {
  FAVOURITES_GROUP,
  type Group,
  type GroupBy,
  type Grouping,
  type NameParts,
  OTHER,
  RECENT_GROUP,
  RELATED_SHOWN,
  effectiveGroup,
  groupOf,
  groupingFor,
  groupsOf,
  hasMetadataGroups,
  inGroup,
  isOwnGroup,
  metadataGrouping,
  relatedTo,
  splitName,
} from './paramGroups'

export { type View, hasUsers, inView, inViewOf, parseView } from './paramView'

export { type Defaults, defaultsOf, modifiedIds } from './defaults'

export { type Initial, type ResetTarget, changedIds, initialIfChanged, initialOf, resetTargets } from './initialValues'

export { isBookkeeping, isCalibration, isCounter } from './calibrationParams'

// Whether a value is one a parameter's type can hold.
export { type TypeProblem, textProblem, typeProblem } from './valueCheck'

// Parameter files and snapshots: reading and writing them, what loading one would change, and a comparison side by side.
export {
  EXTENSIONS,
  type DuplicateName,
  type FileOptions,
  MAV_PARAM_TYPES,
  MAX_NAME,
  type MalformedLine,
  PARAM_FILE_FORMATS,
  type ParamFile,
  type ParamFileEntry,
  type ParamFileFormat,
  type VehicleInfo,
  formatParamFile,
  linesOf,
  looksLikeJson,
  parseParamFile,
  parseValue,
} from './paramFile'

export {
  type DefaultsSource,
  type FileNote,
  type OtherVehicle,
  type Review,
  type ReviewSource,
  SNAPSHOT_FORMAT,
  SNAPSHOT_VERSION,
  type Snapshot,
  type SnapshotParam,
  type SnapshotProblem,
  isSnapshot,
  parseSnapshot,
  reviewSnapshot,
  saveSnapshot,
  warningFor,
} from './snapshot'

export {
  type Change,
  type ChangeProblem,
  type Diff,
  type DiffOptions,
  type WantedValue,
  changeFor,
  diffValues,
} from './paramDiff'

export {
  MALFORMED_LISTED,
  type ReviewContext,
  fileNotes,
  isReview,
  reviewFile,
  reviewText,
  wantedOf,
} from './paramFileReview'

export {
  type CompareCounts,
  type CompareFilter,
  type CompareRow,
  type CompareSide,
  type CompareStatus,
  compareValues,
  copyable,
  countsOf,
  defaultsSide,
  isSide,
  rowShows,
  sideOfText,
  valueText,
} from './paramCompare'
