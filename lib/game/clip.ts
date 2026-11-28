// Vertical clip export: re-flies a replay frame by frame in this tab, renders each frame at
// 720x1280 with the webcast strip drawn on top, and encodes an MP4 with WebCodecs.
import {
  BufferTarget,
  CanvasSource,
  Mp4OutputFormat,
  Output,
  QUALITY_HIGH,
  canEncodeVideo,
} from "mediabunny"

import { Core } from "@/lib/sim/core"
import {
  ENGINE_BASE,
  EngineState,
  N_ENGINES,
  Outcome,
  Phase,
  T,
  engineLayout,
} from "@/lib/sim/layout"
import { Director } from "./director"
import { OUTCOME, PHASE_NAME, fmtTime } from "./narration"
import { G } from "./params"
import { conditionName, type RunSpec } from "./run"

export const CLIP_W = 720
export const CLIP_H = 1280
const FPS = 30
const LEAD = 24
const TAIL = 5

const C = {
  panel: "#0e1622",
  border: "#364050",
  strong: "#f3f5f9",
  text: "#e6eaf0",
  muted: "#9ba4b0",
  lit: "#f9a648",
  unlit: "#364050",
  noGo: "#fc7a75",
  go: "#54d795",
}

export async function clipSupported(): Promise<boolean> {
  if (typeof VideoEncoder === "undefined") return false
  try {
    return await canEncodeVideo("avc", {
      width: CLIP_W,
      height: CLIP_H,
      bitrate: QUALITY_HIGH,
    })
  } catch {
    return false
  }
}

export async function exportClip(
  spec: RunSpec,
  log: Uint8Array,
  onProgress: (f: number) => void,
  signal: AbortSignal
): Promise<Blob> {
  const core = await Core.fromUrl("/sim/sim.wasm")
  // Pass one: find when the flight ended, so the clip holds the last half minute.
  const probe = core.create(spec)
  probe.replay(log)
  while (!probe.run(1000)) {
    if (signal.aborted) throw new DOMException("cancelled", "AbortError")
  }
  const end = probe.telemetry()
  probe.free()
  // A catch is filmed the way the landing page films it: one two-shot of booster and tower,
  // which suits a vertical frame. Anything else is cut by the webcast director.
  const caught = (end[T.outcome] as Outcome) === Outcome.Caught
  const outcomeT = end[T.t] - end[T.sinceOutcome]
  const t0 = Math.max(G.sepTime, outcomeT - LEAD)
  const t1 = Math.min(end[T.t], outcomeT + TAIL)

  const flight = core.create(spec)
  flight.replay(log)
  let tel: Float64Array = flight.telemetry()
  while (tel[T.t] < t0) {
    flight.run(250)
    tel = flight.telemetry()
  }

  const { World } = await import("@/lib/render/world")
  const glCanvas = document.createElement("canvas")
  glCanvas.width = CLIP_W
  glCanvas.height = CLIP_H
  const world = new World()
  await world.init(glCanvas, "high")
  world.renderer.setPixelRatio(1)
  world.resize(CLIP_W, CLIP_H)

  const out = document.createElement("canvas")
  out.width = CLIP_W
  out.height = CLIP_H
  const ctx = out.getContext("2d")
  if (!ctx) throw new Error("no 2D canvas")
  const family =
    getComputedStyle(document.documentElement)
      .getPropertyValue("--font-archivo")
      .trim() || "sans-serif"

  const output = new Output({
    format: new Mp4OutputFormat({ fastStart: "in-memory" }),
    target: new BufferTarget(),
  })
  const source = new CanvasSource(out, { codec: "avc", bitrate: QUALITY_HIGH })
  output.addVideoTrack(source, { frameRate: FPS })
  await output.start()

  const director = new Director()
  const total = Math.ceil((t1 - t0) * FPS)
  // Settle the camera's easing on the opening state before the first recorded frame.
  for (let i = 0; i < 4; i++)
    world.update(tel, caught ? "hero" : director.pick(tel, 0), 0.5, false)
  let carry = 0
  try {
    for (let i = 0; i < total; i++) {
      if (signal.aborted) throw new DOMException("cancelled", "AbortError")
      const ms = 1000 / FPS + carry
      const whole = Math.floor(ms)
      carry = ms - whole
      flight.run(whole)
      tel = flight.telemetry(tel)
      if (i % 3 === 0) {
        const p = flight.predict()
        if ((tel[T.outcome] as Outcome) === Outcome.Flying)
          world.setPrediction(p.header, p.path)
        else world.hidePrediction()
      }
      const cam = caught ? "hero" : director.pick(tel, 1 / FPS)
      world.update(tel, cam, 1 / FPS, false)
      world.render()
      ctx.drawImage(glCanvas, 0, 0, CLIP_W, CLIP_H)
      drawOverlay(ctx, tel, spec, family)
      await source.add(i / FPS, 1 / FPS)
      onProgress((i + 1) / total)
    }
    await output.finalize()
  } finally {
    flight.free()
    world.dispose()
  }
  const buf = (output.target as BufferTarget).buffer
  if (!buf) throw new Error("the encoder produced nothing")
  return new Blob([buf], { type: "video/mp4" })
}

