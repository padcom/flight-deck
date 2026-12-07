// The vehicle for Google Earth, as Mission Planner tells it: a server for this computer alone, whose network.kml has Google Earth
// ask for where the vehicle is every second.
import type { VehicleState } from '@flight-deck/vehicle'
import { type IncomingMessage, type Server, type ServerResponse, createServer } from 'node:http'

/** Where it is (Mission Planner's port). */
export const KML_PORT = 56_781

/** This computer's own address. */
const LOCAL = '127.0.0.1'

/** The names it answers to: another website's page must not read it under its own. */
const HOSTS = /^(?:127\.0\.0\.1|localhost)(?::\d+)?$/u

/** How many places of the track are kept. */
const KEPT = 2000

/** What a KML file begins with. */
const HEAD = '<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2">'

/**
 * A file that has Google Earth ask for the vehicle.
 *
 * @param port the server's port
 * @returns the file
 */
function networkKml(port: number): string {
  const address = `<href>http://${LOCAL}:${port}/location.kml</href>`
  const link = `<Link>${address}<refreshMode>onInterval</refreshMode><refreshInterval>1</refreshInterval></Link>`

  return `${HEAD}<Document><name>Flight Deck</name><NetworkLink><name>Vehicle</name>${link}</NetworkLink></Document></kml>`
}

/** The vehicle's picture, which Google Earth has. */
const ICON = 'http://maps.google.com/mapfiles/kml/shapes/arrow.png'

/** That heights are above the sea. */
const ABSOLUTE = '<altitudeMode>absolute</altitudeMode>'

/**
 * Something on the map.
 *
 * @param name its name
 * @param what what it is
 * @returns its text
 */
function placemark(name: string, what: string): string {
  return `<Placemark><name>${name}</name>${what}</Placemark>`
}

/**
 * A file that shows the vehicle.
 *
 * @param state what is known of it
 * @param track where it was ("lon,lat,alt")
 * @returns the file
 */
export function locationKml(state: VehicleState, track: readonly string[]): string {
  const at = track.at(-1)
  const heading = (state.attitude?.yaw ?? 0).toFixed(1)
  const style = `<Style><IconStyle><heading>${heading}</heading><Icon><href>${ICON}</href></Icon></IconStyle></Style>`
  const marks = at === undefined
    ? ''
    : placemark('Vehicle', `${style}<Point>${ABSOLUTE}<coordinates>${at}</coordinates></Point>`)
      + placemark('Track', `<LineString>${ABSOLUTE}<coordinates>${track.join(' ')}</coordinates></LineString>`)

  return `${HEAD}<Document>${marks}</Document></kml>`
}

/** The server. */
export class KmlServer {
  private server: Server | null = null
  private readonly track: string[] = []

  /**
   * The server, not started yet.
   *
   * @param state what is known of the vehicle
   * @param port where it is
   */
  constructor(private readonly state: () => VehicleState, private readonly port = KML_PORT) {}

  /**
   * Starts or stops it.
   *
   * @param on whether it is to run
   */
  use(on: boolean): void {
    if (!on) {
      this.server?.close()
      this.server = null
    } else if (this.server === null) {
      this.start()
    }
  }

  /** Starts it. */
  private start(): void {
    this.server = createServer((request, response) => this.answer(request, response))
    // (another program has the port: there is no server then)
    this.server.on('error', () => {
      this.server = null
    })
    this.server.listen(this.port, LOCAL)
  }

  /**
   * Answers a request.
   *
   * @param request the request
   * @param response the answer
   */
  private answer(request: IncomingMessage, response: ServerResponse): void {
    const files: Readonly<Record<string, () => string>> = {
      '/network.kml': () => networkKml(this.port), '/location.kml': () => this.location(),
    }
    const file = HOSTS.test(String(request.headers.host)) ? files[String(request.url)] : undefined
    if (file === undefined) {
      response.writeHead(404).end()
    } else {
      response.writeHead(200, { 'content-type': 'application/vnd.google-earth.kml+xml', 'cache-control': 'no-cache' }).end(file())
    }
  }

  /**
   * Where the vehicle is now.
   *
   * @returns the file
   */
  private location(): string {
    const state = this.state()
    const { position } = state
    const place = position === null ? '' : [position.lon, position.lat, position.altMsl].join(',')

    if (place !== '' && place !== this.track.at(-1)) {
      this.track.push(place)
      this.track.splice(0, this.track.length - KEPT)
    }

    return locationKml(state, this.track)
  }
}
