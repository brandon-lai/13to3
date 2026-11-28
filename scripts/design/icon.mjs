// Writes app/icon.svg: the engine diagram with only the centre three lit, the last moment of
// the switch. Colours come from the dusk-950, dusk-700 and dawn-500 tokens in app/globals.css.
// Run: node scripts/design/icon.mjs
import { readFileSync, writeFileSync } from "node:fs"

import { formatHex } from "culori"

const css = readFileSync(new URL("../../app/globals.css", import.meta.url), "utf8")
const token = (name) => {
  const m = css.match(new RegExp(`${name}:\\s*(oklch\\([^)]*\\))`))
  if (!m) throw new Error(`no ${name} in app/globals.css`)
  return formatHex(m[1])
}
const bg = token("--dusk-950")
const unlit = token("--dusk-700")
const lit = token("--dawn-500")

// Ring radii in metres, as in sim/model/params.json; angles as in lib/sim/layout.ts.
const rings = [
  { r: 0.95, n: 3, start: 90 },
  { r: 2.65, n: 10, start: 18 },
  { r: 3.95, n: 20, start: 9 },
]
const S = 64 / 10.4 // 64-unit viewBox across the 10.4 m disc
const c = (v) => (32 + v * S).toFixed(2)
const dots = []
let i = 0
for (const ring of rings) {
  for (let k = 0; k < ring.n; k++, i++) {
    const a = ((ring.start + (360 / ring.n) * k) * Math.PI) / 180
    dots.push(`<circle cx="${c(ring.r * Math.cos(a))}" cy="${c(-ring.r * Math.sin(a))}" r="${(0.55 * S).toFixed(2)}" fill="${i < 3 ? lit : unlit}"/>`)
  }
}
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="${bg}"/>${dots.join("")}</svg>\n`
writeFileSync(new URL("../../app/icon.svg", import.meta.url), svg)
console.log(`app/icon.svg: ${svg.length} bytes, lit ${lit}, unlit ${unlit}, bg ${bg}`)
