// The updates of DroneCAN nodes: by a file, or by the firmware ArduPilot has for the node. They take long: how each went is told.
import type { ControlOutcome } from '@flight-deck/contract'
import type { CanNodes } from './canNodes'
import type { FirmwareSource } from './firmwareSource'
import { DONE, refusal } from './outcomes'

/** The updates. */
export class CanUpdates {
  /**
   * The updates.
   *
   * @param nodes the nodes
   * @param source ArduPilot's firmware
   * @param tell hears how an update went
   */
  constructor(
    private readonly nodes: Pick<CanNodes, 'nameOf' | 'replace'>,
    private readonly source: Pick<FirmwareSource, 'peripheral'>,
    private readonly tell: (outcome: ControlOutcome) => void,
  ) {}

  /**
   * Begins an update by a file.
   *
   * @param node the node
   * @param data the file
   * @returns that it begins
   */
  file(node: number, data: Uint8Array): ControlOutcome {
    void this.follow(() => this.nodes.replace(node, data))

    return DONE
  }

  /**
   * Begins an update by ArduPilot's firmware for the node.
   *
   * @param node the node
   * @returns that it begins
   */
  online(node: number): ControlOutcome {
    void this.follow(() => this.fetched(node))

    return DONE
  }

  /**
   * Fetches a node's firmware and gives it to the node.
   *
   * @param node the node
   * @returns how it went
   */
  private async fetched(node: number): Promise<ControlOutcome> {
    const name = this.nodes.nameOf(node)
    const data = await this.source.peripheral(name)

    return data === null ? refusal('can.reason.noFirmware', { name }) : this.nodes.replace(node, data)
  }

  /**
   * Does something and tells how it went.
   *
   * @param work what is done
   */
  private async follow(work: () => Promise<ControlOutcome>): Promise<void> {
    try {
      this.tell(await work())
    } catch (error) {
      this.tell(refusal('can.reason.failed', { why: String(error) }))
    }
  }
}
