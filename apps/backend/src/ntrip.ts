// The request an NTRIP caster is asked with, what it answers, and the position some casters want (a GGA sentence).
import type { RtkSource } from '@flight-deck/contract'

/** An NTRIP caster. */
export type NtripSource = Extract<RtkSource, { /**
                                                *
                                                */
  kind: 'ntrip'
}>

/** What a caster answered: yes, or why not (a message key). */
export type NtripAnswer = 'ok' | 'rtk.reason.password' | 'rtk.reason.mount' | 'rtk.reason.caster'

/**
 * The request for a caster's stream.
 *
 * @param source the caster
 * @returns the request
 */
export function ntripRequest(source: NtripSource): string {
  const { mount, user, password } = source
  const auth = Buffer.from(`${user}:${password}`).toString('base64')
  const path = encodeURI(mount.replace(/^\//u, ''))

  return [
    `GET /${path} HTTP/1.0`,
    'User-Agent: NTRIP GroundStation',
    'Accept: */*',
    ...user === '' ? [] : [`Authorization: Basic ${auth}`],
    '',
    '',
  ].join('\r\n')
}

/**
 * What a caster's first line says.
 *
 * @param line the line
 * @returns what it answered
 */
export function ntripAnswer(line: string): NtripAnswer {
  if (/^(?:ICY|HTTP\/\S+) 200/u.test(line)) {
    return 'ok'
  }
  if (line.includes(' 401')) {
    return 'rtk.reason.password'
  }

  return /SOURCETABLE|404/u.test(line) ? 'rtk.reason.mount' : 'rtk.reason.caster'
}

/**
 * An angle as NMEA has it: degrees and minutes.
 *
 * @param value the angle, in degrees
 * @param digits the digits of the degrees
 * @param signs the letters of the two halves
 * @returns the two fields
 */
function nmeaAngle(value: number, digits: number, signs: string): string {
  // In whole ten-thousandths of a minute, so that 59.99999 minutes do not become 60.
  const all = Math.round(Math.abs(value) * 600_000)
  const degrees = String(Math.floor(all / 600_000)).padStart(digits, '0')
  const minutes = ((all % 600_000) / 10_000).toFixed(4).padStart(7, '0')

  return `${degrees}${minutes},${signs[value < 0 ? 1 : 0]}`
}

/**
 * A position as a GGA sentence.
 *
 * @param at the position
 * @param at.lat its latitude
 * @param at.lon its longitude
 * @param at.alt its altitude (m)
 * @param now when
 * @returns the sentence
 */
export function ggaOf(at: { lat: number, lon: number, alt: number }, now: Date): string {
  const time = now.toISOString().slice(11, 19).replaceAll(':', '')
  const place = `${nmeaAngle(at.lat, 2, 'NS')},${nmeaAngle(at.lon, 3, 'EW')}`
  const body = `GPGGA,${time}.00,${place},1,10,1.0,${at.alt.toFixed(1)},M,0.0,M,,`
  const sum = [...body].reduce((x, c) => x ^ c.codePointAt(0)!, 0)

  return `$${body}*${sum.toString(16).toUpperCase().padStart(2, '0')}\r\n`
}
