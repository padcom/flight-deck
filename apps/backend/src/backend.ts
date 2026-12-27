import {
  CONTRACT_VERSION, type AppInfo, type Events, type LinkSettings, type LinkState, type MetadataResult, type ParamsState,
  type OutputTarget, type Requests, type SerialPortInfo,
} from '@flight-deck/contract'
import { type Port, type Server, createServer } from '@flight-deck/ipc'
import type { ByteStream } from '@flight-deck/mavlink'
import {
  type SerialLines, type SerialPortClass, TcpStream, connect, listPorts, listenTcp, openSerial,
} from '@flight-deck/transports'
import { AccelCalKind, type MissionOptions, SerialControlStream } from '@flight-deck/vehicle'
import { tmpdir } from 'node:os'
import { setTimeout } from 'node:timers/promises'
import { act } from './actions'
import { type CalibrationOptions, Calibrations } from './calibration'
import { findVehicle } from './find'
import { firmwareWithDefaults } from './firmwareDefaults'
import { Firmware, type FirmwareParts } from './firmware'
import type { FirmwareWaits } from './firmwareBoard'
import { FirmwareSource, type FirmwareSourceOptions } from './firmwareSource'
import { type LinkListener, type LinkOptions, type StreamOpener, VehicleLink } from './link'
import { filesIn } from '@flight-deck/logs'
import { Logs, anonymized, converted, sortedInto } from './logs'
import { LogWordsSource } from './logWords'
import { Missions } from './missions'
import { MovingBase } from './movingBase'
import { Passthrough } from './passthrough'
import { Proximity } from './proximity'
import { Motors } from './motors'
import { CompassMot } from './compassMot'
import { Bluetooth, Terminal } from './terminal'
import { type MetadataOptions, MetadataSource, kindOfHeartbeat, releasedVersion } from './metadata'
import { Airports } from './airports'
import { makeTerrain } from './terrainFile'
import { cardFiles, fileOf } from './webFiles'
import { KmlServer } from './kmlServer'
import { askNetwork } from './mdns'
import { Ble } from './ble'
import { ANY_ADDRESS, type SimTarget, openerWith, openUdp } from './openers'
import { ToolPorts, vehiclePort } from './ports'
import { VehicleFiles } from './vehicleFiles'
import { VehicleLogs } from './vehicleLogs'
import { CanInspector } from './canInspector'
import { CanNodes } from './canNodes'
import { CanUpdates } from './canUpdates'
import { CubeId } from './cubeid'
import { Esp } from './esp'
import { Flow } from './flow'
import { stopScripts } from './scripting'
import { Rehearsal } from './rehearsal'
import { Sitl } from './sitl'
import { Shots } from './shots'
import { Traffic } from './traffic'
import { Terrain } from './terrain'
import { FrameFiles } from './frameFiles'
import { groundPicture } from './groundPicture'
import { MapServices } from './mapServices'
import { TerrainAnswers } from './terrainAnswers'
import { Tiles } from './tiles'
import { Follow } from './follow'
import { RemoteId } from './remoteId'
import { Components } from './components'
import { Transponder } from './transponder'
import { kIndex } from './kIndex'
import { Inspector } from './inspector'
import { giveSigning, useSigning } from './linkSigning'
import { Outputs } from './outputs'
import { Recordings } from './recordings'
import { Replay } from './replay'
import { Rtk } from './rtk'
import { OsdSlots } from './osdSlots'
import { readRegisters } from './registers'
import { Tracker } from './tracker'
import { Sik } from './sik'
import type { SikWaits } from './sikTalk'
import { SikUpdater } from './sikUpdate'
import { simOpener } from './sim'

/** What the backend knows of where it runs, given by whoever starts it. */
export interface BackendEnvironment {
  /** The application's version. */
  version: string
  /** The operating system (Node's `process.platform`). */
  platform: string
  /** The processor architecture (Node's `process.arch`). */
  arch: string
}

/** What the backend is built with, besides its environment (tests give their own). */
export interface BackendParts {
  /** Opens a stream to the simulator (default: simulated Copters in the backend, as many as the target says). */
  openSim?: (target: SimTarget) => Promise<ByteStream>
  /** The UI's end of the frame path's channel (none: the frames go nowhere). */
  frames?: Port | undefined
  /** Makes serial ports (default: `serialport`'s; tests give its mock). */
  serialPort?: SerialPortClass
  /** Lists the computer's serial ports (default: `serialport`'s binding). */
  listPorts?: () => Promise<SerialPortInfo[]>
  /** How the link works. */
  link?: LinkOptions
  /** The folder of the user's cache, where ArduPilot's parameter definitions are kept (none: nothing is kept). */
  cacheDir?: string | undefined
  /** The folder of the recordings of the links (none: nothing is recorded). */
  logsDir?: string | undefined
  /** How the parameter definitions are fetched (tests give a fake fetch and clock). */
  metadata?: Omit<MetadataOptions, 'cacheDir' | 'userAgent'>
  /** How the maps' tiles and heights are fetched (tests give a fake fetch). */
  fetch?: typeof fetch
  /** How the firmware is fetched (tests give a fake fetch). */
  firmware?: FirmwareSourceOptions
  /** How the flasher waits and opens the board's port (tests give a simulated bootloader). */
  flasher?: { wait?: FirmwareWaits, open?: FirmwareParts['open'] }
  /** How the missions' transfers wait and retry. */
  mission?: MissionOptions
  /** How long a SiK radio is waited for (tests make it short). */
  sik?: SikWaits
  /** How long the calibrations wait for the vehicle. */
  calibration?: CalibrationOptions
}

