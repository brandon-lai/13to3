"use client"
// The broadcast graphics over the flight: the telemetry strip along the bottom, the guidance
// computer's readouts, the call prompts and the cues for whatever the player flies.

import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Gauge as GaugeIcon,
  Pause,
  Volume2,
  VolumeX,
} from "lucide-react"
import Link from "next/link"
import { useEffect, useState, useSyncExternalStore } from "react"

import {
  EngineDiagram,
  EngineMark,
  type EngineView,
} from "@/components/brand/engine-diagram"
import { Button } from "@/components/ui/button"
import { Kbd } from "@/components/ui/kbd"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import type { Controls } from "@/lib/game/controls"
import { PHASE_NAME, fmtTime, healthReasons } from "@/lib/game/narration"
import { PH } from "@/lib/game/protocol"
import { conditionName, ASSISTS, type RunSpec } from "@/lib/game/run"
import { CAMERA_MODES, type CameraMode } from "@/lib/render/world"
import {
  Button as B,
  ENGINE_BASE,
  EngineState,
  EventKind,
  N_ENGINES,
  Outcome,
  Phase,
  T,
} from "@/lib/sim/layout"
import { cn } from "@/lib/utils"

import type { FlightMode } from "./flight-app"

export type Caption = { id: string; text: string; at: number; kind: EventKind }

type Props = {
  mode: FlightMode
  spec: RunSpec
  tel: Float64Array
  header: Float64Array | null
  captions: Caption[]
  camera: CameraMode | "auto"
  activeCamera: CameraMode
  warp: number
  muted: boolean
  onPress: (b: number) => void
  onCamera: (c: CameraMode | "auto") => void
  onWarp: () => void
  onMute: () => void
  onPause: () => void
  /** Reopens the end-of-flight card once it has been closed. */
  onResults?: () => void
  controls: Controls | null
}

const nf0 = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 })
const nf1 = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
})

function engines(tel: Float64Array): EngineView[] {
  const out: EngineView[] = []
  for (let i = 0; i < N_ENGINES; i++)
    out.push({
      state: tel[ENGINE_BASE + i * 4] as EngineState,
      level: tel[ENGINE_BASE + i * 4 + 1],
    })
  return out
}

