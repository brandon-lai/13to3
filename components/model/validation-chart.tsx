// Sim against webcast: speed and altitude over the return, Flight 5. Static SVG.
import data from "@/data/validation.json"

type V = {
  webcast: {
    samples: [number, number, number][]
    events: { t: number; label: string }[]
  }
  sim: {
    samples: [number, number, number][]
    events: Record<string, number | undefined>
  }
  crossings: [number, number, number | null][]
}
const d = data as unknown as V

const W = 960
const PAD = { l: 64, r: 20, t: 18, b: 34 }
const PH = 220
const GAP = 46
const T0 = 160
const T1 = 425

const sx = (t: number) => PAD.l + ((t - T0) / (T1 - T0)) * (W - PAD.l - PAD.r)

function path(points: [number, number][], sy: (v: number) => number) {
  return points
    .map(
      ([t, v], i) => `${i ? "L" : "M"}${sx(t).toFixed(1)} ${sy(v).toFixed(1)}`
    )
    .join("")
}

export function ValidationChart({ compact = false }: { compact?: boolean }) {
  const web = d.webcast.samples.filter((s) => s[0] >= T0 && s[0] <= T1)
  const sim = d.sim.samples.filter((s) => s[0] >= T0 && s[0] <= T1)
  const vMax = 6000
  const hMax = 100
  const top1 = PAD.t
  const top2 = PAD.t + PH + GAP
  const sy1 = (v: number) => top1 + PH - (v / vMax) * PH
  const sy2 = (h: number) => top2 + PH - (h / hMax) * PH
  const H = top2 + PH + PAD.b
  // The readout truncates: a reading of 45 km means somewhere in [45, 46).
  const band = web.filter((s) => s[2] >= 0)
  const upper = band.map(
    ([t, , km]) => [t, Math.min(hMax, km + 1)] as [number, number]
  )
  const lower = band.map(([t, , km]) => [t, km] as [number, number]).reverse()
  const bandPath =
    path(upper, sy2) +
    lower
      .map(([t, v]) => `L${sx(t).toFixed(1)} ${sy2(v).toFixed(1)}`)
      .join("") +
    "Z"
  const ticks = [180, 220, 260, 300, 340, 380, 420]
  const evs = d.webcast.events.filter((e) => e.t >= T0)
  return (
    <figure className="flex flex-col gap-4">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-auto w-full"
        role="img"
        aria-labelledby="vc-title vc-desc"
      >
        <title id="vc-title">
          Speed and altitude, this sim against the Flight 5 webcast
        </title>
        <desc id="vc-desc">
          {`From stage separation to the catch the sim's autopilot run tracks the webcast readouts. On the way down it crosses each kilometre from 30 km to 1 km within ${validationFacts.maxGap.toFixed(1)} seconds of the real booster.`}
        </desc>
        {[top1, top2].map((y) => (
          <g key={y}>
            <rect
              x={PAD.l}
              y={y}
              width={W - PAD.l - PAD.r}
              height={PH}
              className="fill-well"
            />
            {ticks.map((t) => (
              <line
                key={t}
                x1={sx(t)}
                x2={sx(t)}
                y1={y}
                y2={y + PH}
                className="stroke-border"
                strokeWidth={1}
              />
            ))}
          </g>
        ))}
        {[0, 2000, 4000, 6000].map((v) => (
          <g key={v}>
            <line
              x1={PAD.l}
              x2={W - PAD.r}
              y1={sy1(v)}
              y2={sy1(v)}
              className="stroke-border"
              strokeWidth={1}
            />
            <text
              x={PAD.l - 8}
              y={sy1(v) + 4}
              textAnchor="end"
              className="readout fill-muted-foreground text-[13px]"
            >
              {v.toLocaleString("en-US")}
            </text>
          </g>
        ))}
        {[0, 25, 50, 75, 100].map((v) => (
          <g key={v}>
            <line
              x1={PAD.l}
              x2={W - PAD.r}
              y1={sy2(v)}
              y2={sy2(v)}
              className="stroke-border"
              strokeWidth={1}
            />
            <text
              x={PAD.l - 8}
              y={sy2(v) + 4}
              textAnchor="end"
              className="readout fill-muted-foreground text-[13px]"
            >
              {v}
            </text>
          </g>
        ))}
        <text
          x={PAD.l}
          y={top1 - 5}
          className="fill-muted-foreground text-[13px]"
        >
          Speed, km/h
        </text>
        <text
          x={PAD.l}
          y={top2 - 7}
          className="fill-muted-foreground text-[13px]"
        >
          Altitude, km
        </text>
        {ticks.map((t) => (
          <text
            key={t}
            x={sx(t)}
            y={top2 + PH + 22}
            textAnchor="middle"
            className="readout fill-muted-foreground text-[13px]"
          >
            T+{t}
          </text>
        ))}
        {!compact &&
          evs.map((e) => (
            <line
              key={e.label}
              x1={sx(e.t)}
              x2={sx(e.t)}
              y1={top1}
              y2={top2 + PH}
              className="stroke-muted-foreground"
              strokeWidth={1}
              strokeDasharray="3 4"
            />
          ))}
        <path d={bandPath} className="fill-chart-2" opacity={0.28} />
        <path
          d={path(
            web.map((s) => [s[0], s[1]]),
            sy1
          )}
          className="fill-none stroke-chart-2"
          strokeWidth={2}
        />
        <path
          d={path(
            sim.map((s) => [s[0], s[1]]),
            sy1
          )}
          className="fill-none stroke-chart-1"
          strokeWidth={2.5}
        />
        <path
          d={path(
            sim.map((s) => [s[0], s[2]]),
            sy2
          )}
          className="fill-none stroke-chart-1"
          strokeWidth={2.5}
        />
      </svg>
      <figcaption className="flex flex-wrap gap-x-6 gap-y-2 text-[15px] text-muted-foreground">
        <span className="flex items-center gap-2">
          <span
            className="inline-block h-0.5 w-6 bg-chart-2"
            aria-hidden="true"
          />
          Webcast readout, Flight 5; altitude as the band its truncated readout
          allows
        </span>
        <span className="flex items-center gap-2">
          <span
            className="inline-block h-1 w-6 bg-chart-1"
            aria-hidden="true"
          />
          This sim, flown by its autopilot on Flight 5&apos;s morning winds
        </span>
      </figcaption>
    </figure>
  )
}

const gaps = d.crossings
  .filter((c) => c[2] !== null)
  .map((c) => Math.abs((c[2] as number) - c[1]))

export const validationFacts = {
  boostbackStart: d.sim.events.boostbackStart ?? 0,
  boostbackEnd: d.sim.events.boostbackEnd ?? 0,
  landingBurn: d.sim.events.landingBurn ?? 0,
  threeEngines: d.sim.events.threeEngines ?? 0,
  shutdown: d.sim.events.shutdown ?? 0,
  crossings: d.crossings,
  maxGap: Math.max(...gaps),
  webcastEvents: d.webcast.events,
}