/** The UI's request handlers but `app.info`. */
type VehicleHandlers = Omit<Parameters<typeof createServer<Requests, Events>>[1], 'app.info'>

/** The calibrations' request handlers. */
type CalibrationHandlers = Pick<VehicleHandlers,
  'vehicle.reboot' | 'motor.test' | 'motor.stop' | `cal.${string}` & keyof VehicleHandlers>

/**
 * The handlers of the calibrations' requests.
 *
 * @param cal the calibrations
 * @param motors the motor tests
 * @param mot the compass/motor calibration
 * @returns the handlers
 */
function calibrationHandlers(cal: Calibrations, motors: Motors, mot: CompassMot): CalibrationHandlers {
  return {
    'cal.compassmot.start': () => mot.start(),
    'cal.compassmot.stop': () => mot.stop(),
    'cal.compassmot.state': () => mot.state(),
    'vehicle.reboot': () => cal.reboot(),
    'motor.test': spin => motors.test(spin),
    'motor.stop': () => motors.stop(),
    'cal.accel.start': () => cal.startAccel(),
    'cal.accel.next': () => cal.nextAccel(),
    'cal.accel.cancel': () => cal.cancelAccel(),
    'cal.accel.state': () => cal.accel(),
    'cal.accel.level': () => cal.oneShotAccel(AccelCalKind.LEVEL),
    'cal.accel.simple': () => cal.oneShotAccel(AccelCalKind.SIMPLE),
    'cal.compass.start': () => cal.startCompass(),
    'cal.compass.accept': () => cal.acceptCompass(),
    'cal.compass.cancel': () => cal.cancelCompass(),
    'cal.compass.state': () => cal.compass(),
  }
}

/**
 * The handlers of the missions' requests.
 *
 * @param missions the missions
 * @returns the handlers
 */
function missionHandlers(missions: Missions): Pick<VehicleHandlers, 'mission.read' | 'mission.write' | 'mission.stop'> {
  return {
    'mission.read': to => missions.read(to?.kind, to?.system),
    'mission.write': ({ items, kind, system }) => missions.write(items, kind, system),
    'mission.stop': to => missions.stop(to?.system),
  }
}

/**
 * The handlers of the firmware's requests, and of the connect, which a writing holds off (the port is taken).
 *
 * @param firmware the flasher
 * @param link the link
 * @returns the handlers
 */
function firmwareHandlers(
  firmware: Firmware,
  link: VehicleLink,
): Pick<VehicleHandlers, 'link.connect' | `firmware.${string}` & keyof VehicleHandlers> {
  return {
    'link.connect': target => (firmware.busy()
      ? { kind: 'failed', target, error: 'A firmware is being written' }
      : link.connect(target)),
    'firmware.catalog': () => firmware.catalog(),
    'firmware.releases': ({ platform, vehicle }) => firmware.releases(platform, vehicle),
    'firmware.flash': ({ firmware: choice, port }) => firmware.flash(choice, port),
    'firmware.defaults': ({ file, params }) => firmwareWithDefaults(file, params),
    'firmware.cancel': () => firmware.cancel(),
    'firmware.state': () => firmware.state(),
  }
}

/**
 * The flasher over a link.
 *
 * @param link the link
 * @param parts what the backend is built with
 * @param tell hears where the writing is
 * @returns the flasher
 */
function firmwareOf(link: VehicleLink, parts: BackendParts, tell: FirmwareParts['tell']): Firmware {
  return new Firmware({
    link,
    tell,
    source: new FirmwareSource(parts.firmware),
    ports: parts.listPorts ?? listPorts,
    open: path => openSerial(path, 115_200, parts.serialPort),
    ...parts.flasher,
  })
}

/** The tools. */
type Tool
  = 'traffic' | 'sitl' | 'inspect' | 'output' | 'signing'
    | 'follow' | 'around' | 'passthrough' | 'base' | 'ble' | 'remoteId' | 'transponder' | 'component'
    | 'map' | 'terrain' | 'log' | 'logs' | 'replay'
    | 'recordings'
    | 'sik' | 'rtk' | 'terminal' | 'bluetooth' | 'tracker' | 'esp' | 'osd' | 'device'
    | 'cubeid' | 'flow' | 'scripting' | 'can' | 'ftp'

/** The tools' requests. */
type ToolRequests = Extract<keyof VehicleHandlers, `${Tool}.${string}`>

/** Their handlers. */
type ToolHandlers = Pick<VehicleHandlers, ToolRequests>

/**
 * The handlers of the terminal.
 *
 * @param ports opens its port
 * @param events where the server will be
 * @param events.server the server, once made
 * @returns the handlers
 */