export function FlightHud(p: Props) {
  const { tel, mode } = p
  const phase = tel[T.phase] as Phase
  const outcome = tel[T.outcome] as Outcome
  const flying = outcome === Outcome.Flying
  // Below desktop widths the guidance readouts sit behind a toggle instead of beside the scene.
  const [guidance, setGuidance] = useState(false)
  // A call takes the screen: on phones, opening one folds the readouts away.
  const callOpen =
    (tel[T.commitOpen] === 1 &&
      tel[T.committed] === 0 &&
      tel[T.diverted] === 0) ||
    tel[T.decision] === 2
  const [lastCall, setLastCall] = useState(callOpen)
  if (callOpen !== lastCall) {
    setLastCall(callOpen)
    if (callOpen) setGuidance(false)
  }
  const touchColumn = mode === "fly" && flying && p.spec.assist > 0
  // The switch from thirteen to three, large and in the eye line while it matters.
  const switching =
    mode !== "attract" &&
    flying &&
    (phase === Phase.LandingBurn || phase === Phase.Final)
  return (
    <div
      // Three rows, so the top bar, the scene's overlays and the strip can never cover each other.
      className="pointer-events-none absolute inset-0 grid grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)_auto]"
      aria-label="Flight readouts"
      data-phase={phase}
      data-outcome={outcome}
    >
      {mode !== "attract" ? (
        <TopBar
          {...p}
          guidance={flying ? guidance : undefined}
          onGuidance={() => setGuidance((g) => !g)}
        />
      ) : (
        <div />
      )}
      <div className="relative min-h-0">
        {/*
          One column: the readouts (when open) at the top, the captions and prompts at the bottom.
          They share the row in flow, so on a short phone it scrolls rather than stacking one
          over the other. Wider screens put the captions and prompts side by side.
        */}
        <div className="absolute inset-0 flex flex-col gap-3 overflow-y-auto overscroll-contain px-3 pb-3 sm:px-5">
          {mode !== "attract" && flying && (
            <GuidancePanel {...p} open={guidance} />
          )}
          <div className="mt-auto flex flex-col items-stretch gap-3 sm:flex-row sm:items-end sm:justify-between sm:gap-4">
            <div className="flex min-w-0 flex-col items-start gap-3">
              {switching && (
                <EngineDiagram
                  engines={engines(tel)}
                  size={104}
                  className="hidden rounded-full bg-card p-1.5 shadow-border sm:block"
                />
              )}
              <Captions captions={p.captions} />
            </div>
            {mode !== "attract" && (
              <div
                className={cn(
                  "flex flex-col items-stretch gap-3 sm:items-end",
                  // On touch, Levels 1 and 2 keep the throttle lever's column clear at the right.
                  touchColumn && "pointer-coarse:pe-[6.5rem]",
                  // At desktop widths the readouts stand at the right; the call sits beside
                  // them, never under them, however short the window.
                  mode === "fly" && flying && "lg:pointer-fine:pe-[16.25rem]"
                )}
              >
                {mode === "fly" && flying && <Prompts {...p} phase={phase} />}
              </div>
            )}
          </div>
        </div>
        {touchColumn && (
          <TouchControls
            controls={p.controls}
            assist={p.spec.assist}
            onPress={p.onPress}
            phase={phase}
          />
        )}
      </div>
      <TelemetryStrip
        tel={tel}
        header={p.header}
        compact={mode === "attract"}
      />
    </div>
  )
}

/** The guidance computer's verdict on the predicted path, in words as well as colour. */
function pathStatus(header: Float64Array | null): {
  short: string
  long: string
  tone: "go" | "no-go" | "muted"
} {
  if (!header) return { short: "Solving", long: "Solving", tone: "muted" }
  if (header[PH.inBox] === 1)
    return { short: "In the box", long: "In the catch box", tone: "go" }
  const off = Math.hypot(header[PH.endX], header[PH.endY])
  if (header[PH.mode] === 0) {
    const d =
      off >= 1000 ? `${nf0.format(off / 1000)} km` : `${nf0.format(off)} m`
    const dl =
      off >= 1000 ? `${nf1.format(off / 1000)} km` : `${nf0.format(off)} m`
    return { short: `${d} out`, long: `${dl} from the tower`, tone: "no-go" }
  }
  return {
    short: `${nf0.format(off)} m off`,
    long: `${nf0.format(off)} m off the arms`,
    tone: "no-go",
  }
}

const TONE = {
  go: "text-go",
  "no-go": "text-no-go",
  muted: "text-muted-foreground",
} as const

