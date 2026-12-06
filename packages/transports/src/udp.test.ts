import { expect, it } from 'vitest'
import { Heartbeat, MavLinkConnection, MavType } from '@flight-deck/mavlink'
import { UdpStream, bind } from './udp'

it('work over UDP', async () => {
  const a = await bind(0)
  const b = await bind(0)
  // b learns its peer from a's first datagram.
  const sender = new MavLinkConnection(new UdpStream(a, b.address().port))
  const receiver = new MavLinkConnection(new UdpStream(b))
  const h = new Heartbeat()
  h.type = MavType.FIXED_WING
  await sender.send(h)
  let got = 'nothing'
  for await (const r of receiver.messages()) {
    if (r.message instanceof Heartbeat) {
      got = `type ${r.message.type}`
      break
    }
  }
  sender.close()
  receiver.close()
  expect(got).toBe('type 1')
})

it('answers whoever sent the first datagram, and drops writes while it has no peer', async () => {
  const listener = new UdpStream(await bind(0))
  const talker = new UdpStream(await bind(0), listener.socket.address().port)
  // Nobody has spoken to the listener yet: this goes nowhere.
  await listener.write(Uint8Array.of(9))
  await talker.write(Uint8Array.of(1, 2, 3))
  expect([...(await listener.read())!]).toEqual([1, 2, 3])
  expect(listener.peerPort).toBe(talker.socket.address().port)
  await listener.write(Uint8Array.of(4, 5))
  expect([...(await talker.read())!]).toEqual([4, 5])
  talker.close()
  listener.close()
  // A closed stream reads null, and closing twice is fine.
  expect(await listener.read()).toBeNull()
  listener.close()
})
