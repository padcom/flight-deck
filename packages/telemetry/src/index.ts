// @flight-deck/telemetry: the frame path of docs/ELECTRON-UI.md ("Telemetry: two paths"). The layout of the frame of
// fast-moving values per vehicle, the writer the backend fills as messages arrive, and the reader the UI's drawing components
// read in their requestAnimationFrame loops. Pure: no DOM, no Node, no MAVLink.
export {
  ATTITUDE_FIELDS,
  FRAME_HEADER,
  FRAME_HZ,
  FRAME_LAYOUT_VERSION,
  FRAME_LENGTH,
  FRAME_SLOTS,
  type FrameAttitude,
  type FrameHud,
  type FramePart,
  type FramePosition,
  HUD_FIELDS,
  PART_FIELDS,
  PART_OFFSETS,
  POSITION_FIELDS,
  type PartValues,
  SLOT_FIELDS,
  type VehicleFrame,
  emptyFrame,
  slotBase,
} from './layout'

export { FrameReader, isFrame, slotOf, vehicleOf } from './reader'

export { FrameWriter } from './writer'
