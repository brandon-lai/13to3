// Keyboard, gamepad and touch, folded into the flight computer's input and button presses.
// Keys follow the Kerbal convention where one exists: Shift and Ctrl throttle, Z for full
// throttle, WASD for attitude, Space to light engines.

import type { Input } from "@/lib/sim/core"
import { Button } from "@/lib/sim/layout"
import type { Assist } from "./run"

export type Action = "camera" | "warp" | "pause" | "mute" | "help"

export type KeyHint = {
  keys: string[]
  label: string
  button?: number
  action?: Action
}

export function keyHints(assist: Assist): KeyHint[] {
  const calls: KeyHint[] = [
    { keys: ["G"], label: "Tower GO", button: Button.GO },
    { keys: ["N"], label: "NO-GO, divert", button: Button.NOGO },
  ]
  const fly: KeyHint[] =
    assist === 0
      ? []
      : [
          { keys: ["Shift", "Ctrl"], label: "Throttle up, down" },
          { keys: ["Z"], label: "Full throttle" },
          {
            keys: ["Space"],
            label:
              assist === 2
                ? "Light the boostback or landing burn"
                : "Light the landing burn",
            button: Button.IGNITE,
          },
          { keys: ["3"], label: "Thirteen to three", button: Button.THREE },
          { keys: ["X"], label: "Cut off engines", button: Button.CUTOFF },
        ]
  const steer: KeyHint[] =
    assist === 1
      ? [
          {
            keys: ["←", "→", "↑", "↓"],
            label: "Move the aim point on the arms",
          },
        ]
      : assist === 2
        ? [{ keys: ["W", "A", "S", "D"], label: "Pitch and yaw" }]
        : []
  return [
    ...calls,
    ...fly,
    ...steer,
    { keys: ["C"], label: "Change camera", action: "camera" },
    { keys: ["T"], label: "Speed up the coast", action: "warp" },
    { keys: ["M"], label: "Sound on or off", action: "mute" },
    { keys: ["Esc"], label: "Pause", action: "pause" },
  ]
}

const PRESS_KEYS: Record<string, number> = {
  KeyG: Button.GO,
  KeyN: Button.NOGO,
  Space: Button.IGNITE,
  Digit3: Button.THREE,
  Numpad3: Button.THREE,
  KeyX: Button.CUTOFF,
  Digit1: Button.A,
  Numpad1: Button.A,
  Digit2: Button.B,
  Numpad2: Button.B,
}

const ACTION_KEYS: Record<string, Action> = {
  KeyC: "camera",
  KeyT: "warp",
  Escape: "pause",
  KeyP: "pause",
  KeyM: "mute",
  Slash: "help",
}

function typing(t: EventTarget | null) {
  return (
    t instanceof HTMLElement &&
    (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))
  )
}

export class Controls {
  input: Input = { throttle: 200, pitch: 0, yaw: 0, aimX: 0, aimY: 0 }
  enabled = true
  private held = new Set<string>()
  private padPrev: boolean[] = []
  private padThrottleActive = false
  private aimRepeat = 0
  // The last input reported to the flight. Anything that changes `input` (keys, the touch
  // lever, the aim pad) is picked up by the next update, wherever the change came from.
  private sent: Input | null = null
  onPress: (buttons: number) => void = () => {}
  onAction: (a: Action) => void = () => {}

  constructor(public assist: Assist) {}

  /** Sets the level and whether this flight takes input at all (replays and attract don't). */
  configure(assist: Assist, enabled: boolean) {
    this.assist = assist
    this.enabled = enabled
  }

  /** Off while a sheet is open: keys there belong to the sheet, not the booster. */
  setEnabled(enabled: boolean) {
    this.enabled = enabled
    if (!enabled) this.held.clear()
  }

  /** One step of the Level 1 aim point, as one press of an arrow key. */
  nudge(dir: "left" | "right" | "up" | "down") {
    const code = {
      left: "ArrowLeft",
      right: "ArrowRight",
      up: "ArrowUp",
      down: "ArrowDown",
    }[dir]
    this.nudgeAim(code)
  }

  /** Back to the starting stick: full throttle, centred. */
  resetInput() {
    this.input = { throttle: 200, pitch: 0, yaw: 0, aimX: 0, aimY: 0 }
  }

  attach(win: Window) {
    const down = (e: KeyboardEvent) => {
      if (!this.enabled || typing(e.target) || e.metaKey || e.altKey) return
      const press = PRESS_KEYS[e.code]
      const action = ACTION_KEYS[e.code]
      if (press !== undefined || action || this.isFlightKey(e.code))
        e.preventDefault()
      if (e.repeat) return
      this.held.add(e.code)
      if (press !== undefined) {
        // Flying buttons only exist at the levels that hand them over.
        const flyButton =
          press === Button.IGNITE ||
          press === Button.THREE ||
          press === Button.CUTOFF
        if (!flyButton || this.assist > 0) this.onPress(press)
      }
      if (action) this.onAction(action)
      if (e.code === "KeyZ" && this.assist > 0)
        this.input = { ...this.input, throttle: 200 }
      if (this.assist === 1 && e.code.startsWith("Arrow")) this.nudgeAim(e.code)
    }
    const up = (e: KeyboardEvent) => this.held.delete(e.code)
    const blur = () => this.held.clear()
    win.addEventListener("keydown", down)
    win.addEventListener("keyup", up)
    win.addEventListener("blur", blur)
    return () => {
      win.removeEventListener("keydown", down)
      win.removeEventListener("keyup", up)
      win.removeEventListener("blur", blur)
    }
  }

