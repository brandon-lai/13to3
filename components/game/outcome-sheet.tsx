"use client"

import { Check, Copy, Film, RotateCcw, Shuffle } from "lucide-react"
import Link from "next/link"
import { useMemo, useState } from "react"

import { Button, ButtonLink } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { OUTCOME, divertReason } from "@/lib/game/narration"
import { ASSISTS, encodeReplay, type RunSpec } from "@/lib/game/run"
import { Condition, Outcome, T } from "@/lib/sim/layout"

import type { FlightMode, FlightResult } from "./flight-app"
import { ClipExporter } from "./clip-exporter"

const nf0 = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 })
const nf1 = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
})
const nf2 = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})

type Props = {
  open: boolean
  onOpenChange: (o: boolean) => void
  mode: FlightMode
  spec: RunSpec
  result: FlightResult
  header: Float64Array | null
  onRestart: (same: boolean) => void
}

export function OutcomeSheet({
  open,
  onOpenChange,
  mode,
  spec,
  result,
  onRestart,
}: Props) {
  const tel = result.tel
  const outcome = tel[T.outcome] as Outcome
  const caught = outcome === Outcome.Caught
  const postable = caught && mode === "fly"
  const info = OUTCOME[outcome]
  const line =
    outcome === Outcome.OceanDivert
      ? divertReason(result.events, tel[T.health])
      : info.line
  const fragment = useMemo(
    () => encodeReplay(spec, result.log, result.version),
    [spec, result]
  )
  const replayHref = `/replay#${fragment}`
  const [copied, setCopied] = useState(false)
  const [exporting, setExporting] = useState(false)

  const copy = async () => {
    const url = new URL(replayHref, window.location.origin).toString()
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2500)
    } catch {
      window.prompt("Copy the replay link", url)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="sm:max-w-xl"
        showCloseButton
        // Closed, the card leaves a way back in the top bar; focus goes there, not to the page.
        finalFocus={() => document.getElementById("flight-results")}
      >
        <DialogHeader>
          <DialogTitle className="heading-wide text-3xl font-extrabold">
            {info.title}
          </DialogTitle>
          <DialogDescription className="text-base text-muted-foreground">
            {line}
          </DialogDescription>
        </DialogHeader>

        {caught && <ScoreCard tel={tel} assist={spec.assist} />}

        {/* Posting comes straight after the score: it's the one thing a catch can't do later. */}
        {postable && (
          <Submit spec={spec} log={result.log} score={tel[T.scoreTotal]} />
        )}

        <div
          className={
            postable
              ? "flex flex-wrap gap-2 border-t border-border pt-4"
              : "flex flex-wrap gap-2"
          }
        >
          {mode === "fly" ? (
            <>
              <Button
                size="lg"
                variant={postable ? "secondary" : "default"}
                onClick={() => onRestart(true)}
              >
                <RotateCcw absoluteStrokeWidth strokeWidth={1.75} />
                Fly the same sky again
              </Button>
              <Button
                size="lg"
                variant="secondary"
                onClick={() => onRestart(false)}
              >
                <Shuffle absoluteStrokeWidth strokeWidth={1.75} />
                New sky
              </Button>
            </>
          ) : (
            <Button size="lg" onClick={() => onRestart(true)}>
              <RotateCcw absoluteStrokeWidth strokeWidth={1.75} />
              Watch again
            </Button>
          )}
        </div>

        <section
          aria-labelledby="share-title"
          className="flex flex-col gap-3 border-t border-border pt-4"
        >
          <h3 id="share-title" className="text-base font-semibold">
            Share this flight
          </h3>
          <p className="text-body-sm text-muted-foreground">
            The link carries the seed and your inputs, not video: whoever opens
            it re-flies your exact flight.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={copy}>
              {copied ? (
                <Check absoluteStrokeWidth strokeWidth={1.75} />
              ) : (
                <Copy absoluteStrokeWidth strokeWidth={1.75} />
              )}
              {copied ? "Link copied" : "Copy the replay link"}
            </Button>
            {mode === "fly" && (
              <ButtonLink variant="secondary" href={replayHref}>
                Watch the replay
              </ButtonLink>
            )}
            <Button variant="secondary" onClick={() => setExporting(true)}>
              <Film absoluteStrokeWidth strokeWidth={1.75} />
              Export a vertical clip
            </Button>
          </div>
          <span className="sr-only" role="status">
            {copied ? "Replay link copied" : ""}
          </span>
          {exporting && (
            <ClipExporter
              spec={spec}
              log={result.log}
              onClose={() => setExporting(false)}
            />
          )}
        </section>
      </DialogContent>
    </Dialog>
  )
}

