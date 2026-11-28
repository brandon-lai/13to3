// Builds the OKLCH ramps for DESIGN.md and globals.css and measures every text pair.
// Run: node scripts/design/palette.mjs
import { clampChroma, formatHex, wcagContrast, inGamut } from "culori"

const ramp = (h, steps) =>
  Object.fromEntries(
    Object.entries(steps).map(([k, [l, c]]) => {
      const col = clampChroma({ mode: "oklch", l, c, h }, "oklch", "rgb")
      return [k, col]
    }),
  )

// Blue-hour neutral: the sky over the Gulf before sunrise. One hue, tinted throughout.
const dusk = ramp(258, {
  50: [0.97, 0.006], 100: [0.935, 0.009], 200: [0.875, 0.012], 300: [0.8, 0.016], 400: [0.715, 0.02],
  500: [0.6, 0.024], 600: [0.48, 0.028], 700: [0.37, 0.03], 800: [0.28, 0.03], 850: [0.235, 0.029],
  900: [0.198, 0.027], 950: [0.162, 0.024],
})
// Dawn: the first light on the horizon and the lit engine.
const dawn = ramp(66, {
  200: [0.92, 0.06], 300: [0.885, 0.095], 400: [0.84, 0.125], 500: [0.79, 0.145], 600: [0.72, 0.15],
  700: [0.62, 0.14], 800: [0.48, 0.105], 900: [0.33, 0.065],
})
// Status: the predicted path is green inside the catch box and red outside it.
const sea = ramp(158, { 300: [0.86, 0.12], 400: [0.79, 0.15], 600: [0.62, 0.14], 900: [0.31, 0.06] })
const flare = ramp(24, { 300: [0.82, 0.1], 400: [0.73, 0.16], 600: [0.6, 0.19], 900: [0.3, 0.08] })

const fmt = (c) => `oklch(${c.l.toFixed(3)} ${c.c.toFixed(3)} ${Math.round(c.h ?? 0)})`
for (const [name, r] of Object.entries({ dusk, dawn, sea, flare })) {
  console.log(`\n${name}`)
  for (const [k, c] of Object.entries(r)) console.log(`  --${name}-${k}: ${fmt(c)};  /* ${formatHex(c)} ${inGamut("rgb")(c) ? "" : "OUT"} */`)
}

const pairs = [
  ["body text on page", dusk[100], dusk[950], 4.5],
  ["body text on panel", dusk[100], dusk[900], 4.5],
  ["muted text on page", dusk[400], dusk[950], 4.5],
  ["muted text on panel", dusk[400], dusk[900], 4.5],
  ["muted text on raised hover", dusk[400], dusk[850], 4.5],
  ["subtle text on panel", dusk[500], dusk[900], 3],
  ["accent text on page", dawn[400], dusk[950], 4.5],
  ["accent text on panel", dawn[400], dusk[900], 4.5],
  ["ink on accent fill", dusk[950], dawn[500], 4.5],
  ["ink on accent hover", dusk[950], dawn[400], 4.5],
  ["go text on panel", sea[400], dusk[900], 4.5],
  ["no-go text on panel", flare[400], dusk[900], 4.5],
  ["ink on go fill", dusk[950], sea[400], 4.5],
  ["ink on no-go fill", dusk[950], flare[400], 4.5],
  ["input edge on panel", dusk[600], dusk[900], 3],
  ["divider on page", dusk[700], dusk[950], 1.3],
  ["focus ring on page", dawn[400], dusk[950], 3],
  ["text on dawn tint", dawn[200], dawn[900], 4.5],
]
console.log("\ncontrast")
for (const [label, fg, bg, need] of pairs) {
  const r = wcagContrast(fg, bg)
  console.log(`  ${r >= need ? "ok  " : "FAIL"} ${r.toFixed(2)}:1  (needs ${need})  ${label}`)
}