function terminalHandlers(
  ports: ToolPorts,
  events: { server: Server<Requests, Events> | null },
): Pick<VehicleHandlers, `terminal.${string}` & keyof VehicleHandlers> {
  const terminal = new Terminal(ports, {
    state: state => events.server?.emit('terminal.state', state), data: text => events.server?.emit('terminal.data', { text }),
  })

  return {
    'terminal.open': port => terminal.open(port),
    'terminal.close': () => terminal.close(),
    'terminal.write': ({ text }) => terminal.write(text),
    'terminal.state': () => terminal.state(),
  }
}

/**
 * The handlers of the tools that go with a vehicle: the antenna tracker and the WiFi bridge.
 *
 * @param link the link
 * @param ports opens the tracker's port
 * @param events where the server will be
 * @param events.server the server, once made
 * @returns the handlers
 */
function vehicleToolHandlers(
  link: VehicleLink,
  ports: ToolPorts,
  events: { server: Server<Requests, Events> | null },
): Pick<VehicleHandlers, `${'tracker' | 'esp' | 'osd' | 'device'}.${string}` & keyof VehicleHandlers> {
  const tracker = new Tracker(ports, () => link.vehicle(), state => events.server?.emit('tracker.state', state))
  const esp = new Esp(link)
  const slots = new OsdSlots(link)

  return {
    'tracker.start': setup => tracker.start(setup),
    'tracker.stop': () => tracker.stop(),
    'tracker.find': () => tracker.find(),
    'tracker.trim': to => tracker.trim(to),
    'device.read': read => readRegisters(link, read),
    'osd.slots': ({ screen }) => slots.read(screen),
    'osd.slot': slot => slots.set(slot),
    'esp.load': () => esp.load(),
    'esp.reset': () => esp.reset(),
    'esp.save': settings => esp.save(settings),
  }
}

/**
 * The handlers of the telemetry radios.
 *
 * @param link the link to the vehicle
 * @param ports opens the radio's port
 * @param parts how long the radio is waited for
 * @param events where the server will be
 * @param events.server the server, once made
 * @returns the handlers
 */
function sikHandlers(
  link: VehicleLink,
  ports: ToolPorts,
  parts: Pick<BackendParts, 'sik'>,
  events: { server: Server<Requests, Events> | null },
): Pick<VehicleHandlers, `sik.${string}` & keyof VehicleHandlers> {
  const sik = new Sik(ports, () => link.vehicle(), parts.sik, signal => events.server?.emit('sik.signal', signal))
  const updater = new SikUpdater({
    ports, vehicle: () => link.vehicle(), tell: state => events.server?.emit('sik.updating', state),
  })

  return {
    'sik.load': port => sik.load(port),
    'sik.watch': port => sik.watch(port),
    'sik.unwatch': () => sik.unwatch(),
    'sik.save': save => sik.save(save),
    'sik.reset': what => sik.reset(what),
    'sik.key': what => sik.key(what),
    'sik.failsafe': what => sik.failsafe(what),
    'sik.update': update => updater.start(update),
  }
}

/** The parameter list without a vehicle. */
const NOT_CONNECTED: ParamsState = { kind: 'failed', error: 'Not connected' }

/**
 * The handlers of the vehicle's files, and of the parameter download, which waits for them: both use MAVLink FTP.
 *
 * @param link the link to the vehicle
 * @param events where the server will be
 * @param events.server the server, once made
 * @returns the handlers
 */
function fileHandlers(
  link: VehicleLink,
  events: { server: Server<Requests, Events> | null },
): Pick<VehicleHandlers, (`ftp.${string}` & keyof VehicleHandlers) | 'params.download'> {
  const files = new VehicleFiles({
    connection: () => link.connection(), vehicle: () => link.vehicle(),
    paramsState: () => link.params()?.state() ?? { kind: 'none' },
  }, progress => events.server?.emit('ftp.progress', progress))

  return {
    'ftp.list': ({ path }) => files.list(path),
    'ftp.read': ({ path }) => files.read(path),
    'ftp.sum': ({ path }) => files.sum(path),
    'ftp.write': ({ path, data }) => files.write(path, data),
    'ftp.remove': ({ path, directory }) => files.remove(path, directory),
    'ftp.mkdir': ({ path }) => files.mkdir(path),
    'ftp.rename': ({ from, to }) => files.rename(from, to),
    'ftp.stop': () => files.stop(),
    'params.download': async to => {
      await files.idle()

      return link.params(to?.system)?.download() ?? NOT_CONNECTED
    },
  }
}

/**
 * The handlers of the DroneCAN nodes.
 *
 * @param link the link to the vehicle
 * @param ports opens an adapter's port
 * @param parts where firmware comes from
 * @param events where the server will be
 * @param events.server the server, once made
 * @returns the handlers
 */