const layout = engineLayout({
  center: G.ringCenter,
  inner: G.ringInner,
  outer: G.ringOuter,
})

function drawOverlay(
  ctx: CanvasRenderingContext2D,
  tel: Float64Array,
  spec: RunSpec,
  family: string
) {
  const W = CLIP_W
  const H = CLIP_H
  const font = (weight: number, size: number) => `${weight} ${size}px ${family}`
  ctx.textBaseline = "alphabetic"
  // Title card, top left.
  ctx.fillStyle = C.panel
  roundRect(ctx, 28, 36, 430, 92, 10)
  ctx.fill()
  ctx.fillStyle = C.strong
  ctx.font = font(800, 34)
  ctx.fillText("Thirteen to Three", 48, 80)
  ctx.fillStyle = C.muted
  ctx.font = font(500, 22)
  ctx.fillText(
    `${conditionName(spec.condition)}, level ${spec.assist}`,
    48,
    112
  )

  // Telemetry strip.
  const sh = 150
  ctx.fillStyle = C.panel
  ctx.fillRect(0, H - sh, W, sh)
  ctx.fillStyle = C.border
  ctx.fillRect(0, H - sh, W, 1.5)
  const phase = tel[T.phase] as Phase
  ctx.fillStyle = C.strong
  ctx.font = font(600, 36)
  ctx.fillText(fmtTime(tel[T.t]), 32, H - sh + 54)
  ctx.fillStyle = C.muted
  ctx.font = font(500, 22)
  ctx.fillText(PHASE_NAME[phase], 32, H - sh + 86)
  const speed = Math.round(tel[T.speed] * 3.6).toLocaleString("en-US")
  const alt = tel[T.altitude]
  const altText =
    alt >= 1000
      ? `${(alt / 1000).toFixed(1)} km`
      : `${Math.max(0, Math.round(alt))} m`
  ctx.fillStyle = C.muted
  ctx.font = font(500, 20)
  ctx.fillText("Speed", 32, H - 34)
  ctx.fillText("Altitude", 262, H - 34)
  ctx.fillStyle = C.strong
  ctx.font = font(600, 30)
  ctx.fillText(`${speed} km/h`, 104, H - 34)
  ctx.fillText(altText, 356, H - 34)
  // Engines.
  const cx = W - 84
  const cy = H - sh / 2
  const s = 13
  ctx.strokeStyle = C.border
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.arc(cx, cy, (G.ringOuter + 0.95) * s, 0, Math.PI * 2)
  ctx.stroke()
  for (let i = 0; i < N_ENGINES; i++) {
    const st = tel[ENGINE_BASE + i * 4] as EngineState
    const on = st === EngineState.Running || st === EngineState.Starting
    ctx.beginPath()
    ctx.arc(cx + layout[i].x * s, cy - layout[i].y * s, 0.6 * s, 0, Math.PI * 2)
    if (st === EngineState.Failed) {
      ctx.strokeStyle = C.noGo
      ctx.stroke()
    } else {
      ctx.fillStyle = on ? C.lit : C.unlit
      ctx.fill()
    }
  }
  // The ending.
  const outcome = tel[T.outcome] as Outcome
  if (outcome !== Outcome.Flying && tel[T.sinceOutcome] > 1) {
    const caught = outcome === Outcome.Caught
    ctx.fillStyle = C.panel
    roundRect(ctx, 40, H / 2 - 110, W - 80, caught ? 190 : 150, 16)
    ctx.fill()
    ctx.fillStyle = caught ? C.go : C.noGo
    ctx.font = font(800, 64)
    ctx.fillText(OUTCOME[outcome].title, 72, H / 2 - 30)
    ctx.fillStyle = C.text
    ctx.font = font(500, 26)
    ctx.fillText(
      caught
        ? `Score ${Math.round(tel[T.scoreTotal])}`
        : "So you think you can catch a rocket?",
      72,
      H / 2 + 14
    )
    if (caught) {
      ctx.fillStyle = C.muted
      ctx.fillText("So you think you can catch a rocket?", 72, H / 2 + 52)
    }
  }
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}
