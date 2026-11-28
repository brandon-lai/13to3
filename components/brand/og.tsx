// Shared pieces for generated images (Satori). Satori reads hex, not oklch, so these are the
// design tokens converted by culori; scripts/design/icon.mjs uses the same conversion.
import { NOZZLES } from "@/components/brand/engine-diagram"

export const HEX = {
  bg: "#070e18",
  card: "#0e1622",
  strong: "#f3f5f9",
  muted: "#9ba4b0",
  unlit: "#364050",
  lit: "#f9a648",
}

/** The engine diagram as plain SVG; `lit` is how many engines, from the centre out, are lit. */
export function Nozzles({
  size,
  lit,
  plate = false,
}: {
  size: number
  lit: number
  plate?: boolean
}) {
  const view = 4.95
  return (
    <svg
      width={size}
      height={size}
      viewBox={`${-view} ${-view} ${view * 2} ${view * 2}`}
      aria-hidden="true"
    >
      {plate && <circle cx={0} cy={0} r={view} fill={HEX.bg} />}
      {NOZZLES.map((m, i) => (
        <circle
          key={i}
          cx={m.x}
          cy={-m.y}
          r={0.55}
          fill={i < lit ? HEX.lit : HEX.unlit}
        />
      ))}
    </svg>
  )
}