function canHandlers(
  link: VehicleLink,
  ports: ToolPorts,
  parts: Pick<BackendParts, 'firmware'>,
  events: { server: Server<Requests, Events> | null },
): Pick<VehicleHandlers, `can.${string}` & keyof VehicleHandlers> {
  const inspector = new CanInspector({
    messages: list => events.server?.emit('can.messages', list), log: log => events.server?.emit('can.log', log),
  })
  const nodes = new CanNodes(link, state => events.server?.emit('can.state', state), undefined, {
    ports, inspector, listen: port => listenTcp(port, '127.0.0.1'),
  })
  const updates = new CanUpdates(nodes, new FirmwareSource(parts.firmware), outcome => {
    events.server?.emit('can.updated', outcome)
  })

  return {
    'can.start': ({ bus, adapter, allocate }) => nodes.start(bus, adapter, allocate),
    'can.share': ({ on }) => nodes.share(on),
    'can.stop': () => nodes.stop(),
    'can.params': ({ node }) => nodes.params(node),
    'can.write': ({ node, params }) => nodes.write(node, params),
    'can.restart': ({ node }) => nodes.restart(node),
    'can.update': ({ node, data }) => updates.file(node, data),
    'can.updateOnline': ({ node }) => updates.online(node),
    'can.look': ({ on }) => {
      inspector.look(on)

      return { ok: true }
    },
  }
}

/**
 * The handlers of the logs: the one that is open, and those on the vehicle.
 *
 * @param link the link to the vehicle
 * @param parts where the fields' descriptions come from
 * @param events where the server will be
 * @param events.server the server, once made
 * @returns the handlers
 */
function logHandlers(
  link: VehicleLink,
  parts: Pick<BackendParts, 'cacheDir' | 'fetch'>,
  events: { server: Server<Requests, Events> | null },
): Pick<VehicleHandlers, `${'log' | 'logs'}.${string}` & keyof VehicleHandlers> {
  const logs = new Logs()
  const words = new LogWordsSource({ cacheDir: parts.cacheDir ?? null, fetch: parts.fetch })
  const there = new VehicleLogs(link, progress => events.server?.emit('logs.progress', progress))

  return {
    'log.open': ({ name, data }) => logs.load(name, data),
    'log.close': () => logs.close(),
    'log.graph': ({ expression, from, to }) => logs.graph(expression, from, to),
    'log.spectrum': ({ expression, size, ...stretch }) => logs.spectrum(expression, stretch, size),
    'log.spectrogram': ({ expression, size, ...stretch }) => logs.spectrogram(expression, stretch, size),
    'log.rows': ({ table, from, count }) => logs.rows(table, from, count),
    'log.places': of => logs.places(of),
    'log.export': what => logs.export(what),
    'log.describe': () => words.of(logs.vehicle() ?? Number.NaN),
    'log.anonymize': ({ name, data }) => anonymized(name, data),
    'log.convert': ({ name, data, to }) => converted(name, data, to),
    'log.folder': ({ name, data }) => sortedInto(name, data),
    'log.inside': ({ data }) => filesIn(data),
    'logs.list': () => there.list(),
    'logs.download': ({ id, size }) => there.download(id, size),
    'logs.erase': () => there.erase(),
    'logs.stop': () => there.stop(),
  }
}

/**
 * The handlers of the devices that are connected by themselves: a CubeID and a PX4Flow.
 *
 * @param ports opens their ports
 * @param events where the server will be
 * @param events.server the server, once made
 * @returns the handlers
 */
function deviceHandlers(
  ports: ToolPorts,
  events: { server: Server<Requests, Events> | null },
): Pick<VehicleHandlers, `${'cubeid' | 'flow'}.${string}` & keyof VehicleHandlers> {
  const cubeid = new CubeId({ ports, tell: state => events.server?.emit('cubeid.state', state) })
  const flow = new Flow(ports, {
    state: state => events.server?.emit('flow.state', state), image: image => events.server?.emit('flow.image', image),
  })

  return {
    'cubeid.start': port => cubeid.start(port),
    'cubeid.stop': () => cubeid.stop(),
    'flow.start': port => flow.start(port),
    'flow.stop': () => flow.stop(),
  }
}

/**
 * The simulation, which ends with the app.
 *
 * @param parts what the backend is built with
 * @param events where the server will be
 * @param events.server the server, once made
 * @returns the simulation
 */
function sitlOf(parts: BackendParts, events: { server: Server<Requests, Events> | null }): Sitl {
  const sitl = new Sitl(parts.cacheDir ?? null, state => events.server?.emit('sitl.state', state))
  process.once('exit', () => sitl.stop())

  return sitl
}

/**
 * Tells the other aircraft that are heard, and the pictures that are taken.
 *
 * @param link the link
 * @param events where the server will be
 * @param events.server the server, once made
 * @returns the handler that says where else they are heard
 */
function watchTraffic(
  link: VehicleLink, events: { server: Server<Requests, Events> | null },
): Pick<VehicleHandlers, 'traffic.source'> {
  new Shots(link, list => events.server?.emit('shots.list', list)).round()
  const traffic = new Traffic({
    link, tell: list => events.server?.emit('traffic.list', list), wait: ms => setTimeout(ms),
    open: async (host, port) => new TcpStream(await connect(port, host)),
    get: async url => {
      const answer = await fetch(url, { signal: AbortSignal.timeout(10_000) })
      if (!answer.ok) {
        throw new Error(String(answer.status))
      }

      return answer.json()
    },
  })
  traffic.round()

  return {
    'traffic.source': source => {
      traffic.use(source)

      return null
    },
  }
}

/** The tools that say who the vehicle is, and of what. */
type Identity = 'remoteId' | 'transponder' | 'component'