function TopBar({
  spec,
  mode,
  camera,
  onCamera,
  muted,
  onMute,
  onPause,
  warp,
  onWarp,
  tel,
  header,
  guidance,
  onGuidance,
  onResults,
}: Props & { guidance?: boolean; onGuidance: () => void }) {
  const status = pathStatus(header)
  const phase = tel[T.phase] as Phase
  const canWarp =
    mode !== "fly" ? phase < Phase.LandingBurn : phase === Phase.Coast
  return (
    <div className="pointer-events-auto flex flex-wrap items-start justify-between gap-3 p-3 sm:p-5">
      <div className="flex items-center gap-3 rounded-lg bg-card py-1.5 pr-3.5 pl-2 shadow-border">
        <Link
          href="/"
          className="flex items-center gap-2 rounded-sm text-body-sm font-semibold text-strong"
        >
          <EngineMark size={28} label="Thirteen to Three, home" />
          <span className="hidden sm:inline">Thirteen to Three</span>
        </Link>
        <span className="text-sm text-muted-foreground">
          {conditionName(spec.condition)},{" "}
          {ASSISTS[spec.assist].name.toLowerCase()}
          {mode === "replay" ? ", replay" : ""}
        </span>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2">
        {onResults && (
          <Button id="flight-results" size="sm" onClick={onResults}>
            Flight results
          </Button>
        )}
        {canWarp && (
          <Button variant="secondary" size="sm" onClick={onWarp}>
            {warp > 1 ? "Back to real time" : "Speed up the coast"}
            <Kbd>T</Kbd>
          </Button>
        )}
        <ToggleGroup
          value={[camera]}
          onValueChange={(v: string[]) =>
            v[0] && onCamera(v[0] as CameraMode | "auto")
          }
          className="hidden rounded-lg bg-card p-1 shadow-border md:flex"
          aria-label="Camera"
        >
          <ToggleGroupItem value="auto" size="sm">
            Auto
          </ToggleGroupItem>
          {CAMERA_MODES.map((c) => (
            <ToggleGroupItem key={c.id} value={c.id} size="sm">
              {c.name}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <Button
          variant="secondary"
          size="sm"
          className="md:hidden"
          onClick={() => onCamera(nextCamera(camera))}
        >
          Camera:{" "}
          {camera === "auto"
            ? "auto"
            : CAMERA_MODES.find((c) => c.id === camera)?.name.toLowerCase()}
        </Button>
        {guidance !== undefined && (
          // Phones and tablets: the readouts' toggle doubles as the path's verdict, so it is
          // always on screen in words.
          <Button
            variant="secondary"
            size="sm"
            className="lg:hidden"
            onClick={onGuidance}
            aria-expanded={guidance}
            aria-controls="guidance-panel"
          >
            <GaugeIcon absoluteStrokeWidth strokeWidth={1.75} />
            <span className={cn("readout", TONE[status.tone])}>
              {status.short}
            </span>
            <span className="sr-only">, guidance readouts</span>
          </Button>
        )}
        <Button
          variant="secondary"
          size="icon-sm"
          onClick={onMute}
          aria-label="Sound"
          aria-pressed={!muted}
        >
          {muted ? (
            <VolumeX absoluteStrokeWidth strokeWidth={1.75} />
          ) : (
            <Volume2 absoluteStrokeWidth strokeWidth={1.75} />
          )}
        </Button>
        {mode === "fly" && (tel[T.outcome] as Outcome) === Outcome.Flying && (
          <Button
            variant="secondary"
            size="icon-sm"
            onClick={onPause}
            aria-label="Pause"
          >
            <Pause absoluteStrokeWidth strokeWidth={1.75} />
          </Button>
        )}
      </div>
    </div>
  )
}

function nextCamera(c: CameraMode | "auto"): CameraMode | "auto" {
  const order: (CameraMode | "auto")[] = [
    "auto",
    "chase",
    "engine",
    "tower",
    "long",
  ]
  return order[(order.indexOf(c) + 1) % order.length]
}

function Captions({ captions }: { captions: Caption[] }) {
  const [now, setNow] = useState(() => performance.now())
  useEffect(() => {
    const id = window.setInterval(() => setNow(performance.now()), 500)
    return () => window.clearInterval(id)
  }, [])
  const live = captions.filter((c) => now - c.at < 5000).slice(-2)
  return (
    <div className="flex min-w-0 flex-col gap-1.5" aria-hidden="true">
      {live.map((c) => (
        <p
          key={c.id}
          className="w-fit animate-in rounded-sm bg-card px-3 py-1.5 text-body-sm font-medium text-strong shadow-border fade-in-0 motion-safe:slide-in-from-bottom-1"
        >
          {c.text}
        </p>
      ))}
    </div>
  )
}

/** The tower call, the engine-out decision, and cues for what the player has to do next. */
function Prompts({
  tel,
  header,
  spec,
  onPress,
  phase,
  warp,
}: Props & { phase: Phase }) {
  const touch = useSyncExternalStore(subscribeCoarse, isCoarse, () => false)
  const commitOpen =
    tel[T.commitOpen] === 1 && tel[T.committed] === 0 && tel[T.diverted] === 0
  const decision = tel[T.decision] === 2
  const health = tel[T.health]
  const t = tel[T.t]
  const items: React.ReactNode[] = []
  if (commitOpen) {
    const left = tel[T.commitDeadline] - t
    const reasons = healthReasons(health)
    items.push(
      <div
        key="call"
        role="group"
        aria-labelledby="call-title"
        className="pointer-events-auto w-full max-w-[26rem] rounded-2xl bg-card p-4 shadow-float"
      >
        <h2 id="call-title" className="text-lg font-bold">
          Tower: GO or <span className="whitespace-nowrap">NO-GO</span> for
          catch?
        </h2>
        <p className="mt-1 text-body-sm text-muted-foreground">
          {reasons.length
            ? `The tower can't be GO: ${reasons.join(", ")}.`
            : "Booster and tower are healthy. Without a GO before the boostback ends, the booster diverts to the Gulf."}
          {spec.assist === 0 && left > 0 && left < 120
            ? ` Boostback ends in about ${nf0.format(left)} s.`
            : ""}
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button
            variant="go"
            size="lg"
            className="grow font-bold"
            onClick={() => onPress(B.GO)}
            disabled={reasons.length > 0}
          >
            TOWER GO <Kbd className="bg-go-hover text-on-go">G</Kbd>
          </Button>
          <Button
            variant="no-go"
            size="lg"
            className="grow font-bold"
            onClick={() => onPress(B.NOGO)}
          >
            NO-GO <Kbd className="bg-no-go-hover text-on-no-go">N</Kbd>
          </Button>
        </div>
      </div>
    )
  }
  if (decision) {
    const eng = tel[T.decisionEngine] + 1
    const left = tel[T.decisionLeft]
    items.push(
      <div
        key="decision"
        role="group"
        aria-labelledby="decision-title"
        className="pointer-events-auto w-full max-w-[26rem] rounded-2xl bg-card p-4 shadow-float"
      >
        <h2 id="decision-title" className="text-lg font-bold">
          Centre engine {eng} didn&apos;t light
        </h2>
        <p className="mt-1 text-body-sm text-muted-foreground">
          Keep an inner engine running in its place, or finish on two. If you
          don&apos;t choose, the flight computer swaps in an inner engine in{" "}
          {nf0.format(Math.ceil(left))} s.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button size="lg" className="grow" onClick={() => onPress(B.A)}>
            Swap in an inner engine{" "}
            <Kbd className="bg-primary-hover text-primary-foreground">1</Kbd>
          </Button>
          <Button
            variant="secondary"
            size="lg"
            className="grow"
            onClick={() => onPress(B.B)}
          >
            Fly on two <Kbd>2</Kbd>
          </Button>
        </div>
      </div>
    )
  }
  // One thing at a time: while a call is open, the call is all there is.
  const cue =
    commitOpen || decision
      ? null
      : flyingCue(tel, header, spec.assist, phase, warp, touch)
  if (cue) {
    items.push(
      <p
        key="cue"
        className="w-fit max-w-[26rem] rounded-lg bg-card px-3.5 py-2 text-body-sm text-strong shadow-border"
      >
        {cue}
      </p>
    )
  }
  return (
    <>
      <div className="sr-only" role="status">
        {commitOpen
          ? "Tower GO or NO-GO call is open. Press G for GO, N for NO-GO."
          : decision
            ? "A centre engine didn't light. Press 1 to swap in an inner engine, 2 to fly on two."
            : ""}
      </div>
      {items}
    </>
  )
}

const COARSE = "(pointer: coarse)"
const isCoarse = () => window.matchMedia(COARSE).matches
function subscribeCoarse(cb: () => void) {
  const m = window.matchMedia(COARSE)
  m.addEventListener("change", cb)
  return () => m.removeEventListener("change", cb)
}

/** What to do next, in words. Key names are left out on touchscreens, which have buttons instead. */
function flyingCue(
  tel: Float64Array,
  header: Float64Array | null,
  assist: number,
  phase: Phase,
  warp: number,
  touch: boolean
): string | null {
  const key = (k: string) => (touch ? "" : ` (${k})`)
  if (phase === Phase.Coast && warp <= 1)
    return touch
      ? "Long coast to entry. Speed it up from the top bar; it drops back to real time at entry."
      : "Long coast to entry. Press T to speed it up; it drops back to real time at entry."
  if (assist === 0) return null
  const h = header
  if (phase === Phase.Boostback && h && h[PH.mode] === 0) {
    const ex = h[PH.endX]
    const ey = h[PH.endY]
    const d = Math.hypot(ex, ey)
    const where =
      d < 400
        ? "on the tower"
        : ex > 0
          ? `${nf1.format(d / 1000)} km short, over the Gulf`
          : `${nf1.format(d / 1000)} km long, inland`
    return `Burn home: impact point ${where}. Cut off${key("X")} when it reaches the tower.`
  }
  if (phase === Phase.Descent && h) {
    const stop = h[PH.stopIfLit]
    if (Number.isFinite(stop) && tel[T.altitude] < 9000) {
      if (stop < 40) return `Light the landing burn now${key("Space")}`
      return `Lit now, it would stop ${nf0.format(stop)} m above the arms. Light it${key("Space")} when that reaches zero.`
    }
    return assist === 2
      ? "Steer for the tower with pitch and yaw. Grid fins do the work in thick air."
      : "The grid fins steer you in. Get ready to light the landing burn."
  }
  if (phase === Phase.LandingBurn) {
    const v = tel[T.speed]
    if (v < 75)
      return `Thirteen to three now${key("3")}: ${nf0.format(v * 3.6)} km/h`
    return `Thirteen engines braking. Switch to three${key("3")} at about 220 km/h; now ${nf0.format(v * 3.6)} km/h.`
  }
  if (phase === Phase.Final) {
    if (assist === 1)
      return `Throttle for a slow, centred touchdown. Aim point ${nf1.format(tel[T.aimX])} m east, ${nf1.format(tel[T.aimY])} m north${touch ? "." : " (arrow keys)."}`
    return "Throttle and attitude are yours. Hold it upright and slow into the arms."
  }
  return null
}

function GuidancePanel({
  tel,
  header,
  spec,
  mode,
  open,
}: Props & { open: boolean }) {
  const h = header
  const status = pathStatus(h)
  const margin = h ? h[PH.fuelMargin] : NaN
  const phase = tel[T.phase] as Phase
  const canHover = tel[T.minTwrThree] < 1
  const showLever =
    spec.assist > 0 && phase !== Phase.Coast && phase !== Phase.Descent
  return (
    <aside
      id="guidance-panel"
      aria-label="Guidance computer"
      className={cn(
        // In flow below desktop; at desktop widths it stands beside the scene, at the right for
        // a mouse and at the left on a touchscreen, where the throttle column takes the right.
        "pointer-events-none w-60 shrink-0 flex-col gap-px overflow-hidden rounded-lg bg-border shadow-float max-lg:pointer-events-auto lg:absolute lg:top-0 lg:flex lg:pointer-coarse:start-5 lg:pointer-fine:end-5",
        // On a phone at Levels 1 and 2 the throttle column owns the right edge.
        mode === "fly" &&
          spec.assist > 0 &&
          "max-lg:pointer-coarse:max-w-[calc(100%-6.5rem)]",
        open ? "flex" : "hidden"
      )}
    >
      <Readout label="Predicted rest point">
        <span className={TONE[status.tone]}>{status.long}</span>
      </Readout>
      <Readout label="Fuel margin">
        {Number.isFinite(margin) ? (
          <>
            <span
              className={cn(
                "readout text-2xl font-semibold",
                margin < 3 ? "text-no-go" : "text-strong"
              )}
            >
              {nf1.format(Math.max(margin, -99))} s
            </span>
            <span className="block text-sm text-muted-foreground">
              of hover after a nominal landing
            </span>
          </>
        ) : (
          <span className="block text-body-sm text-muted-foreground">
            Shown once the predicted path comes home
          </span>
        )}
      </Readout>
      <Readout label="On three engines">
        <span className={canHover ? "text-strong" : "text-muted-foreground"}>
          {canHover ? "Can hover" : "Too light to hover: arrive at zero speed"}
        </span>
      </Readout>
      {showLever && (
        <Readout label="Throttle">
          <span className="readout text-xl font-semibold text-strong">
            {nf0.format(tel[T.throttle] * 100)}%
          </span>
        </Readout>
      )}
      <Readout label="Tilt and wind">
        <span className="readout text-strong">
          {nf1.format((tel[T.tilt] * 180) / Math.PI)}°, wind{" "}
          {nf0.format(Math.hypot(tel[T.windX], tel[T.windY]))} m/s
        </span>
      </Readout>
    </aside>
  )
}

function Readout({
  label,
  children,
}: {
  label: string
  children: React.ReactNode
}) {
  return (
    <div className="bg-card px-3.5 py-2.5">
      <p className="text-sm text-muted-foreground">{label}</p>
      <div className="mt-0.5 text-body-sm font-medium">{children}</div>
    </div>
  )
}

/** The webcast strip: clock, speed, altitude, engines, phase. */
export function TelemetryStrip({
  tel,
  header,
  compact = false,
}: {
  tel: Float64Array
  header: Float64Array | null
  compact?: boolean
}) {
  const phase = tel[T.phase] as Phase
  const speed = tel[T.speed] * 3.6
  const alt = tel[T.altitude]
  const eng = engines(tel)
  const lit = eng.filter(
    (e) => e.state === EngineState.Running || e.state === EngineState.Starting
  ).length
  const altText =
    alt >= 10000
      ? `${nf0.format(alt / 1000)}`
      : alt >= 1000
        ? `${nf1.format(alt / 1000)}`
        : `${nf0.format(Math.max(0, alt))}`
  const altUnit = alt >= 1000 ? "km" : "m"
  void header
  return (
    <div
      className={cn(
        "pointer-events-none border-t border-border bg-card",
        compact ? "px-5 py-2" : "px-3 py-2.5 sm:px-5"
      )}
    >
      <div
        className={cn(
          // Wraps on the narrowest phones rather than pushing the engine diagram off screen.
          "flex flex-wrap items-center gap-x-4 gap-y-1.5 sm:gap-x-8",
          compact && "mx-auto max-w-6xl"
        )}
      >
        <div className="min-w-0">
          <p className="readout text-xl font-semibold text-strong sm:text-2xl">
            {fmtTime(tel[T.t])}
          </p>
          <p className="truncate text-sm text-muted-foreground">
            {PHASE_NAME[phase]}
          </p>
        </div>
        <Gauge label="Speed" value={nf0.format(speed)} unit="km/h" />
        <Gauge label="Altitude" value={altText} unit={altUnit} />
        <div className="ml-auto flex items-center gap-3">
          <div className="hidden text-right sm:block">
            <p className="readout text-xl font-semibold text-strong">{lit}</p>
            <p className="text-sm text-muted-foreground">
              {lit === 1 ? "engine" : "engines"} lit
            </p>
          </div>
          <EngineDiagram engines={eng} size={compact ? 46 : 58} />
        </div>
      </div>
    </div>
  )
}

function Gauge({
  label,
  value,
  unit,
}: {
  label: string
  value: string
  unit: string
}) {
  return (
    <div className="min-w-0">
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="whitespace-nowrap text-strong">
        <span className="readout text-2xl font-semibold sm:text-[1.875rem]">
          {value}
        </span>{" "}
        <span className="readout text-unit font-medium text-muted-foreground">
          {unit}
        </span>
      </p>
    </div>
  )
}

/** Phones and tablets at levels 1 and 2: throttle lever, engine switches, aim pad. */
function TouchControls({
  controls,
  assist,
  onPress,
  phase,
}: {
  controls: Controls | null
  assist: number
  onPress: (b: number) => void
  phase: Phase
}) {
  const [lever, setLever] = useState(() =>
    controls ? controls.input.throttle / 200 : 1
  )
  if (!controls) return null
  const set = (v: number) => {
    const c = Math.min(1, Math.max(0, v))
    controls.setThrottle(c)
    setLever(c)
  }
  const setFromPointer = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    set(1 - (e.clientY - r.top) / r.height)
  }
  return (
    // Fills the middle row's height and stacks from the bottom; the lever gives up height first
    // on short screens, so the switches never ride up over the top bar.
    <div className="absolute inset-y-3 end-3 hidden w-24 flex-col justify-end gap-2 pointer-coarse:flex">
      <div
        role="slider"
        tabIndex={0}
        aria-label="Throttle"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(lever * 100)}
        className="pointer-events-auto relative mx-auto min-h-16 w-14 shrink basis-40 touch-none rounded-lg bg-card shadow-border"
        onPointerDown={(e) => {
          try {
            e.currentTarget.setPointerCapture(e.pointerId)
          } catch {}
          setFromPointer(e)
        }}
        onPointerMove={(e) => e.buttons && setFromPointer(e)}
        onKeyDown={(e) => {
          const step =
            e.key === "ArrowUp" ? 0.05 : e.key === "ArrowDown" ? -0.05 : 0
          if (step) {
            // The lever's arrows are the lever's, not the aim point's.
            e.preventDefault()
            e.stopPropagation()
            set(lever + step)
          }
        }}
      >
        <div
          className="absolute inset-x-1.5 bottom-1.5 rounded-sm bg-primary"
          style={{ height: `calc(${lever * 100}% - 12px)` }}
        />
      </div>
      <span
        aria-hidden="true"
        className="shrink-0 text-center text-sm text-muted-foreground"
      >
        Throttle
      </span>
      <div className="pointer-events-auto flex shrink-0 flex-col gap-2 [&>button]:w-full [&>button]:px-2">
        {(phase === Phase.Descent ||
          (assist === 2 && phase === Phase.Flip)) && (
          <Button size="lg" onClick={() => onPress(B.IGNITE)}>
            Light
          </Button>
        )}
        {(phase === Phase.LandingBurn || phase === Phase.Boostback) && (
          <Button
            size="lg"
            variant="secondary"
            onClick={() => onPress(B.THREE)}
          >
            13 to 3
          </Button>
        )}
        {phase === Phase.Boostback && (
          <Button
            size="lg"
            variant="secondary"
            onClick={() => onPress(B.CUTOFF)}
          >
            Cut off
          </Button>
        )}
      </div>
      {assist === 1 && phase === Phase.Final && (
        <div
          role="group"
          aria-label="Aim point on the arms"
          className="pointer-events-auto grid shrink-0 grid-cols-2 gap-2"
        >
          {(
            [
              ["up", "north", ArrowUp],
              ["down", "south", ArrowDown],
              ["left", "west", ArrowLeft],
              ["right", "east", ArrowRight],
            ] as const
          ).map(([dir, name, Icon]) => (
            <Button
              key={dir}
              variant="secondary"
              size="icon-lg"
              aria-label={`Aim point ${name}`}
              onClick={() => controls.nudge(dir)}
            >
              <Icon absoluteStrokeWidth strokeWidth={1.75} />
            </Button>
          ))}
        </div>
      )}
    </div>
  )
}
