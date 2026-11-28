"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"

import { FlightAudio } from "@/lib/game/audio"
import { Controls, type Action } from "@/lib/game/controls"
import { Director } from "@/lib/game/director"
import { eventCaption } from "@/lib/game/narration"
import type { FromWorker, ToWorker } from "@/lib/game/protocol"
import type { RunSpec } from "@/lib/game/run"
import type { CameraMode, Quality, World } from "@/lib/render/world"
import {
  EventKind,
  Outcome,
  Phase,
  T,
  TEL_LEN,
  type SimEvent,
} from "@/lib/sim/layout"

import { FlightHud, type Caption } from "./hud"
import { OutcomeSheet } from "./outcome-sheet"
import { PauseSheet } from "./pause-sheet"

export type FlightMode = "fly" | "replay" | "attract"

export type FlightResult = {
  log: Uint8Array
  hash: string
  tel: Float64Array
  events: SimEvent[]
  version: number
}

type Props = {
  mode: FlightMode
  spec: RunSpec
  replayLog?: Uint8Array
  /** Attract mode starts the flight this far in. */
  startAt?: number
  /** Holds the clock, for the landing page's pause control. */
  paused?: boolean
  onRestart?: (same: boolean) => void
}

const CAMS: CameraMode[] = ["chase", "engine", "tower", "long"]

function detectQuality(): Quality {
  if (typeof navigator === "undefined") return "high"
  const mobile = /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent)
  const cores = navigator.hardwareConcurrency ?? 4
  return mobile || cores <= 4 ? "low" : "high"
}

