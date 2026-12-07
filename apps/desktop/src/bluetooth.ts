// Bluetooth LE: the page asks for a device, and it is the page that has the user choose one of those that are found.

/** A device. */
export interface Device {
  /** The system's id of it. */
  deviceId: string
  /** Its name. */
  deviceName: string
}

/** Answers the page: with a device's id, or '' for none. */
type Answer = (deviceId: string) => void

/** The choice of a device. */
export class DeviceChoice {
  private answer: Answer | null = null

  /**
   * The choice.
   *
   * @param tell tells the page which devices there are
   */
  constructor(private readonly tell: (devices: { id: string, name: string }[]) => void) {}

  /**
   * Devices were found: the page is told.
   *
   * @param devices all of them
   * @param answer what answers it
   */
  found(devices: readonly Device[], answer: Answer): void {
    this.answer = answer
    this.tell(devices.map(({ deviceId, deviceName }) => ({ id: deviceId, name: deviceName })))
  }

  /**
   * The user chose.
   *
   * @param id the device's id, as the page says ('' for none)
   */
  choose(id: unknown): void {
    if (typeof id === 'string') {
      this.answer?.(id)
      this.answer = null
    }
  }
}
