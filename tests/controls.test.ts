import { describe, expect, it } from "vitest"

import { Controls } from "@/lib/game/controls"

describe("controls report every input change to the flight", () => {
  it("picks up the touch lever and the aim pad, which change input outside update()", () => {
    const c = new Controls(1)
    expect(c.update(0.016)).toBe(true) // the starting stick
    expect(c.update(0.016)).toBe(false)
    c.setThrottle(0.5)
    expect(c.update(0.016)).toBe(true)
    expect(c.input.throttle).toBe(100)
    c.nudge("right")
    expect(c.update(0.016)).toBe(true)
    expect(c.input.aimX).toBeGreaterThan(0)
    expect(c.update(0.016)).toBe(false)
  })

  it("takes nothing while disabled, and forgets held keys", () => {
    const c = new Controls(1)
    c.update(0.016)
    c.setEnabled(false)
    c.setThrottle(0)
    expect(c.update(0.016)).toBe(false)
    c.setEnabled(true)
    expect(c.update(0.016)).toBe(true)
  })
})
