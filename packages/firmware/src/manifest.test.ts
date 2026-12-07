import { expect, it } from 'vitest'
import { compareVersions, readManifest, releasesOf } from './manifest'

/**
 * An entry of the manifest.
 *
 * @param type its release type
 * @param version its version
 * @param more what differs
 * @returns the entry
 */
function entry(type: string, version: string, more: object = {}): object {
  return {
    'format': 'apj', 'vehicletype': 'Copter', 'mav-type': 'Copter', 'mav-firmware-version': version, 'board_id': 140,
    'mav-firmware-version-type': type, 'platform': 'CubeOrange', 'url': `${type}/${version}`, 'USBID': ['0x2DAE/0x1016'], ...more,
  }
}

const MANIFEST = JSON.stringify({
  firmware: [
    entry('DEV', '4.8.0'),
    entry('STABLE-4.6.3', '4.6.3'),
    entry('STABLE-4.10.0', '4.10.0'),
    entry('OFFICIAL', '4.10.0'),
    entry('BETA', '4.11.0'),
    entry('STABLE-4.3.8', '4.3.8'),
    entry('STABLE-4.6.3', '4.6.3', { format: 'hex' }),
    entry('STABLE-4.6.3', '4.6.3', { 'mav-type': 'HELICOPTER' }),
    entry('STABLE-4.6.3', '4.6.3', { vehicletype: 'AP_Periph' }),
  ],
})

it('offers the builds for a board: stable ones first, the newest first, each once', () => {
  const offered = releasesOf(readManifest(MANIFEST), 'CubeOrange', 'Copter')
  expect(offered.map(b => b.url)).toEqual(['OFFICIAL/4.10.0', 'STABLE-4.6.3/4.6.3', 'BETA/4.11.0', 'DEV/4.8.0'])
  expect(offered[0]).toMatchObject({ channel: 'stable', official: true, usb: ['2dae:1016'], boardId: 140 })
})

it('tells the helicopters from the copters, and leaves out what cannot be written', () => {
  const builds = readManifest(MANIFEST)
  expect(releasesOf(builds, 'CubeOrange', 'Heli')).toHaveLength(1)
  expect(releasesOf(builds, 'CubeOrange', 'AP_Periph')).toHaveLength(1)
  expect(builds).toHaveLength(7)
})

it('compares versions by their numbers', () => {
  expect(compareVersions('4.10.0', '4.9.9')).toBeGreaterThan(0)
  expect(compareVersions('4.4.0', '4.4')).toBe(0)
})

it('refuses what is no manifest', () => {
  expect(() => readManifest('{}')).toThrow('manifest')
})