export function FlightApp({
  mode,
  spec,
  replayLog,
  startAt,
  paused: holdClock,
  onRestart,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const worldRef = useRef<World | null>(null)
  const workerRef = useRef<Worker | null>(null)
  const telRef = useRef<Float64Array>(new Float64Array(TEL_LEN))
  const headerRef = useRef<Float64Array | null>(null)
  const eventsRef = useRef<SimEvent[]>([])
  // One controls instance per flight; the app is remounted (keyed) when the flight changes.
  const [controls] = useState(() => new Controls(spec.assist))
  const controlsRef = useRef<Controls | null>(controls)
  const audioRef = useRef<FlightAudio | null>(null)
  const directorRef = useRef(new Director())
  const cameraRef = useRef<CameraMode | "auto">(
    mode === "fly" ? "chase" : "auto"
  )
  const versionRef = useRef(1)
  const lastOutcome = useRef<Outcome>(Outcome.Flying)
  const holdRef = useRef(false)
  const redrawRef = useRef(true)

  const [status, setStatus] = useState<
    "loading" | "running" | "error" | "nogl"
  >("loading")
  const [error, setError] = useState("")
  const [tel, setTel] = useState<Float64Array | null>(null)
  const [header, setHeader] = useState<Float64Array | null>(null)
  const [camera, setCamera] = useState<CameraMode | "auto">(
    mode === "fly" ? "chase" : "auto"
  )
  const [activeCam, setActiveCam] = useState<CameraMode>("chase")
  const [paused, setPaused] = useState(false)
  const [warp, setWarp] = useState(1)
  const [muted, setMuted] = useState(false)
  const [captions, setCaptions] = useState<Caption[]>([])
  const [result, setResult] = useState<FlightResult | null>(null)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [runId, setRunId] = useState(0)
  // Attract mode fades the canvas in over its poster once real frames are on it.
  const [drawn, setDrawn] = useState(false)

  const send = useCallback(
    (m: ToWorker, transfer: Transferable[] = []) =>
      workerRef.current?.postMessage(m, transfer),
    []
  )

  const press = useCallback(
    (buttons: number) => {
      if (mode !== "fly") return
      audioRef.current?.start()
      send({ type: "press", buttons })
    },
    [mode, send]
  )

  const cycleCamera = useCallback(() => {
    const cur = cameraRef.current === "auto" ? "chase" : cameraRef.current
    const next = CAMS[(CAMS.indexOf(cur) + 1) % CAMS.length]
    cameraRef.current = next
    setCamera(next)
  }, [])

  const chooseCamera = useCallback((c: CameraMode | "auto") => {
    cameraRef.current = c
    setCamera(c)
  }, [])

  const setPausedBoth = useCallback(
    (p: boolean) => {
      setPaused(p)
      send({ type: "pause", paused: p })
    },
    [send]
  )

  const toggleWarp = useCallback(() => {
    const phase = telRef.current[T.phase] as Phase
    const coasting =
      phase === Phase.Coast || (mode !== "fly" && phase < Phase.LandingBurn)
    setWarp((w) => {
      const next = w > 1 || !coasting ? 1 : 10
      send({ type: "warp", warp: next })
      return next
    })
  }, [mode, send])

  const onAction = useCallback(
    (a: Action) => {
      audioRef.current?.start()
      if (a === "camera") cycleCamera()
      if (a === "warp") toggleWarp()
      if (a === "mute") {
        setMuted((m) => {
          audioRef.current?.setMuted(!m)
          return !m
        })
      }
      // Once the flight is over there is nothing to pause.
      if (a === "pause" && mode === "fly" && !result) setPausedBoth(!paused)
    },
    [cycleCamera, toggleWarp, mode, setPausedBoth, paused, result]
  )

  // Boot: the renderer and the worker live for the whole visit.
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    let disposed = false
    const worker = new Worker(
      new URL("../../lib/game/sim.worker.ts", import.meta.url),
      { type: "module" }
    )
    workerRef.current = worker
    worker.onmessage = (e: MessageEvent<FromWorker>) => {
      const m = e.data
      if (m.type === "frame") {
        telRef.current = m.tel
        if (m.header) headerRef.current = m.header
        if (m.path && m.header && worldRef.current) {
          const showPath =
            mode !== "attract" &&
            (telRef.current[T.outcome] as Outcome) === Outcome.Flying &&
            (telRef.current[T.phase] as Phase) < Phase.Caught
          if (showPath) worldRef.current.setPrediction(m.header, m.path)
          else worldRef.current.hidePrediction()
        }
        if (m.events.length) onEvents(m.events)
        if (m.warp !== undefined) setWarp(m.warp)
      } else if (m.type === "ready") {
        versionRef.current = m.version
        // Without a 3D view the flight still runs; the notice saying so stays up.
        setStatus((s) => (s === "nogl" ? s : "running"))
      } else if (m.type === "ended") {
        const res = {
          log: m.log,
          hash: m.hash,
          tel: m.tel,
          events: eventsRef.current.slice(),
          version: versionRef.current,
        }
        setResult(res)
        // The core lingers a few seconds after the outcome, so the sheet opens over the aftermath.
        if (mode !== "attract") setSheetOpen(true)
        if (mode === "attract") {
          // Fade back to the poster, which is this loop's first frame, then fly it again.
          setDrawn(false)
          window.setTimeout(() => restartWorker(), 900)
        }
      } else if (m.type === "error") {
        setError(m.message)
        setStatus("error")
      }
    }

    const onEvents = (evs: SimEvent[]) => {
      eventsRef.current.push(...evs)
      const now = performance.now()
      const added: Caption[] = []
      for (const ev of evs) {
        // In flight the tower call is its own prompt, so it isn't captioned twice.
        const text =
          mode === "fly" && ev.kind === EventKind.CommitOpen
            ? null
            : eventCaption(ev)
        if (text)
          added.push({
            id: `${ev.t}-${ev.kind}-${ev.a}`,
            text,
            at: now,
            kind: ev.kind,
          })
        const a = audioRef.current
        if (a) {
          const onboard =
            cameraRef.current === "engine" || cameraRef.current === "chase"
          if (ev.kind === EventKind.MachOne)
            a.boom(distanceToBooster(), onboard)
          if (ev.kind === EventKind.PinContact) a.clank()
        }
      }
      if (added.length)
        setCaptions((c) =>
          [...c.filter((x) => now - x.at < 6000), ...added].slice(-4)
        )
    }

    const distanceToBooster = () => {
      const t = telRef.current
      const w = worldRef.current
      if (!w) return 0
      const c = w.camera.position
      return Math.hypot(c.x - t[T.px], c.y - t[T.pz], c.z + t[T.py])
    }

    const startWorker = () => {
      eventsRef.current = []
      lastOutcome.current = Outcome.Flying
      directorRef.current.reset()
      const controls = controlsRef.current
      const msg: ToWorker = {
        type: "start",
        spec,
        wasmUrl: new URL("/sim/sim.wasm", window.location.origin).toString(),
        replay: replayLog,
        startAt,
        autopilot: mode === "attract",
        input: controls?.input,
      }
      worker.postMessage(msg)
    }
    let frames = 0
    let instruments = 0
    // No 3D view: the readouts, calls and controls still run, off a plain timer.
    const startInstruments = () => {
      let last = performance.now()
      instruments = window.setInterval(() => {
        const now = performance.now()
        const dt = Math.min(0.1, (now - last) / 1000)
        last = now
        if (controls.update(dt))
          worker.postMessage({
            type: "input",
            input: controls.input,
          } satisfies ToWorker)
        setTel(telRef.current.slice())
        setHeader(headerRef.current ? headerRef.current.slice() : null)
      }, 66)
    }
    const restartWorker = () => {
      worldRef.current?.reset()
      frames = 0
      startWorker()
    }
    ;(worker as unknown as { restart: () => void }).restart = restartWorker

    controls.configure(spec.assist, mode === "fly")
    controlsRef.current = controls
    const detach = controls.attach(window)
    audioRef.current = mode === "attract" ? null : new FlightAudio()

    ;(async () => {
      const { World } = await import("@/lib/render/world")
      if (disposed) return
      const world = new World()
      try {
        await world.init(canvas, detectQuality())
      } catch {
        // The landing page keeps its poster and flies nothing.
        if (disposed || mode === "attract") return
        setStatus("nogl")
        startWorker()
        startInstruments()
        return
      }
      if (disposed) {
        world.dispose()
        return
      }
      worldRef.current = world
      const fit = () => {
        const r = canvas.getBoundingClientRect()
        const focus =
          parseFloat(getComputedStyle(canvas).getPropertyValue("--focus-x")) ||
          0.5
        world.resize(
          Math.max(1, Math.floor(r.width)),
          Math.max(1, Math.floor(r.height)),
          focus
        )
        redrawRef.current = true
      }
      fit()
      const ro = new ResizeObserver(fit)
      ro.observe(canvas)
      // The flight's clock is real time, so it starts only once the scene can be drawn.
      await Promise.race([
        world.prepare(),
        new Promise((r) => setTimeout(r, 8000)),
      ])
      if (disposed) {
        ro.disconnect()
        return
      }
      startWorker()
      let last = performance.now()
      let hudAt = 0
      world.renderer.setAnimationLoop(() => {
        const now = performance.now()
        const held = holdRef.current
        // The first frames take long steps so smoothed glow and plumes open already settled.
        const dt =
          frames < 4 ? 0.5 : held ? 0 : Math.min(0.1, (now - last) / 1000)
        last = now
        // A held scene is a still: once it is on screen, draw again only on a resize.
        if (held && !redrawRef.current && frames >= 4) return
        redrawRef.current = false
        const t = telRef.current
        if (controls.update(dt))
          worker.postMessage({
            type: "input",
            input: controls.input,
          } satisfies ToWorker)
        // The landing page holds one wide shot from offshore: the booster and the tower together.
        const want =
          mode === "attract"
            ? "hero"
            : cameraRef.current === "auto"
              ? directorRef.current.pick(t, dt)
              : cameraRef.current
        world.update(t, want, dt, spec.assist === 1 && mode === "fly")
        world.render()
        if (frames < 4 && t[T.t] > 0 && ++frames === 4) setDrawn(true)
        const a = audioRef.current
        if (a) {
          const thrust = Math.min(1, t[T.thrust] / 2.6e7)
          const c = world.camera.position
          const dist = Math.hypot(c.x - t[T.px], c.y - t[T.pz], c.z + t[T.py])
          const onboard = want === "engine" || want === "chase"
          a.update(
            thrust,
            dist,
            onboard,
            Math.exp(-Math.max(0, t[T.altitude]) / 8000)
          )
        }
        const outcome = t[T.outcome] as Outcome
        if (outcome !== lastOutcome.current) {
          if (outcome !== Outcome.Flying && outcome !== Outcome.Caught && a) {
            const c = world.camera.position
            a.explosion(
              Math.hypot(c.x - t[T.px], c.y - t[T.pz], c.z + t[T.py]),
              want === "engine" || want === "chase"
            )
          }
          lastOutcome.current = outcome
        }
        if (now - hudAt > 66) {
          hudAt = now
          setTel(t.slice())
          setHeader(headerRef.current ? headerRef.current.slice() : null)
          setActiveCam(want)
        }
      })
      ;(world as unknown as { _ro: ResizeObserver })._ro = ro
    })()

    const onVis = () => {
      if (document.hidden && mode === "fly") {
        setPaused(true)
        worker.postMessage({ type: "pause", paused: true } satisfies ToWorker)
      }
    }
    document.addEventListener("visibilitychange", onVis)

    return () => {
      disposed = true
      window.clearInterval(instruments)
      detach()
      document.removeEventListener("visibilitychange", onVis)
      worker.postMessage({ type: "stop" } satisfies ToWorker)
      worker.terminate()
      workerRef.current = null
      const w = worldRef.current
      ;(w as unknown as { _ro?: ResizeObserver } | null)?._ro?.disconnect()
      w?.dispose()
      worldRef.current = null
      audioRef.current?.dispose()
      audioRef.current = null
    }
    // The flight is rebuilt only when its identity changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, spec.seed, spec.condition, spec.assist, replayLog, startAt])

  useEffect(() => {
    holdRef.current = !!holdClock
    redrawRef.current = true
    if (holdClock !== undefined && status === "running")
      send({ type: "pause", paused: holdClock })
  }, [holdClock, status, send])

  // Keys belong to whichever sheet is open; Space on a focused button presses that button.
  useEffect(() => {
    controls.setEnabled(mode === "fly" && !paused && !sheetOpen)
  }, [controls, mode, paused, sheetOpen])

  // Wire the controls' callbacks to the latest handlers.
  useEffect(() => {
    const c = controlsRef.current
    if (!c) return
    c.onPress = press
    c.onAction = onAction
  }, [press, onAction])

  const restart = useCallback(
    (same: boolean) => {
      setSheetOpen(false)
      setResult(null)
      setCaptions([])
      setPausedBoth(false)
      setWarp(1)
      controlsRef.current?.resetInput()
      if (onRestart) onRestart(same)
      if (same || !onRestart) {
        worldRef.current?.reset()
        ;(
          workerRef.current as unknown as { restart?: () => void } | null
        )?.restart?.()
        setRunId((r) => r + 1)
      }
    },
    [onRestart, setPausedBoth]
  )

  const attract = mode === "attract"
  const hud = useMemo(
    () =>
      tel ? (
        <FlightHud
          key={runId}
          mode={mode}
          spec={spec}
          tel={tel}
          header={header}
          captions={captions}
          camera={camera}
          activeCamera={activeCam}
          warp={warp}
          muted={muted}
          onPress={press}
          onCamera={chooseCamera}
          onWarp={toggleWarp}
          onMute={() => onAction("mute")}
          onPause={() => {
            if (!result) setPausedBoth(true)
          }}
          onResults={
            result && !sheetOpen && !attract
              ? () => setSheetOpen(true)
              : undefined
          }
          controls={controls}
        />
      ) : null,
    [
      tel,
      header,
      captions,
      camera,
      activeCam,
      warp,
      muted,
      mode,
      spec,
      press,
      chooseCamera,
      toggleWarp,
      onAction,
      setPausedBoth,
      runId,
      controls,
      result,
      sheetOpen,
      attract,
    ]
  )

  return (
    <div
      className={`relative isolate h-full w-full overflow-hidden ${attract ? "" : "bg-background"}`}
      data-flight={mode}
      data-drawn={drawn || undefined}
    >
      <canvas
        ref={canvasRef}
        className={`absolute inset-0 block h-full w-full touch-none ${attract ? `transition-opacity duration-700 ease-out ${drawn ? "opacity-100" : "opacity-0"}` : ""}`}
        aria-hidden="true"
      />
      {status === "loading" && !attract && <Loading />}
      {status === "nogl" && !attract && <NoGl />}
      {status === "error" && !attract && <Failure message={error} />}
      {status !== "error" && (!attract || drawn) && hud}
      {mode === "fly" && (
        <PauseSheet
          open={paused && !sheetOpen}
          assist={spec.assist}
          onResume={() => setPausedBoth(false)}
          onRestart={() => restart(true)}
        />
      )}
      {mode !== "attract" && result && (
        <OutcomeSheet
          open={sheetOpen}
          onOpenChange={setSheetOpen}
          mode={mode}
          spec={spec}
          result={result}
          header={header}
          onRestart={restart}
        />
      )}
    </div>
  )
}

function Loading() {
  return (
    <div
      role="status"
      className="absolute inset-0 grid place-items-center text-muted-foreground"
    >
      <p className="text-body-sm">Loading the flight computer and the pad</p>
    </div>
  )
}

function NoGl() {
  return (
    <div className="absolute inset-x-0 top-1/3 mx-auto max-w-md px-6 text-center">
      <p className="text-body-sm text-muted-foreground">
        This browser can&apos;t draw the 3D view, so you&apos;re flying on
        instruments. The physics and every readout below are the same.
      </p>
    </div>
  )
}

function Failure({ message }: { message: string }) {
  return (
    <div role="alert" className="absolute inset-0 grid place-items-center px-6">
      <div className="max-w-md text-center">
        <h2 className="text-xl font-bold">The flight couldn&apos;t start</h2>
        <p className="mt-2 text-muted-foreground">
          {message} Reload the page to try again.
        </p>
      </div>
    </div>
  )
}
