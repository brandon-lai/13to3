// The auto-cut: picks cameras the way a webcast director would, phase by phase, holding
// each shot long enough to read.
import type { CameraMode } from "@/lib/render/world"
import { Outcome, Phase, T } from "@/lib/sim/layout"

export class Director {
  private mode: CameraMode = "chase"
  private since = 0
  private landingCut = 0
  private fresh = true

  reset() {
    this.mode = "chase"
    this.since = 0
    this.landingCut = 0
    this.fresh = true
  }

  pick(tel: Float64Array, dt: number): CameraMode {
    this.since += dt
    const phase = tel[T.phase] as Phase
    const alt = tel[T.altitude]
    const outcome = tel[T.outcome] as Outcome
    let want: CameraMode = this.mode
    let hold = 5
    if (outcome !== Outcome.Flying) {
      want =
        outcome === Outcome.Caught
          ? tel[T.sinceOutcome] < 6
            ? "tower"
            : "long"
          : alt < 400
            ? "long"
            : "chase"
      hold = 2
    } else if (phase <= Phase.Coast) {
      want = "chase"
    } else if (phase === Phase.Descent) {
      want = alt > 14000 ? "chase" : "long"
    } else if (phase === Phase.LandingBurn) {
      this.landingCut += dt
      want = this.landingCut < 4 ? "engine" : "long"
      hold = 3
    } else if (phase === Phase.Final) {
      want = alt > 250 ? "tower" : alt > 140 ? "chase" : "tower"
      hold = 4
    } else {
      want = "tower"
    }
    // The first shot of a flight opens on the right camera; after that, shots are held.
    if (want !== this.mode && (this.since >= hold || this.fresh)) {
      this.mode = want
      this.since = 0
    }
    if (tel[T.t] > 0) this.fresh = false
    return this.mode
  }
}
