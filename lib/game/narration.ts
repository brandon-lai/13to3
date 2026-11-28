// Words for the flight: phase names, call-loop captions and how each run ends.
import {
  EventKind,
  Health,
  Outcome,
  Phase,
  type SimEvent,
} from "@/lib/sim/layout"

export const PHASE_NAME: Record<Phase, string> = {
  [Phase.Flip]: "Flip",
  [Phase.Boostback]: "Boostback burn",
  [Phase.Coast]: "Coast",
  [Phase.Descent]: "Entry and descent",
  [Phase.LandingBurn]: "Landing burn",
  [Phase.Final]: "On three engines",
  [Phase.Caught]: "In the arms",
  [Phase.Done]: "Flight over",
}

export function eventCaption(e: SimEvent): string | null {
  switch (e.kind) {
    case EventKind.CommitOpen:
      return "Tower: GO or NO-GO for catch"
    case EventKind.Committed:
      return "Tower is GO for catch"
    case EventKind.Divert:
      return "Diverting to the Gulf"
    case EventKind.RingJettison:
      return "Hot-stage ring released"
    case EventKind.MachOne:
      return "Subsonic"
    case EventKind.LandingBurn:
      return "Landing burn startup"
    case EventKind.ThreeEngines:
      return "Thirteen to three"
    case EventKind.ArmsClosing:
      return "Arms closing"
    case EventKind.PinContact:
      return "Contact"
    case EventKind.EngineNoLight:
      return `Engine ${e.a + 1} did not light`
    case EventKind.FuelOut:
      return "Propellant depleted"
    case EventKind.SensorDamage:
      return "Arm load sensor damaged"
    case EventKind.EnginesShutdown:
      return "Engines shut down"
    case EventKind.Decision:
      return "Centre engine out: your call"
    default:
      return null
  }
}

export function healthReasons(health: number): string[] {
  const out: string[] = []
  if (health & Health.ENGINES) out.push("too many engines out")
  if (health & Health.FUEL)
    out.push("not enough propellant to finish the boostback and land")
  if (health & Health.TOWER)
    out.push("the tower is damaged from the last catch")
  if (health & Health.HEAT) out.push("the engine bay overheated on entry")
  return out
}

export const OUTCOME: Record<Outcome, { title: string; line: string }> = {
  [Outcome.Flying]: { title: "Flying", line: "" },
  [Outcome.Caught]: {
    title: "Caught",
    line: "The pins are on the rails and the booster is hanging in the arms.",
  },
  [Outcome.OceanDivert]: {
    title: "Diverted to the Gulf",
    line: "No catch today. The booster went to sea, which is what the divert is for.",
  },
  [Outcome.FuelOut]: {
    title: "Out of propellant",
    line: "The engines starved before the booster was in the arms.",
  },
  [Outcome.HardLanding]: {
    title: "Hard landing",
    line: "Contact was too fast or too far off the rails for the arms to take.",
  },
  [Outcome.TowerStrike]: {
    title: "Tower strike",
    line: "The booster hit the tower or the launch mount. This is the outcome the divert exists to prevent.",
  },
  [Outcome.Miss]: {
    title: "Missed the arms",
    line: "The pins missed the rails and the booster dropped past them.",
  },
  [Outcome.LossOfControl]: {
    title: "Loss of control",
    line: "Too much tilt or spin to recover.",
  },
}

/** Why a divert happened, from the events the flight emitted. */
export function divertReason(events: SimEvent[], health: number): string {
  const d = events.find((e) => e.kind === EventKind.Divert)
  if (!d) return OUTCOME[Outcome.OceanDivert].line
  if (d.a === 2) return "You called NO-GO, so the booster went to the Gulf."
  if (d.a === 1)
    return "A low-propellant alarm ended the boostback, as on Flight 15."
  const reasons = healthReasons(health)
  if (reasons.length) return `The tower could not be GO: ${reasons.join(", ")}.`
  return "Boostback ended without a GO call, so the booster diverted on its own, as the real one does."
}

export function fmtTime(t: number) {
  const s = Math.max(0, Math.floor(t))
  const m = Math.floor(s / 60)
  return `T+${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`
}