/** The handlers of the link's tools. */
type LinkToolHandlers = Pick<
  VehicleHandlers,
  `${'traffic' | 'sitl' | 'inspect' | 'output' | 'signing' | 'follow' | Identity}.${string}` & keyof VehicleHandlers
>

/**
 * The handlers of what says who the vehicle is: Remote ID and the transponder.
 *
 * @param link the link
 * @param ports opens the tools' ports
 * @param events where the server will be
 * @param events.server the server, once made
 * @returns the handlers
 */
function identityHandlers(
  link: VehicleLink, ports: ToolPorts, events: { server: Server<Requests, Events> | null },
): Pick<VehicleHandlers, `${Identity}.${string}` & keyof VehicleHandlers> {
  const transponder = new Transponder(link, state => events.server?.emit('transponder.state', state))
  const components = new Components(link, {
    list: list => events.server?.emit('component.list', list), params: params => events.server?.emit('component.params', params),
  })
  const remoteId = new RemoteId({ link, ports, tell: state => events.server?.emit('remoteId.state', state) })

  return {
    'component.read': ({ component }) => components.start(component),
    'component.set': ({ name, value }) => components.set(name, value),
    'transponder.set': setup => transponder.set(setup),
    'remoteId.start': setup => remoteId.start(setup),
    'remoteId.stop': () => remoteId.stop(),
    'remoteId.emergency': ({ on }) => remoteId.declare(on),
  }
}

/**
 * The handlers of the link's tools: its messages, what is sent on, signing, and following a GPS.
 *
 * @param link the link
 * @param ports opens the tools' ports
 * @param parts what the backend is built with
 * @param events where the server will be
 * @param events.server the server, once made
 * @returns the handlers
 */
function linkToolHandlers(
  link: VehicleLink, ports: ToolPorts, parts: BackendParts, events: { server: Server<Requests, Events> | null },
): LinkToolHandlers {
  const sitl = sitlOf(parts, events)
  const inspector = new Inspector(link, messages => events.server?.emit('inspect.messages', messages))
  const open = openerWith(() => Promise.reject(new Error('not a place to send to')), { serialPort: parts.serialPort })
  const openOutput = (target: OutputTarget): Promise<ByteStream> => (
    target.kind === 'tcpserver' ? listenTcp(target.port, ANY_ADDRESS) : open(target))
  const outputs = new Outputs({ link, open: openOutput, tell: list => events.server?.emit('output.list', list) })
  const follow = new Follow({
    ports, vehicle: () => link.vehicle(), tell: state => events.server?.emit('follow.state', state),
    go: (lat, lon, alt) => link.control(control => control.reposition(lat, lon, alt)),
  })

  return {
    'sitl.start': setup => sitl.start(setup),
    'sitl.stop': () => sitl.stop(),
    ...watchTraffic(link, events),
    'inspect.look': ({ on }) => inspector.look(on),
    'inspect.rate': ({ id, hz }) => inspector.rate(id, hz),
    'output.start': what => outputs.start(what),
    'output.stop': ({ id }) => outputs.stop(id),
    'signing.use': ({ passphrase }) => useSigning(link, passphrase),
    'signing.give': ({ passphrase }) => giveSigning(link, passphrase),
    'follow.start': setup => follow.start(setup),
    'follow.stop': () => follow.stop(),
    ...identityHandlers(link, ports, events),
  }
}

/**
 * The handlers of what is around the vehicle, of the passthrough to its ports, and of the moving base.
 *
 * @param link the link
 * @param ports the serial ports of tools
 * @param missions writes the rally point
 * @param events where the server will be
 * @param events.server the server, once made
 * @returns the handlers
 */
function aroundHandlers(
  link: VehicleLink, ports: ToolPorts, missions: Missions, events: { server: Server<Requests, Events> | null },
): Pick<VehicleHandlers, `${'around' | 'passthrough' | 'base'}.${string}` & keyof VehicleHandlers> {
  const proximity = new Proximity(link, readings => events.server?.emit('around.readings', readings))
  const passthrough = new Passthrough({
    link, listen: port => listenTcp(port, '127.0.0.1'), tell: state => events.server?.emit('passthrough.state', state),
  })
  const base = new MovingBase({
    ports, write: items => missions.write(items, 'rally'), tell: state => events.server?.emit('base.state', state),
  })

  return {
    'around.look': ({ on }) => proximity.look(on),
    'passthrough.start': setup => passthrough.start(setup),
    'passthrough.stop': () => passthrough.stop(),
    'base.start': setup => base.start(setup),
    'base.stop': () => base.stop(),
  }
}

/**
 * Opens a serial port: this computer's, or one of the vehicle's.
 *
 * @param link the link to the vehicle
 * @param path the port
 * @param baud its speed
 * @param serialPort what opens this computer's
 * @returns its stream
 */
function openPort(link: VehicleLink, path: string, baud: number, serialPort: BackendParts['serialPort']): Promise<ByteStream> {
  const device = vehiclePort(path)
  const at = link.connection()
  if (device === null || at === null) {
    return openSerial(path, baud, serialPort)
  }

  return Promise.resolve(new SerialControlStream(at.conn, at.target, { device, baudrate: baud, pollMs: 100 }))
}

