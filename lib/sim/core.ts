// A thin wrapper around sim.wasm. The browser worker and the leaderboard server load the same
// binary, so a run flown in a browser re-flies identically on the server.

import {
  Condition,
  EventKind,
  N_ENGINES,
  TEL_LEN,
  type SimEvent,
  type Verified,
} from "./layout"

type Exports = {
  memory: WebAssembly.Memory
  version(): number
  alloc(len: number): number
  dealloc(ptr: number, len: number): void
  sim_new(
    seedLo: number,
    seedHi: number,
    condition: number,
    assist: number,
    towerDamaged: number
  ): number
  sim_free(h: number): void
  sim_set_input(
    h: number,
    throttle: number,
    pitch: number,
    yaw: number,
    aimX: number,
    aimY: number
  ): void
  sim_press(h: number, buttons: number): void
  sim_run(h: number, ticks: number): number
  sim_telemetry(h: number): number
  sim_events(h: number, from: number): number
  sim_events_ptr(h: number): number
  sim_log_len(h: number): number
  sim_log_ptr(h: number): number
  sim_replay(h: number, ptr: number, len: number): number
  sim_hash_lo(h: number): number
  sim_hash_hi(h: number): number
  sim_predict(h: number): number
  sim_path_ptr(h: number): number
  verify(
    seedLo: number,
    seedHi: number,
    condition: number,
    assist: number,
    towerDamaged: number,
    ptr: number,
    len: number
  ): number
}

export type RunConfig = {
  seed: number
  condition: Condition
  assist: 0 | 1 | 2
  towerDamaged?: boolean
}

export type Input = {
  throttle: number
  pitch: number
  yaw: number
  aimX: number
  aimY: number
}

export class Core {
  private constructor(private x: Exports) {}

  static async fromBytes(bytes: BufferSource): Promise<Core> {
    const { instance } = await WebAssembly.instantiate(bytes, {})
    return new Core(instance.exports as unknown as Exports)
  }

  static async fromUrl(url: string): Promise<Core> {
    const res = await fetch(url)
    if (!res.ok)
      throw new Error(`could not load the flight core (${res.status})`)
    return Core.fromBytes(await res.arrayBuffer())
  }

  get version() {
    return this.x.version()
  }

  create(cfg: RunConfig): Flight {
    const h = this.x.sim_new(
      cfg.seed >>> 0,
      Math.floor(cfg.seed / 2 ** 32) >>> 0,
      cfg.condition,
      cfg.assist,
      cfg.towerDamaged ? 1 : 0
    )
    return new Flight(this.x, h)
  }

  /** Re-flies a submitted input log from its seed and returns what really happened. */
  verify(cfg: RunConfig, log: Uint8Array): Verified {
    const ptr = this.copyIn(log)
    const out = this.x.verify(
      cfg.seed >>> 0,
      Math.floor(cfg.seed / 2 ** 32) >>> 0,
      cfg.condition,
      cfg.assist,
      cfg.towerDamaged ? 1 : 0,
      ptr,
      log.length
    )
    this.x.dealloc(ptr, Math.max(log.length, 1))
    const v = new Float64Array(this.x.memory.buffer, out, 14)
    return {
      outcome: v[0],
      total: v[1],
      base: v[2],
      multiplier: v[3],
      centering: v[4],
      contact: v[5],
      attitude: v[6],
      fuel: v[7],
      load: v[8],
      hash: hashHex(v[9], v[10]),
      endTime: v[11],
      sensorDamaged: v[12] === 1,
      finished: v[13] === 1,
    }
  }

  private copyIn(bytes: Uint8Array): number {
    const ptr = this.x.alloc(Math.max(bytes.length, 1))
    new Uint8Array(this.x.memory.buffer, ptr, bytes.length).set(bytes)
    return ptr
  }

  /** @internal */
  exports() {
    return this.x
  }
}

export class Flight {
  private eventCursor = 0
  constructor(
    private x: Exports,
    readonly handle: number
  ) {}

  setInput(i: Input) {
    this.x.sim_set_input(
      this.handle,
      i.throttle,
      i.pitch,
      i.yaw,
      i.aimX,
      i.aimY
    )
  }

  press(buttons: number) {
    this.x.sim_press(this.handle, buttons)
  }

  /** Advances `ms` milliseconds of flight; returns true once the run has ended. */
  run(ms: number): boolean {
    return this.x.sim_run(this.handle, ms) === 1
  }

  /** A fresh copy of the telemetry block. */
  telemetry(into: Float64Array = new Float64Array(TEL_LEN)): Float64Array {
    const ptr = this.x.sim_telemetry(this.handle)
    into.set(new Float64Array(this.x.memory.buffer, ptr, TEL_LEN))
    return into
  }

  /** Events since the last call. */
  newEvents(): SimEvent[] {
    const n = this.x.sim_events(this.handle, this.eventCursor)
    const ptr = this.x.sim_events_ptr(this.handle)
    const v = new Float64Array(this.x.memory.buffer, ptr, n * 4)
    const out: SimEvent[] = []
    for (let i = 0; i < n; i++)
      out.push({
        t: v[i * 4],
        kind: v[i * 4 + 1] as EventKind,
        a: v[i * 4 + 2],
        b: v[i * 4 + 3],
      })
    this.eventCursor += n
    return out
  }

  /** The input log so far, encoded for replay and submission. */
  log(): Uint8Array {
    const n = this.x.sim_log_len(this.handle)
    const ptr = this.x.sim_log_ptr(this.handle)
    return new Uint8Array(this.x.memory.buffer, ptr, n).slice()
  }

  /** Switches a fresh flight to replaying a log. */
  replay(log: Uint8Array): boolean {
    const ptr = this.x.alloc(Math.max(log.length, 1))
    new Uint8Array(this.x.memory.buffer, ptr, log.length).set(log)
    const ok = this.x.sim_replay(this.handle, ptr, log.length) === 1
    this.x.dealloc(ptr, Math.max(log.length, 1))
    return ok
  }

  hash(): string {
    return hashHex(
      this.x.sim_hash_lo(this.handle),
      this.x.sim_hash_hi(this.handle)
    )
  }

  /** Guidance-computer prediction: path points (x, y, z triples) and header values. */
  predict(): { header: Float64Array; path: Float64Array } {
    const n = this.x.sim_predict(this.handle)
    const ptr = this.x.sim_path_ptr(this.handle)
    const all = new Float64Array(this.x.memory.buffer, ptr, 8 + n * 3)
    return { header: all.slice(0, 8), path: all.slice(8) }
  }

  free() {
    this.x.sim_free(this.handle)
  }
}

export function hashHex(lo: number, hi: number): string {
  return (
    (hi >>> 0).toString(16).padStart(8, "0") +
    (lo >>> 0).toString(16).padStart(8, "0")
  )
}

export { N_ENGINES }