  private isFlightKey(code: string) {
    return (
      code.startsWith("Arrow") ||
      [
        "ShiftLeft",
        "ShiftRight",
        "ControlLeft",
        "ControlRight",
        "KeyW",
        "KeyA",
        "KeyS",
        "KeyD",
        "KeyZ",
      ].includes(code)
    )
  }

  private nudgeAim(code: string) {
    const step = 5
    const i = { ...this.input }
    if (code === "ArrowLeft") i.aimX = Math.max(-100, i.aimX - step)
    if (code === "ArrowRight") i.aimX = Math.min(100, i.aimX + step)
    if (code === "ArrowUp") i.aimY = Math.min(100, i.aimY + step)
    if (code === "ArrowDown") i.aimY = Math.max(-100, i.aimY - step)
    this.input = i
  }

  setThrottle(lever01: number) {
    this.input = {
      ...this.input,
      throttle: Math.round(Math.max(0, Math.min(1, lever01)) * 200),
    }
  }

  setAim(x: number, y: number) {
    this.input = {
      ...this.input,
      aimX: Math.round(Math.max(-100, Math.min(100, x))),
      aimY: Math.round(Math.max(-100, Math.min(100, y))),
    }
  }

  /** Integrates held keys and polls gamepads. Returns true when the input differs from the last one reported. */
  update(dt: number): boolean {
    if (!this.enabled) {
      // The pad's Start still works with a sheet open, so a couch player can resume.
      this.pollPadStart()
      return false
    }
    const i = { ...this.input }
    const h = this.held
    if (this.assist > 0) {
      const rate = 120 // lever steps per second: 0 to full in about 1.7 s
      if (h.has("ShiftLeft") || h.has("ShiftRight"))
        i.throttle = Math.min(200, i.throttle + rate * dt)
      if (h.has("ControlLeft") || h.has("ControlRight"))
        i.throttle = Math.max(0, i.throttle - rate * dt)
    }
    if (this.assist === 2) {
      i.pitch = (h.has("KeyW") ? 100 : 0) - (h.has("KeyS") ? 100 : 0)
      i.yaw = (h.has("KeyD") ? 100 : 0) - (h.has("KeyA") ? 100 : 0)
    }
    if (this.assist === 1) {
      this.aimRepeat += dt
      if (this.aimRepeat > 0.12) {
        this.aimRepeat = 0
        for (const code of ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"])
          if (h.has(code)) this.nudgeAim(code)
        i.aimX = this.input.aimX
        i.aimY = this.input.aimY
      }
    }
    this.pollGamepad(i)
    i.throttle = Math.round(i.throttle)
    this.input = i
    const s = this.sent
    const changed =
      !s ||
      i.throttle !== s.throttle ||
      i.pitch !== s.pitch ||
      i.yaw !== s.yaw ||
      i.aimX !== s.aimX ||
      i.aimY !== s.aimY
    if (changed) this.sent = { ...i }
    return changed
  }

  private pollPadStart() {
    const pads =
      typeof navigator !== "undefined" && navigator.getGamepads
        ? navigator.getGamepads()
        : []
    const pad = Array.from(pads).find((p) => p && p.connected)
    if (!pad) return
    const pressed = pad.buttons.map((b) => b.pressed)
    if (pressed[9] && !this.padPrev[9]) this.onAction("pause")
    this.padPrev = pressed
  }

  private pollGamepad(i: Input) {
    const pads =
      typeof navigator !== "undefined" && navigator.getGamepads
        ? navigator.getGamepads()
        : []
    const pad = Array.from(pads).find((p) => p && p.connected)
    if (!pad) return
    const pressed = pad.buttons.map((b) => b.pressed)
    const edge = (k: number) => pressed[k] && !this.padPrev[k]
    if (edge(0)) this.onPress(Button.GO | Button.A)
    if (edge(1)) this.onPress(Button.NOGO | Button.B)
    if (this.assist > 0) {
      if (edge(2)) this.onPress(Button.IGNITE)
      if (edge(3)) this.onPress(Button.THREE)
      if (edge(4)) this.onPress(Button.CUTOFF)
    }
    if (edge(5)) this.onAction("camera")
    if (edge(8)) this.onAction("warp")
    if (edge(9)) this.onAction("pause")
    this.padPrev = pressed
    const dead = (v: number) => (Math.abs(v) < 0.15 ? 0 : v)
    const lx = dead(pad.axes[0] ?? 0)
    const ly = dead(pad.axes[1] ?? 0)
    if (this.assist > 0) {
      const rt = pad.buttons[7]?.value ?? 0
      if (rt > 0.05) this.padThrottleActive = true
      if (this.padThrottleActive) i.throttle = rt * 200
    }
    if (this.assist === 1 && (lx || ly)) {
      i.aimX = Math.max(-100, Math.min(100, i.aimX + lx * 60 * (1 / 60)))
      i.aimY = Math.max(-100, Math.min(100, i.aimY - ly * 60 * (1 / 60)))
    }
    if (this.assist === 2) {
      if (lx || ly) {
        i.pitch = Math.round(-ly * 100)
        i.yaw = Math.round(lx * 100)
      }
    }
  }
}