/**
 * The handlers of the RTK corrections.
 *
 * @param link the link to the vehicle
 * @param ports the serial ports
 * @param events where the server will be
 * @param events.server the server, once made
 * @returns the handlers
 */
function rtkHandlers(
  link: VehicleLink, ports: ToolPorts, events: { server: Server<Requests, Events> | null },
): Pick<VehicleHandlers, `rtk.${string}` & keyof VehicleHandlers> {
  const rtk = new Rtk({
    ports, vehicle: () => link.vehicle(), tell: state => events.server?.emit('rtk.state', state),
    connect: async (host, port) => new TcpStream(await connect(port, host)),
    udp: (host, port) => openUdp(host, port),
    send: async message => {
      await link.connection()?.conn.send(message)
    },
  })

  return {
    'rtk.start': source => rtk.start(source),
    'rtk.stop': () => rtk.stop(),
    'rtk.state': () => rtk.state(),
    'rtk.recorded': () => rtk.recorded(),
  }
}

/**
 * The handlers of the tools that open a serial port of their own.
 *
 * @param link the link
 * @param others the flasher, which holds the ports off, and the missions
 * @param others.firmware the flasher
 * @param others.missions the missions
 * @param parts what the backend is built with
 * @param events where the server will be
 * @param events.server the server, once made
 * @returns the handlers
 */
function toolHandlers(
  link: VehicleLink,
  { firmware, missions }: { firmware: Firmware, missions: Missions },
  parts: BackendParts,
  events: { server: Server<Requests, Events> | null },
): Omit<ToolHandlers, `${'ftp' | 'replay' | 'recordings' | 'ble' | 'map' | 'terrain'}.${string}`> {
  const ports = new ToolPorts({
    link: () => link.state(), busy: () => firmware.busy(), open: (path, baud) => openPort(link, path, baud, parts.serialPort),
  })
  const bluetooth = new Bluetooth(ports)

  return {
    ...sikHandlers(link, ports, parts, events), ...terminalHandlers(ports, events), ...rtkHandlers(link, ports, events),
    ...vehicleToolHandlers(link, ports, events), ...deviceHandlers(ports, events),
    ...canHandlers(link, ports, parts, events), ...logHandlers(link, parts, events),
    ...linkToolHandlers(link, ports, parts, events),
    ...aroundHandlers(link, ports, missions, events),
    'scripting.stop': ({ restart }) => stopScripts(link, restart),
    'bluetooth.setup': setup => bluetooth.setUp(setup),
  }
}

/**
 * ArduPilot's parameter definitions for the connected vehicle: its kind from its heartbeat, its version from its
 * AUTOPILOT_VERSION (the read the parameters share).
 *
 * @param link the link
 * @param source where the definitions come from
 * @param system the vehicle's system id (default: the selected vehicle's)
 * @returns them, or why not
 */
async function vehicleMetadata(link: VehicleLink, source: MetadataSource, system?: number): Promise<MetadataResult> {
  const params = link.params(system)
  if (params === null) {
    return { kind: 'none', reasonKey: 'vehicle.notConnected' }
  }
  const kind = kindOfHeartbeat(link.vehicle(system).heartbeat)
  if (kind === null) {
    return { kind: 'none', reasonKey: 'metadata.unsupportedVehicle' }
  }

  return source.definitions(kind, releasedVersion(await params.firmwareVersion()))
}

/**
 * The handlers of the parameter definitions kept on this computer.
 *
 * @param source where they come from
 * @returns the handlers
 */
function definitionHandlers(
  source: MetadataSource,
): Pick<VehicleHandlers, `definitions.${'missing' | 'versions' | 'download'}`> {
  return {
    'definitions.missing': () => source.missing(),
    'definitions.versions': () => source.versions(),
    'definitions.download': ({ vehicle, version }) => source.keep(vehicle, version),
  }
}

/**
 * The handlers of the vehicle's requests.
 *
 * @param link the link
 * @param source where the parameter definitions come from
 * @param ports lists the serial ports (default: `serialport`'s binding)
 * @returns the handlers
 */
function vehicleHandlers(
  link: VehicleLink,
  source: MetadataSource,
  ports?: () => Promise<SerialPortInfo[]>,
): Omit<VehicleHandlers,
keyof CalibrationHandlers | 'params.frames' | 'params.frame' | 'link.connect' | 'link.settings' | 'link.find'
| `mission.${string}` | `firmware.${string}` | `rehearsal.${string}`
| `definitions.${string}` | 'params.download' | ToolRequests> {
  return {
    'link.ports': () => (ports ?? listPorts)(),
    'link.telemetry': () => link.askAgain(),
    'link.rates': rates => link.setRates(rates),
    'link.disconnect': () => link.disconnect(),
    'link.state': () => link.state(),
    'vehicle.list': () => link.vehicles(),
    'vehicle.select': ({ system }) => link.select(system),
    'vehicle.state': to => link.vehicle(to?.system),
    'vehicle.messages': to => link.messages(to?.system),
    'vehicle.arm': to => link.control(c => c.arm(), to?.system),
    'vehicle.disarm': to => link.control(c => c.disarm(), to?.system),
    'vehicle.act': ({ action, system }) => act(link, action, system),
    'vehicle.setMode': ({ mode, system }) => link.control(c => c.setMode(mode), system),
    'vehicle.takeoff': ({ altitude, system }) => link.control(c => c.takeoff(altitude), system),
    'params.state': to => link.params(to?.system)?.state() ?? { kind: 'none' },
    'params.list': to => link.params(to?.system)?.list() ?? [],
    'params.set': ({ name, value, system }) => link.params(system)?.set(name, value)
      ?? Promise.resolve({ ok: false, reasonKey: 'vehicle.notConnected' }),
    'params.read': ({ names, system }) => link.params(system)?.read(names) ?? 0,
    'params.metadata': to => vehicleMetadata(link, source, to?.system),
    'params.defaults': to => link.params(to?.system)?.defaults() ?? null,
  }
}

