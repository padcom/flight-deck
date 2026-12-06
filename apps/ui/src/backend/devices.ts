// The devices that are connected by themselves, as the UI has them: the CubeID's update, the PX4Flow's pictures; and the scripts.
import type { ControlOutcome, CubeIdState, FlowImage, ToolPort } from '@flight-deck/contract'
import { type ShallowRef, shallowRef } from 'vue'
import type { ToolClient } from './toolStores'

/** Something that is started at a port, and stopped. */
export interface PortTool {
  /** The port. */
  port: ShallowRef<ToolPort>
  /** Starts it. */
  start(): Promise<ControlOutcome>
  /** Stops it. */
  stop(): Promise<ControlOutcome>
}

/** The devices. */
export interface DeviceStores {
  /** The CubeID's update. */
  cubeid: PortTool & { state: ShallowRef<CubeIdState> }
  /** The PX4Flow's pictures: whether they come, and the last. */
  flow: PortTool & { on: ShallowRef<boolean>, image: ShallowRef<FlowImage | null> }
  /** Stops the vehicle's scripts, and starts them again when asked. */
  stopScripts(restart: boolean): Promise<ControlOutcome>
}

/**
 * The devices over a backend client.
 *
 * @param client the client
 * @param offs takes what stops following it
 * @returns the stores
 */
export function createDeviceStores(client: ToolClient, offs: (() => void)[]): DeviceStores {
  const state = shallowRef<CubeIdState>({ phase: 'idle', progress: 0 })
  const on = shallowRef(false)
  const image = shallowRef<FlowImage | null>(null)
  const [cube, flow] = [shallowRef({ path: '', baud: 57_600 }), shallowRef({ path: '', baud: 115_200 })]
  offs.push(
    client.on('cubeid.state', now => {
      state.value = now
    }),
    client.on('flow.state', now => {
      on.value = now.on
    }),
    client.on('flow.image', now => {
      image.value = now
    }),
  )

  return {
    cubeid: {
      port: cube, state, start: () => client.request('cubeid.start', cube.value), stop: () => client.request('cubeid.stop'),
    },
    flow: {
      port: flow, on, image, start: () => client.request('flow.start', flow.value), stop: () => client.request('flow.stop'),
    },
    stopScripts: restart => client.request('scripting.stop', { restart }),
  }
}