function ScoreCard({ tel, assist }: { tel: Float64Array; assist: number }) {
  const rows = [
    {
      name: "Centering",
      weight: "high",
      value: tel[T.scoreCentering],
      raw: `${nf2.format(tel[T.scorePinOffset])} m from the rail centre line`,
    },
    {
      name: "Contact speed",
      weight: "high",
      value: tel[T.scoreContact],
      raw: `${nf2.format(tel[T.scoreContactSpeed])} m/s down at contact`,
    },
    {
      name: "Attitude",
      weight: "medium",
      value: tel[T.scoreAttitude],
      raw: `${nf1.format(tel[T.scoreTilt])}° tilt, ${nf1.format(tel[T.scoreSpin])}°/s spin`,
    },
    {
      name: "Fuel left",
      weight: "medium",
      value: tel[T.scoreFuel],
      raw: `${nf1.format(tel[T.scoreHover])} s of hover in the tanks`,
    },
    {
      name: "Arm load",
      weight: "low",
      value: tel[T.scoreLoad],
      raw: `${nf2.format(tel[T.scorePeakLoad] / 1e6)} MN peak on one arm`,
    },
  ]
  return (
    <div className="rounded-lg bg-raised p-4 shadow-border">
      <div className="flex items-baseline justify-between gap-4">
        <p className="text-sm text-muted-foreground">Score</p>
        <p className="text-sm text-muted-foreground">
          {ASSISTS[assist].name}, ×{nf1.format(tel[T.scoreMultiplier])}
        </p>
      </div>
      <p className="readout text-6xl font-semibold text-strong">
        {nf0.format(tel[T.scoreTotal])}
      </p>
      <dl className="mt-3 flex flex-col gap-2.5">
        {rows.map((r) => (
          <div key={r.name}>
            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-body-sm font-medium">
                {r.name}{" "}
                <span className="text-sm font-normal text-muted-foreground">
                  ({r.weight} weight)
                </span>
              </dt>
              <dd className="readout text-body-sm text-strong">
                {nf0.format(r.value * 100)}%
              </dd>
            </div>
            <div
              role="meter"
              aria-label={r.name}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(r.value * 100)}
              className="mt-1 h-1.5 overflow-hidden rounded-full bg-well"
            >
              <div
                className="h-full rounded-full bg-primary"
                style={{ width: `${Math.max(2, r.value * 100)}%` }}
              />
            </div>
            <p className="mt-1 text-sm text-muted-foreground">{r.raw}</p>
          </div>
        ))}
      </dl>
    </div>
  )
}

function Submit({
  spec,
  log,
  score,
}: {
  spec: RunSpec
  log: Uint8Array
  score: number
}) {
  const [name, setName] = useState("")
  const [state, setState] = useState<"idle" | "sending" | "done" | "error">(
    "idle"
  )
  const [message, setMessage] = useState("")
  const [fieldError, setFieldError] = useState("")
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const clean = name.trim()
    if (clean.length < 2 || clean.length > 20) {
      setFieldError("Use 2 to 20 characters.")
      document.getElementById("pilot-name")?.focus()
      return
    }
    setFieldError("")
    setState("sending")
    try {
      const res = await fetch("/api/runs", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: clean,
          seed: spec.seed,
          condition: spec.condition,
          assist: spec.assist,
          log: Array.from(log),
          claimed: score,
        }),
      })
      const body = (await res.json()) as {
        message?: string
        rank?: number
        score?: number
      }
      if (!res.ok) {
        setState("error")
        setMessage(body.message ?? "The leaderboard didn't accept the run.")
        return
      }
      setState("done")
      setMessage(
        body.rank
          ? `Verified at ${nf0.format(body.score ?? score)} and posted at number ${body.rank}.`
          : "Verified and posted."
      )
    } catch {
      setState("error")
      setMessage(
        "Couldn't reach the leaderboard. Your replay link still works."
      )
    }
  }
  const board =
    spec.condition === Condition.Daily
      ? "today's board"
      : `the ${ASSISTS[spec.assist].name.toLowerCase()} board`
  return (
    <section aria-labelledby="board-title" className="flex flex-col gap-3">
      <h3 id="board-title" className="text-base font-semibold">
        Post to {board}
      </h3>
      {state === "done" ? (
        <p
          className="flex items-start gap-2 text-body-sm text-strong"
          role="status"
        >
          <Check
            absoluteStrokeWidth
            strokeWidth={1.75}
            className="mt-1 shrink-0"
            aria-hidden="true"
          />
          <span>
            {message}{" "}
            <Link
              className="text-primary underline"
              href={`/leaderboard?assist=${spec.assist}&condition=${spec.condition}`}
            >
              See the board
            </Link>
          </span>
        </p>
      ) : (
        <form onSubmit={submit} noValidate className="flex flex-col gap-3">
          <Field data-invalid={!!fieldError}>
            <FieldLabel htmlFor="pilot-name">Pilot name</FieldLabel>
            <div className="flex gap-2">
              <Input
                id="pilot-name"
                name="nickname"
                autoComplete="nickname"
                maxLength={20}
                value={name}
                onChange={(e) => setName(e.target.value)}
                aria-invalid={!!fieldError}
                aria-describedby={
                  fieldError ? "pilot-name-error" : "pilot-name-help"
                }
              />
              <Button type="submit" size="lg" disabled={state === "sending"}>
                {state === "sending" ? <Spinner /> : null}
                {state === "sending" ? "Verifying" : "Post score"}
              </Button>
            </div>
            {fieldError ? (
              <FieldError id="pilot-name-error">{fieldError}</FieldError>
            ) : (
              <FieldDescription id="pilot-name-help">
                The server re-flies your inputs before it posts anything.
              </FieldDescription>
            )}
          </Field>
          {state === "error" && (
            <p className="text-body-sm text-no-go" role="alert">
              {message}
            </p>
          )}
        </form>
      )}
    </section>
  )
}