/**
 * What the link says, sent to the UI: events on the contract's port, frames on the frame path's.
 *
 * @param events where the server will be
 * @param events.server the server, once made
 * @param also who else hears
 * @param also.linkChanged hears the link change (the calibrations, which end with it)
 * @param also.frames the frame path's port, if there is one
 * @returns the listener
 */
function linkListener(
  events: { server: Server<Requests, Events> | null },
  also: { linkChanged: (state: LinkState) => void, frames: Port | undefined },
): LinkListener {
  return {
    state: state => {
      also.linkChanged(state)
      events.server?.emit('link.state', state)
    },
    vehicle: (state, system) => events.server?.emit('vehicle.state', { system, state }),
    vehicles: list => events.server?.emit('vehicle.list', list),
    message: message => events.server?.emit('vehicle.message', message),
    frame: frame => also.frames?.postMessage(frame),
    params: {
      state: state => events.server?.emit('params.state', state),
      changed: entries => events.server?.emit('params.changed', entries),
    },
  }
}

/**
 * The compass/motor calibration.
 *
 * @param link the link
 * @param events where the server will be
 * @param events.server the server, once made
 * @returns it
 */
function compassMotOf(link: VehicleLink, events: { server: Server<Requests, Events> | null }): CompassMot {
  return new CompassMot(link, state => events.server?.emit('cal.compassmot', state))
}

/** How long the connection to a vehicle that reboots is tried again (ms): a board's bootloader takes a while. */
const RECONNECT_MS = 45_000

/** The handlers of the maps. */
type MapHandlers = Pick<
  VehicleHandlers, 'params.frames' | 'params.frame' | `${'map' | 'terrain'}.${string}` & keyof VehicleHandlers
>

/**
 * The handlers of the maps: their tiles, and the ground's heights.
 *
 * @param link the link, whose vehicles are given the heights they ask for
 * @param parts what the backend is built with
 * @param userAgent what the servers are told of us
 * @returns the handlers, and the ground's heights
 */
function mapHandlers(link: VehicleLink, parts: BackendParts, userAgent: string): { handlers: MapHandlers, terrain: Terrain } {
  const options = { cacheDir: parts.cacheDir ?? null, userAgent, fetch: parts.fetch }
  const [tiles, terrain] = [new Tiles(options), new Terrain(options)]
  const airports = new Airports(options)
  const frames = new FrameFiles(userAgent, parts.fetch)
  const services = new MapServices({ userAgent, fetch: parts.fetch })
  new TerrainAnswers(link, terrain).follow()

  const handlers: MapHandlers = {
    'params.frames': () => frames.list(),
    'params.frame': ({ name }) => frames.read(name),
    'map.kIndex': () => kIndex(options),
    'map.find': ({ name }) => services.find(name),
    'map.picture': ({ data }) => groundPicture(data),
    'map.layers': ({ url }) => services.layers(url),
    'map.file': ({ url }) => fileOf(url, options),
    'terrain.make': ({ box, spacing }) => makeTerrain(box, spacing, terrain),
    'terrain.card': ({ squares, fine }) => cardFiles(squares, fine, options),
    'map.airports': box => airports.within(box),
    'map.empty': () => tiles.empty(),
    'map.tile': ({ url, offline }) => tiles.tile(url, offline),
    'terrain.heights': ({ places }) => terrain.heights(places),
  }

  return { handlers, terrain }
}

/**
 * The handlers of rehearsals.
 *
 * @param parts what the backend is built with
 * @param terrain the ground's heights, which the simulated vehicle is given
 * @param events where the server will be
 * @param events.server the server, once made
 * @returns the handlers
 */
function rehearsalHandlers(
  parts: BackendParts, terrain: Terrain, events: { server: Server<Requests, Events> | null },
): Pick<VehicleHandlers, 'rehearsal.start' | 'rehearsal.stop'> {
  const rehearsal = new Rehearsal(parts.cacheDir ?? tmpdir(), terrain, state => events.server?.emit('rehearsal.state', state))
  process.once('exit', () => rehearsal.stop())

  return { 'rehearsal.start': setup => rehearsal.start(setup), 'rehearsal.stop': () => rehearsal.stop() }
}

/** The handlers of the recordings. */
type RecordingHandlers = Pick<VehicleHandlers, `${'replay' | 'recordings' | 'ble'}.${string}` & keyof VehicleHandlers>

