// Links over Bluetooth LE: the UI, which alone can, is connected to the device, and its bytes come and go through it.
import type { ControlOutcome, Events, LinkTarget } from '@flight-deck/contract'
import { type ByteStream, Channel } from '@flight-deck/mavlink'

/** Tells the UI. */
type Tell = <K extends 'ble.write' | 'ble.close'>(event: K, what: Events[K]) => void

/** A link's bytes. */
class BleStream implements ByteStream {
  private readonly heard = new Channel<Uint8Array>()

  /**
   * The bytes of a connection of the UI's.
   *
   * @param id the connection
   * @param tell tells the UI
   */
  constructor(readonly id: number, private readonly tell: Tell) {}

  /**
   * Takes what the device sent.
   *
   * @param data the bytes; null when there will be no more
   */
  take(data: Uint8Array | null): void {
    if (data === null) {
      this.heard.close()
    } else {
      this.heard.send(data)
    }
  }

  /** @inheritdoc */
  read(): Promise<Uint8Array | null> {
    return this.heard.receive()
  }

  /** @inheritdoc */
  write(data: Uint8Array): Promise<void> {
    this.tell('ble.write', { id: this.id, data })

    return Promise.resolve()
  }

  /** @inheritdoc */
  close(): void {
    if (!this.heard.isClosed) {
      this.heard.close()
      this.tell('ble.close', { id: this.id })
    }
  }
}

/** The links over Bluetooth LE. */
export class Ble {
  private stream: BleStream | null = null

  /**
   * The links.
   *
   * @param tell tells the UI
   */
  constructor(private readonly tell: Tell) {}

  /**
   * Opens a link over a connection of the UI's.
   *
   * @param target the connection
   * @returns its bytes
   */
  open(target: Extract<LinkTarget, { kind: 'ble' }>): Promise<ByteStream> {
    this.stream = new BleStream(target.id, this.tell)

    return Promise.resolve(this.stream)
  }

  /**
   * Takes what a device sent.
   *
   * @param id the connection
   * @param data the bytes; null when there will be no more
   * @returns that it was taken
   */
  heard(id: number, data: Uint8Array | null): ControlOutcome {
    if (this.stream?.id === id) {
      this.stream.take(data)
    }

    return { ok: true }
  }
}
