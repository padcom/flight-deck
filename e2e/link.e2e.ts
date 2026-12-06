// Real links in the built app: the serial ports listed by the backend's native binding (serialport, in Electron's utility
// process), and UDP both ways against a vehicle in this test that sends MAVLink heartbeats.
import { type Socket, createSocket } from 'node:dgram'
import { fileURLToPath } from 'node:url'
import { type Page, _electron as electron, expect, test } from '@playwright/test'

const DESKTOP = fileURLToPath(new URL('../apps/desktop', import.meta.url))

/** HEARTBEAT's CRC extra (MAVLink's common.xml). */
const HEARTBEAT_CRC_EXTRA = 50

/**
 * MAVLink's checksum (CRC-16/MCRF4XX) of some bytes.
 *
 * @param bytes the bytes
 * @returns the checksum
 */
function crc(bytes: number[]): number {
  let sum = 0xFF_FF
  for (const byte of bytes) {
    let tmp = (byte ^ sum) & 0xFF
    tmp = (tmp ^ (tmp << 4)) & 0xFF
    sum = ((sum >> 8) ^ (tmp << 8) ^ (tmp << 3) ^ (tmp >> 4)) & 0xFF_FF
  }

  return sum
}

/**
 * A MAVLink 1 HEARTBEAT from a quadcopter running ArduPilot, system 1.
 *
 * @param seq its sequence number
 * @returns the packet
 */
function heartbeat(seq: number): Buffer {
  // custom_mode (uint32), type (QUADROTOR), autopilot (ARDUPILOTMEGA), base_mode, system_status (STANDBY), version.
  const payload = [0, 0, 0, 0, 2, 3, 0x51, 3, 3]
  const header = [payload.length, seq & 0xFF, 1, 1, 0]
  const sum = crc([...header, ...payload, HEARTBEAT_CRC_EXTRA])

  return Buffer.from([0xFE, ...header, ...payload, sum & 0xFF, sum >> 8])
}

/**
 * A UDP socket bound on this computer.
 *
 * @param port its port (0: any)
 * @returns the socket
 */
async function udp(port = 0): Promise<Socket> {
  const socket = createSocket('udp4')
  await new Promise<void>(resolve => {
    socket.bind(port, '127.0.0.1', resolve)
  })

  return socket
}

/**
 * Opens the connect dialog and fills it: the kind by its index in the list, the port, and the host when given.
 *
 * @param window the window
 * @param kind the kind's index (0 simulator, 1 serial, 2 UDP, 3 UDP out, 4 TCP)
 * @param port the port
 * @param host the host (none: the dialog's own)
 */
async function connectWith(window: Page, kind: number, port: number, host?: string): Promise<void> {
  await expect(window.getByTestId('link-state')).toHaveText('Not connected')
  await window.locator('[data-command-button="link.connect.ask"]').click()
  await window.locator('[data-arg="kind"] select').selectOption(String(kind))
  await window.locator('[data-arg="port"] input').fill(String(port))

  if (host !== undefined) {
    await window.locator('[data-arg="host"] input').fill(host)
  }
  await window.locator('dialog [data-answer="yes"]').click()
}

test('lists the serial ports from the palette, through the backend\'s native binding', async () => {
  const app = await electron.launch({ args: [DESKTOP] })
  try {
    const window = await app.firstWindow()
    await expect(window.getByTestId('link-state')).toHaveText('Not connected')
    await window.keyboard.press('Control+K')
    await window.getByRole('combobox').fill('list serial ports')
    await window.keyboard.press('Enter')
    await expect(window.locator('.kit-toast').last()).toContainText(/^(?:Serial ports: .+|No serial ports found\..*)$/u)
  } finally {
    await app.close()
  }
})

test('listens for a vehicle on UDP, on every interface by default', async () => {
  const app = await electron.launch({ args: [DESKTOP] })
  const vehicle = await udp()
  let seq = 0
  const timer = setInterval(() => vehicle.send(heartbeat(seq++), 14_561, '127.0.0.1'), 100)
  try {
    const window = await app.firstWindow()
    await connectWith(window, 2, 14_561)
    await expect(window.getByTestId('link-state')).toHaveText('Connected to UDP 0.0.0.0:14561, vehicle 1')
  } finally {
    clearInterval(timer)
    vehicle.close()
    await app.close()
  }
})

test('sends first over UDP to a vehicle that waits for a ground station', async () => {
  const app = await electron.launch({ args: [DESKTOP] })
  const vehicle = await udp()
  let seq = 0

  vehicle.on('message', (_data, from) => vehicle.send(heartbeat(seq++), from.port, from.address))

  try {
    const window = await app.firstWindow()
    await connectWith(window, 3, vehicle.address().port, '127.0.0.1')
    await expect(window.getByTestId('link-state'))
      .toHaveText(`Connected to UDP → 127.0.0.1:${vehicle.address().port}, vehicle 1`)
  } finally {
    vehicle.close()
    await app.close()
  }
})
