// Messages between the page and the simulation worker.
import type { Input } from "@/lib/sim/core"
import type { SimEvent } from "@/lib/sim/layout"
import type { RunSpec } from "./run"

export type StartMessage = {
  type: "start"
  spec: RunSpec
  wasmUrl: string
  /** Replay this input log instead of taking live input. */
  replay?: Uint8Array
  /** Fast-forward to this mission time before playing in real time (attract mode). */
  startAt?: number
  /** Initial live input, so the throttle lever starts where the HUD shows it. */
  input?: Input
  /** Attract mode: the worker makes the tower GO call itself. */
  autopilot?: boolean
}

export type ToWorker =
  | StartMessage
  | { type: "input"; input: Input }
  | { type: "press"; buttons: number }
  | { type: "warp"; warp: number }
  | { type: "pause"; paused: boolean }
  | { type: "stop" }

export type FrameMessage = {
  type: "frame"
  tel: Float64Array
  events: SimEvent[]
  /** Guidance-computer prediction, refreshed about ten times a second. */
  header?: Float64Array
  path?: Float64Array
  warp: number
}

export type FromWorker =
  | { type: "ready"; version: number }
  | FrameMessage
  | { type: "ended"; log: Uint8Array; hash: string; tel: Float64Array }
  | { type: "error"; message: string }

/** Prediction header layout (ffi::hud_prediction). */
export const PH = {
  count: 0,
  endX: 1,
  endY: 2,
  endZ: 3,
  inBox: 4,
  fuelMargin: 5,
  stopIfLit: 6,
  mode: 7,
} as const
