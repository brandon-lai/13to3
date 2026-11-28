// Sound, all synthesised: engine roar, the triple sonic boom, the catch, the fireball.
// On the beach the sound arrives late; at 8.5 km that is about 25 seconds.

const SPEED_OF_SOUND = 343

export class FlightAudio {
  private ctx: AudioContext | null = null
  private master: GainNode | null = null
  private roarGain: GainNode | null = null
  private roarFilter: BiquadFilterNode | null = null
  private delay: DelayNode | null = null
  private noise: AudioBuffer | null = null
  muted = false

  /** Must be called from a user gesture. */
  start() {
    if (this.ctx) {
      void this.ctx.resume()
      return
    }
    const AC =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext
    if (!AC) return
    const ctx = new AC()
    this.ctx = ctx
    this.master = ctx.createGain()
    this.master.gain.value = this.muted ? 0 : 0.8
    this.master.connect(ctx.destination)
    this.delay = ctx.createDelay(40)
    this.delay.connect(this.master)
    // Brown noise: the low, ragged roar of methane engines.
    const len = ctx.sampleRate * 4
    const buf = ctx.createBuffer(1, len, ctx.sampleRate)
    const d = buf.getChannelData(0)
    let last = 0
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1
      last = (last + 0.02 * w) / 1.02
      d[i] = last * 3.5
    }
    this.noise = buf
    const src = ctx.createBufferSource()
    src.buffer = buf
    src.loop = true
    this.roarFilter = ctx.createBiquadFilter()
    this.roarFilter.type = "lowpass"
    this.roarFilter.frequency.value = 400
    this.roarGain = ctx.createGain()
    this.roarGain.gain.value = 0
    const crackle = ctx.createWaveShaper()
    crackle.curve = makeDrive(18)
    src
      .connect(this.roarFilter)
      .connect(crackle)
      .connect(this.roarGain)
      .connect(this.delay)
    src.start()
  }

  setMuted(m: boolean) {
    this.muted = m
    if (this.master && this.ctx)
      this.master.gain.setTargetAtTime(m ? 0 : 0.8, this.ctx.currentTime, 0.05)
  }

  /** thrust01: 0 to 1 of a full 13-engine burn. distance: listener to booster in metres. */
  update(
    thrust01: number,
    distance: number,
    onboard: boolean,
    airDensity01: number
  ) {
    const ctx = this.ctx
    if (!ctx || !this.roarGain || !this.roarFilter || !this.delay) return
    const now = ctx.currentTime
    const delay = onboard ? 0 : Math.min(38, distance / SPEED_OF_SOUND)
    this.delay.delayTime.setTargetAtTime(delay, now, 0.5)
    // Near vacuum carries no sound; distance softens and darkens it.
    const fall = onboard ? 1 : Math.min(1, 900 / Math.max(distance, 1))
    const air = Math.max(0.04, airDensity01)
    this.roarGain.gain.setTargetAtTime(
      0.55 * Math.sqrt(thrust01) * fall * air,
      now,
      0.08
    )
    this.roarFilter.frequency.setTargetAtTime(
      onboard ? 900 : 180 + 1400 * fall,
      now,
      0.2
    )
  }

  /** The booster drops through the speed of sound: a sharp triple boom, heard late. */
  boom(distance: number, onboard: boolean) {
    if (!this.ctx || !this.master || onboard) return
    const t0 = this.ctx.currentTime + Math.min(38, distance / SPEED_OF_SOUND)
    for (let k = 0; k < 3; k++) this.thump(t0 + k * 0.42, 0.9 - k * 0.15, 90)
  }

  clank() {
    if (!this.ctx || !this.master) return
    const ctx = this.ctx
    const t = ctx.currentTime
    for (const f of [180, 263, 341]) {
      const o = ctx.createOscillator()
      o.type = "triangle"
      o.frequency.value = f
      const g = ctx.createGain()
      g.gain.setValueAtTime(0.0001, t)
      g.gain.exponentialRampToValueAtTime(0.25, t + 0.01)
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.6)
      o.connect(g).connect(this.master)
      o.start(t)
      o.stop(t + 1.7)
    }
    this.thump(t, 0.5, 60)
  }

  explosion(distance: number, onboard: boolean) {
    if (!this.ctx || !this.master) return
    const t0 =
      this.ctx.currentTime +
      (onboard ? 0 : Math.min(38, distance / SPEED_OF_SOUND))
    this.thump(t0, 1.0, 40, 3.5)
  }

  private thump(t: number, gain: number, cutoff: number, length = 0.9) {
    const ctx = this.ctx
    if (!ctx || !this.master || !this.noise) return
    const src = ctx.createBufferSource()
    src.buffer = this.noise
    const f = ctx.createBiquadFilter()
    f.type = "lowpass"
    f.frequency.setValueAtTime(cutoff * 20, t)
    f.frequency.exponentialRampToValueAtTime(cutoff, t + length * 0.6)
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.0001, t)
    g.gain.exponentialRampToValueAtTime(gain, t + 0.008)
    g.gain.exponentialRampToValueAtTime(0.0001, t + length)
    src.connect(f).connect(g).connect(this.master)
    src.start(t, Math.random() * 2)
    src.stop(t + length + 0.1)
  }

  dispose() {
    void this.ctx?.close()
    this.ctx = null
  }
}

function makeDrive(k: number) {
  const n = 1024
  const curve = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1
    curve[i] = ((1 + k) * x) / (1 + k * Math.abs(x))
  }
  return curve
}