/**
 * What opens the links, records them, and plays the recordings.
 *
 * @param parts what the backend is built with
 * @param events where the server will be
 * @param events.server the server, once made
 * @returns what opens them, and the handlers of the recordings
 */
function recording(
  parts: BackendParts,
  events: { server: Server<Requests, Events> | null },
): { open: StreamOpener, plain: StreamOpener, configure: (settings: LinkSettings) => void, handlers: RecordingHandlers } {
  const replay = new Replay(state => events.server?.emit('replay.state', state))
  const recordings = new Recordings(parts.logsDir ?? null)
  const ble = new Ble((event, what) => events.server?.emit(event, what))
  const set: { lines?: SerialLines | undefined } = {}
  const open = openerWith(parts.openSim ?? simOpener(), {
    serialPort: parts.serialPort, replay: () => replay.open(), lines: () => set.lines, ble: target => ble.open(target),
  })

  return {
    open: recordings.recorded(open),
    plain: open,
    configure: ({ dtr, rts, logFolder, rawLog }) => {
      // (both on is how the system has them)
      set.lines = dtr && rts ? undefined : { dtr, rts }
      recordings.use(logFolder, rawLog)
    },
    handlers: {
      'ble.heard': ({ id, data }) => ble.heard(id, data),
      'ble.ended': ({ id }) => ble.heard(id, null),
      'replay.load': ({ name, data }) => replay.load(name, data),
      'replay.play': ({ speed }) => replay.play(speed),
      'replay.seek': ({ position }) => replay.seek(position),
      'recordings.list': () => recordings.list(),
      'recordings.read': ({ name }) => recordings.read(name),
    },
  }
}

/** What sets how links are made. */
interface SetupParts extends Pick<ReturnType<typeof recording>, 'plain' | 'configure'> {
  link: VehicleLink
  firmware: Firmware
  missions: Missions
  ports: BackendParts['listPorts']
  terrain: Terrain
}

/**
 * The handlers of how links are made.
 *
 * @param parts what sets it
 * @returns the handlers
 */
function setupHandlers(parts: SetupParts): Pick<VehicleHandlers, 'link.settings' | 'link.find'> {
  const { link, firmware } = parts
  const kml = new KmlServer(() => link.vehicle())
  // (a link nothing is sent on greets no vehicle on the network)
  let network: typeof askNetwork = askNetwork
  const free = (): boolean => ['disconnected', 'failed'].includes(link.state().kind) && !firmware.busy()

  return {
    'link.settings': settings => {
      link.configure(settings)
      parts.configure(settings)
      parts.terrain.use(settings.elevationFolder)
      kml.use(settings.kmlServer === true)
      parts.missions.fast = settings.fastMission === true
      network = settings.readOnly ? () => Promise.resolve([]) : askNetwork

      return null
    },
    'link.find': async () => (free() ? findVehicle(parts.plain, await (parts.ports ?? listPorts)(), undefined, network) : null),
  }
}

/**
 * Starts answering the UI on a port.
 *
 * @param port the UI's end of the channel
 * @param environment the application's version and the system it runs on
 * @param parts what the backend is built with
 * @returns the server, to send events and to stop
 */
export function startBackend(port: Port, environment: BackendEnvironment, parts: BackendParts = {}): Server<Requests, Events> {
  const info: AppInfo = { name: 'Flight Deck', contract: CONTRACT_VERSION, ...environment }
  const events: { server: Server<Requests, Events> | null } = { server: null }
  const cal: { calibrations: Calibrations | null } = { calibrations: null }
  const { open, plain, configure, handlers: recorded } = recording(parts, events)
  const link = new VehicleLink(open, linkListener(events, {
    linkChanged: state => cal.calibrations?.linkChanged(state),
    frames: parts.frames,
  }), { reconnectMs: RECONNECT_MS, ...parts.link })
  const userAgent = `FlightDeck/${environment.version} (+https://github.com/padcom/flight-deck)`
  const source = new MetadataSource({ cacheDir: parts.cacheDir ?? null, userAgent, ...parts.metadata })
  cal.calibrations = new Calibrations(link, {
    accel: state => events.server?.emit('cal.accel', state),
    compass: state => events.server?.emit('cal.compass', state),
  }, parts.calibration)
  const missions = new Missions(link, progress => events.server?.emit('mission.progress', progress), parts.mission)
  const firmware = firmwareOf(link, parts, state => events.server?.emit('firmware.state', state))
  const maps = mapHandlers(link, parts, userAgent)
  const handlers = {
    ...firmwareHandlers(firmware, link),
    ...setupHandlers({ link, firmware, missions, plain, configure, ports: parts.listPorts, terrain: maps.terrain }),
    ...vehicleHandlers(link, source, parts.listPorts), ...definitionHandlers(source),
    ...calibrationHandlers(cal.calibrations, new Motors(link), compassMotOf(link, events)),
    ...missionHandlers(missions), ...recorded, ...maps.handlers,
    ...toolHandlers(link, { firmware, missions }, parts, events), ...fileHandlers(link, events),
    ...rehearsalHandlers(parts, maps.terrain, events),
  }
  events.server = createServer<Requests, Events>(port, { 'app.info': () => info, ...handlers })

  return events.server
}
