/// <reference lib="webworker" />
// The flight runs here, on its own clock, so the physics never stutters when the renderer
// does. The page sends inputs and button presses; the worker sends telemetry back.

import { Core, type Flight, type Input } from "@/lib/sim/core"
import {
  Button,
  EventKind,
  Phase,
  T,
  TEL_LEN,
  type SimEvent,
} from "@/lib/sim/layout"
import type { FromWorker, ToWorker } from "./protocol"

declare const self: DedicatedWorkerGlobalScope

let core: Core | null = null
let flight: Flight | null = null
let warp = 1
let paused = false
let ended = false
let replaying = false
// A replayed flight records no inputs of its own, so the log it was replayed from is the run.
let replayLog: Uint8Array | null = null
let autopilot = false
let last = 0
let carry = 0
let lastPost = 0
let lastPredict = 0
let pending: SimEvent[] = []
let timer: ReturnType<typeof setTimeout> | null = null
const tel = new Float64Array(TEL_LEN)

function post(msg: FromWorker, transfer: Transferable[] = []) {
  self.postMessage(msg, transfer)
}

async function start(msg: Extract<ToWorker, { type: "start" }>) {
  stop()
  try {
    core ??= await Core.fromUrl(msg.wasmUrl)
  } catch (e) {
    post({
      type: "error",
      message: e instanceof Error ? e.message : "The flight core did not load.",
    })
    return
  }
  flight = core.create({
    seed: msg.spec.seed,
    condition: msg.spec.condition,
    assist: msg.spec.assist,
  })
  replaying = !!msg.replay
  replayLog = msg.replay ?? null
  autopilot = !!msg.autopilot && !replaying
  if (msg.replay && !flight.replay(msg.replay)) {
    post({
      type: "error",
      message: "That replay link is damaged and can't be played.",
    })
    return
  }
  if (msg.input && !replaying) flight.setInput(msg.input)
  ended = false
  warp = 1
  paused = false
  carry = 0
  pending = []
  // Attract mode jumps ahead quickly, then plays in real time.
  if (msg.startAt) {
    while (!ended) {
      flight.telemetry(tel)
      if (tel[T.t] >= msg.startAt) break
      ended = flight.run(250)
      autoCall(flight.newEvents())
    }
  }
  post({ type: "ready", version: core.version })
  last = performance.now()
  loop()
}

function autoCall(evs: SimEvent[]) {
  if (autopilot && flight && evs.some((e) => e.kind === EventKind.CommitOpen))
    flight.press(Button.GO)
}

function stop() {
  if (timer) clearTimeout(timer)
  timer = null
  flight?.free()
  flight = null
}

function loop() {
  timer = setTimeout(loop, 1000 / 120)
  if (!flight) return
  const now = performance.now()
  const dt = Math.min(now - last, 100)
  last = now
  if (!paused && !ended) {
    const ms = dt * warp + carry
    const whole = Math.floor(ms)
    carry = ms - whole
    // Big warps run in chunks so events and auto-slowdowns land on time.
    let left = whole
    while (left > 0 && !ended) {
      const step = Math.min(left, 250)
      ended = flight.run(step)
      left -= step
      const evs = flight.newEvents()
      if (evs.length) pending.push(...evs)
      autoCall(evs)
      if (
        warp > 1 &&
        evs.some(
          (e) =>
            e.kind === EventKind.Phase &&
            (e.a === Phase.Descent || e.a === Phase.LandingBurn)
        )
      ) {
        // Entry: hand the clock back to real time.
        warp = 1
        carry = 0
        break
      }
    }
  }
  if (now - lastPost >= 1000 / 60 || ended) {
    lastPost = now
    const out = flight.telemetry(new Float64Array(TEL_LEN))
    let header: Float64Array | undefined
    let path: Float64Array | undefined
    if (now - lastPredict >= 100 && !paused) {
      lastPredict = now
      const p = flight.predict()
      header = p.header
      path = p.path
    }
    const transfer: Transferable[] = [out.buffer]
    if (header) transfer.push(header.buffer)
    if (path) transfer.push(path.buffer)
    post(
      { type: "frame", tel: out, events: pending, header, path, warp },
      transfer
    )
    pending = []
  }
  if (ended) {
    const finalTel = flight.telemetry(new Float64Array(TEL_LEN))
    post({
      type: "ended",
      log: replaying && replayLog ? replayLog : flight.log(),
      hash: flight.hash(),
      tel: finalTel,
    })
    if (timer) clearTimeout(timer)
    timer = null
  }
}

self.onmessage = (e: MessageEvent<ToWorker>) => {
  const m = e.data
  switch (m.type) {
    case "start":
      void start(m)
      break
    case "input":
      if (flight && !replaying) flight.setInput(m.input as Input)
      break
    case "press":
      // A paused flight takes no calls; the pause sheet is in front of it.
      if (flight && !replaying && !paused) flight.press(m.buttons)
      break
    case "warp":
      warp = Math.max(0, Math.min(m.warp, 50))
      break
    case "pause":
      paused = m.paused
      last = performance.now()
      break
    case "stop":
      stop()
      break
  }
}
