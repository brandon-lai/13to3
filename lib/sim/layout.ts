// Mirror of sim/src/ffi.rs: the telemetry block, enums and engine layout. Change both together.

export const TEL_LEN = 240
export const ENGINE_BASE = 96
export const N_ENGINES = 33
export const N_GIMBALED = 13

export const T = {
  t: 0,
  phase: 1,
  outcome: 2,
  px: 3,
  py: 4,
  pz: 5,
  vx: 6,
  vy: 7,
  vz: 8,
  qw: 9,
  qx: 10,
  qy: 11,
  qz: 12,
  wx: 13,
  wy: 14,
  wz: 15,
  mass: 16,
  altitude: 17,
  speed: 18,
  mach: 19,
  dynamicPressure: 20,
  alpha: 21,
  heatFlux: 22,
  mainLox: 23,
  ch4: 24,
  headerLox: 25,
  settle: 26,
  hoverSeconds: 27,
  minTwrThree: 28,
  armAngle: 29,
  railZ: 30,
  load0: 31,
  load1: 32,
  committed: 33,
  commitOpen: 34,
  commitDeadline: 35,
  health: 36,
  decision: 37,
  decisionEngine: 38,
  decisionLeft: 39,
  diverted: 40,
  ringAttached: 41,
  fin0: 42,
  fin1: 43,
  fin2: 44,
  fin3: 45,
  cgZ: 46,
  windX: 47,
  windY: 48,
  windZ: 49,
  thrust: 50,
  vUp: 51,
  vHorizontal: 52,
  groundRange: 53,
  scoreTotal: 54,
  scoreCentering: 55,
  scoreContact: 56,
  scoreAttitude: 57,
  scoreFuel: 58,
  scoreLoad: 59,
  scoreMultiplier: 60,
  scoreBase: 61,
  scorePinOffset: 62,
  scoreContactSpeed: 63,
  scoreTilt: 64,
  scoreSpin: 65,
  scoreHover: 66,
  scorePeakLoad: 67,
  aimX: 68,
  aimY: 69,
  predX: 70,
  predY: 71,
  predZ: 72,
  finEffect: 73,
  fuelOut: 74,
  armsClosing: 75,
  armsClosed: 76,
  pinContact: 77,
  lostControl: 78,
  burning: 79,
  throttle: 80,
  assist: 81,
  condition: 82,
  heatPeak: 83,
  maxQ: 84,
  tilt: 85,
  ullage: 86,
  ignitionCheck: 87,
  axisCmdX: 88,
  axisCmdY: 89,
  axisCmdZ: 90,
  sensorDamaged: 91,
  towerDamagedAtStart: 92,
  dvGo: 93,
  sinceOutcome: 94,
  passedArms: 95,
  pinAx: 228,
  pinAy: 229,
  pinAz: 230,
  pinBx: 231,
  pinBy: 232,
  pinBz: 233,
  loxFraction: 234,
  ch4Fraction: 235,
  headerFraction: 236,
  failedEngines: 237,
  hold: 238,
  frozen: 239,
} as const

export const engineIndex = (i: number, field: 0 | 1 | 2 | 3) =>
  ENGINE_BASE + i * 4 + field

export enum Phase {
  Flip = 0,
  Boostback = 1,
  Coast = 2,
  Descent = 3,
  LandingBurn = 4,
  Final = 5,
  Caught = 6,
  Done = 7,
}

export enum Outcome {
  Flying = 0,
  Caught = 1,
  OceanDivert = 2,
  FuelOut = 3,
  HardLanding = 4,
  TowerStrike = 5,
  Miss = 6,
  LossOfControl = 7,
}

export enum Condition {
  Calm = 0,
  Typical = 1,
  Bad = 2,
  Daily = 3,
  Flight5 = 4,
}

export enum EngineState {
  Off = 0,
  Starting = 1,
  Running = 2,
  Stopping = 3,
  Failed = 4,
}

export enum EventKind {
  Phase = 1,
  EngineNoLight = 2,
  CommitOpen = 3,
  Committed = 4,
  Divert = 5,
  Decision = 6,
  DecisionTaken = 7,
  RingJettison = 8,
  MachOne = 9,
  PinContact = 10,
  ArmsClosing = 11,
  Outcome = 12,
  FuelOut = 13,
  SensorDamage = 14,
  EnginesShutdown = 15,
  LandingBurn = 16,
  ThreeEngines = 17,
}

/** Momentary buttons, as in sim/src/replay.rs. */
export const Button = {
  GO: 1,
  NOGO: 2,
  IGNITE: 4,
  THREE: 8,
  CUTOFF: 16,
  A: 32,
  B: 64,
  C: 128,
} as const

/** Commit health flags (sim::health). */
export const Health = { ENGINES: 1, FUEL: 2, TOWER: 4, HEAT: 8 } as const

export type SimEvent = { t: number; kind: EventKind; a: number; b: number }

export type Ring = "center" | "inner" | "outer"
export type EngineMount = { ring: Ring; x: number; y: number }

/** Nozzle layout in the body XY plane, matching vehicle::engine_layout. */
export function engineLayout(r: {
  center: number
  inner: number
  outer: number
}): EngineMount[] {
  const out: EngineMount[] = []
  const deg = Math.PI / 180
  for (let i = 0; i < 3; i++) {
    const a = (90 + 120 * i) * deg
    out.push({
      ring: "center",
      x: r.center * Math.cos(a),
      y: r.center * Math.sin(a),
    })
  }
  for (let i = 0; i < 10; i++) {
    const a = (18 + 36 * i) * deg
    out.push({
      ring: "inner",
      x: r.inner * Math.cos(a),
      y: r.inner * Math.sin(a),
    })
  }
  for (let i = 0; i < 20; i++) {
    const a = (9 + 18 * i) * deg
    out.push({
      ring: "outer",
      x: r.outer * Math.cos(a),
      y: r.outer * Math.sin(a),
    })
  }
  return out
}

/** Verify result block, as in ffi::verify. */
export type Verified = {
  outcome: Outcome
  total: number
  base: number
  multiplier: number
  centering: number
  contact: number
  attitude: number
  fuel: number
  load: number
  hash: string
  endTime: number
  sensorDamaged: boolean
  finished: boolean
}
