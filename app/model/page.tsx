import type { Metadata } from "next"
import Link from "next/link"

import {
  ValidationChart,
  validationFacts,
} from "@/components/model/validation-chart"
import { SiteFooter, SiteHeader } from "@/components/site/chrome"
import {
  paramGroups,
  sources,
  type Param,
  type ParamLabel,
} from "@/lib/game/params"

export const metadata: Metadata = {
  title: "How real is it",
  description:
    "Every number in the booster model and where it came from, with the sim laid over the Flight 5 webcast.",
}

const BASIS: Record<ParamLabel, { name: string; means: string }> = {
  official: { name: "Official", means: "Stated by SpaceX, NASA or the FAA." },
  published: {
    name: "Published",
    means: "A named third party's measurement or estimate.",
  },
  derived: {
    name: "Derived",
    means: "Arithmetic on other entries; the note shows it.",
  },
  estimate: {
    name: "Estimate",
    means: "Nothing published, so this is our engineering estimate.",
  },
  fitted: {
    name: "Fitted",
    means: "Tuned so the autopilot reproduces the Flight 5 webcast.",
  },
  standard: {
    name: "Standard",
    means: "A physical constant or a standard model.",
  },
}

// Sources are numbered in the order the tables first cite them.
const ORDER: string[] = []
for (const g of paramGroups)
  for (const p of g.params)
    if (p.source && sources[p.source] && !ORDER.includes(p.source))
      ORDER.push(p.source)
for (const k of Object.keys(sources)) if (!ORDER.includes(k)) ORDER.push(k)
const REF = new Map(ORDER.map((k, i) => [k, i + 1]))

const SUP = "⁰¹²³⁴⁵⁶⁷⁸⁹"
const sup = (s: string) =>
  s.replace(/-/g, "⁻").replace(/\d/g, (d) => SUP[Number(d)])
const minus = (s: string) => s.replace(/^-/, "−")

function num(v: number): string {
  const a = Math.abs(v)
  if (a !== 0 && (a >= 1e9 || a < 1e-3)) {
    const e = Math.floor(Math.log10(a))
    const m = (v / 10 ** e).toPrecision(4).replace(/\.?0+$/, "")
    return `${minus(m)} × 10${sup(String(e))}`
  }
  return minus(v.toLocaleString("en-US", { maximumSignificantDigits: 7 }))
}

function unit(u: string): string {
  return u
    .replace(/(\w+)\^0\.5/g, "√$1")
    .replace(/\^(-?\d+)/g, (_, e: string) => sup(e))
}
const prose = (t: string) => t.replace(/\^(-?\d+)/g, (_, e: string) => sup(e))

function Value({ p }: { p: Param }) {
  const u = unit(p.unit)
  if (Array.isArray(p.value)) {
    return (
      <span className="readout text-body-sm break-words whitespace-normal">
        {p.value.map(num).join(", ")}
        {u && <span className="text-muted-foreground"> {u}</span>}
      </span>
    )
  }
  return (
    <span className="readout text-body-sm whitespace-nowrap">
      {num(p.value)}
      {u && <span className="text-muted-foreground"> {u}</span>}
    </span>
  )
}

const short = (title: string) => title.split(",")[0]
const secs = (s: number) => s.toFixed(1)

const f = validationFacts
const real = (label: string) =>
  f.webcastEvents.find((e) => e.label === label)?.t ?? NaN
const EVENTS = [
  {
    what: "Boostback burn starts",
    real: real("Boostback burn start"),
    sim: f.boostbackStart,
  },
  {
    what: "Boostback burn ends",
    real: real("Boostback burn end"),
    sim: f.boostbackEnd,
  },
  {
    what: "Landing burn lights",
    real: real("Landing burn start"),
    sim: f.landingBurn,
  },
  {
    what: "Ten engines shut down",
    real: real("Ten engines shut down"),
    sim: f.threeEngines,
  },
  { what: "Caught, engines off", real: real("Catch"), sim: f.shutdown },
]
const CROSS = f.crossings.filter(
  (c): c is [number, number, number] => c[2] !== null
)
const leads = CROSS.map(([, w, s]) => w - s)
const leadMin = Math.min(...leads)
const leadMax = Math.max(...leads)
const fitted = paramGroups
  .flatMap((g) => g.params)
  .filter((p) => p.label === "fitted")
const total = paramGroups.reduce((n, g) => n + g.params.length, 0)

const signed = (d: number) =>
  `${d > 0 ? "+" : d < 0 ? "−" : "±"}${Math.abs(d).toFixed(1)} s`

export default function ModelPage() {
  return (
    <>
      <SiteHeader />
      <main id="main" className="mx-auto max-w-6xl px-5 pt-16 pb-24">
        <header className="max-w-[68ch]">
          <h1 className="display text-5xl leading-[1.02] font-extrabold tracking-[-0.02em] sm:text-6xl">
            How real is it?
          </h1>
          <p className="mt-6 text-lg text-foreground">
            The booster isn&apos;t animated. Thrust, mass, drag, wind, slosh and
            the tower&apos;s arms are integrated a thousand times a second, and
            the flight you see is whatever those numbers do.
          </p>
          <p className="mt-3 text-muted-foreground">
            The same deterministic core runs in your browser and on the
            leaderboard server, so a run is just its seed and your inputs, and
            anyone can fly it again to the same result. This page lists all{" "}
            {total} numbers the core is built from, says where each one came
            from, and shows how close the result comes to a real return.
          </p>
        </header>

        <nav aria-label="On this page" className="mt-10">
          <ul className="flex flex-wrap gap-2">
            {[
              ["#flight-5", "Against Flight 5"],
              ["#off", "Where it's off"],
              ["#numbers", "Every number"],
              ["#sources", "Sources"],
            ].map(([href, label]) => (
              <li key={href}>
                <a
                  href={href}
                  className="inline-flex h-10 items-center rounded-sm bg-secondary px-3.5 text-body-sm shadow-border transition-colors duration-150 hover:bg-secondary-hover"
                >
                  {label}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <section
          id="flight-5"
          aria-labelledby="flight-5-title"
          className="mt-20 scroll-mt-6"
        >
          <h2
            id="flight-5-title"
            className="heading-wide text-3xl font-extrabold sm:text-4xl"
          >
            Against Flight 5
          </h2>
          <p className="mt-3 max-w-[66ch] text-muted-foreground">
            The autopilot flies the return from Flight 5&apos;s separation state
            on that morning&apos;s balloon winds. The webcast&apos;s speed and
            altitude readouts, read off the video frame by frame, go on the same
            axes.
          </p>
          <div className="mt-8 rounded-2xl bg-card p-4 shadow-border sm:p-6">
            <ValidationChart />
          </div>

          <div className="mt-10 grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <div>
              <h3 className="text-xl font-bold">The timeline</h3>
              <table className="mt-4 w-full text-body-sm">
                <caption className="sr-only">
                  Event times, webcast against sim, seconds after liftoff
                </caption>
                <thead>
                  <tr className="border-b border-border text-muted-foreground">
                    <th
                      scope="col"
                      className="py-2 pe-3 text-start font-medium"
                    >
                      Event
                    </th>
                    <th scope="col" className="py-2 pe-3 text-end font-medium">
                      Webcast
                    </th>
                    <th scope="col" className="py-2 pe-3 text-end font-medium">
                      Sim
                    </th>
                    <th scope="col" className="py-2 text-end font-medium">
                      Sim is
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {EVENTS.map((e) => (
                    <tr key={e.what} className="border-b border-border">
                      <th
                        scope="row"
                        className="py-2.5 pe-3 text-start font-normal"
                      >
                        {e.what}
                      </th>
                      <td className="readout py-2.5 pe-3 text-end">
                        T+{e.real}
                      </td>
                      <td className="readout py-2.5 pe-3 text-end">
                        T+{secs(e.sim)}
                      </td>
                      <td className="readout py-2.5 text-end text-muted-foreground">
                        {Math.abs(e.sim - e.real) < 1.5
                          ? "on time"
                          : e.sim < e.real
                            ? `${(e.real - e.sim).toFixed(1)} s early`
                            : `${(e.sim - e.real).toFixed(1)} s late`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-3 text-sm text-muted-foreground">
                Webcast times are whole seconds, from the speed readout or the
                Space Voyaging flight report.
              </p>
            </div>
            <div>
              <h3 className="text-xl font-bold">
                The descent, kilometre by kilometre
              </h3>
              <p className="mt-4 max-w-[60ch] text-muted-foreground">
                The altitude readout truncates, so the moment it ticks from 30
                to 29 is the moment the booster passed 30 km. That gives exact
                crossing times. The sim reaches every kilometre from 30 km to 1
                km between {leadMin.toFixed(1)} and {leadMax.toFixed(1)} seconds
                ahead of the real booster.
              </p>
              <details className="group mt-4">
                <summary className="inline-flex h-10 cursor-pointer items-center rounded-sm text-body-sm font-medium text-primary underline">
                  All {CROSS.length} crossings
                </summary>
                <table className="mt-3 w-full text-body-sm">
                  <caption className="sr-only">
                    Altitude crossings, seconds after liftoff
                  </caption>
                  <thead>
                    <tr className="border-b border-border text-muted-foreground">
                      <th
                        scope="col"
                        className="py-2 pe-3 text-start font-medium"
                      >
                        Passing
                      </th>
                      <th
                        scope="col"
                        className="py-2 pe-3 text-end font-medium"
                      >
                        Webcast
                      </th>
                      <th
                        scope="col"
                        className="py-2 pe-3 text-end font-medium"
                      >
                        Sim
                      </th>
                      <th scope="col" className="py-2 text-end font-medium">
                        Difference
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {CROSS.map(([km, w, s]) => (
                      <tr key={km} className="border-b border-border">
                        <th
                          scope="row"
                          className="readout py-1.5 pe-3 text-start font-normal"
                        >
                          {km} km
                        </th>
                        <td className="readout py-1.5 pe-3 text-end">
                          T+{w.toFixed(2)}
                        </td>
                        <td className="readout py-1.5 pe-3 text-end">
                          T+{s.toFixed(2)}
                        </td>
                        <td className="readout py-1.5 text-end text-muted-foreground">
                          {signed(s - w)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </details>
            </div>
          </div>
        </section>

        <section
          id="off"
          aria-labelledby="off-title"
          className="mt-24 scroll-mt-6"
        >
          <h2
            id="off-title"
            className="heading-wide text-3xl font-extrabold sm:text-4xl"
          >
            Where it&apos;s off
          </h2>
          <ul className="mt-6 flex max-w-[70ch] flex-col gap-5 text-muted-foreground">
            <li>
              <strong className="font-semibold text-foreground">
                The end comes early.
              </strong>{" "}
              The descent runs a second or two ahead of the webcast, and the gap
              grows to {(EVENTS[2].real - EVENTS[2].sim).toFixed(1)} s at the
              landing burn and {(EVENTS[4].real - EVENTS[4].sim).toFixed(1)} s
              at the catch. The sim&apos;s final approach is quicker than the
              real one, which hovered longer above the arms.
            </li>
            <li>
              <strong className="font-semibold text-foreground">
                Some of the agreement is fitted.
              </strong>{" "}
              {fitted.length} of the {total} numbers were tuned to Flight 5,
              most of them the autopilot&apos;s burn targets. The axial drag
              scale is one, set so the descent crosses each kilometre on time,
              so the crossings test the shape of the drag curve more than its
              level.
            </li>
            <li>
              <strong className="font-semibold text-foreground">
                The landing tank is a guess.
              </strong>{" "}
              The booster has a dedicated oxygen tank for landing, but its size
              isn&apos;t published. It&apos;s sized here for Flight 5&apos;s own
              landing burn plus about six seconds of hover.
            </li>
            <li>
              <strong className="font-semibold text-foreground">
                The autopilot is ours.
              </strong>{" "}
              It is a guidance law written for this sim, not SpaceX&apos;s
              flight software. Where the real booster made different choices,
              the timeline above shows it.
            </li>
            <li>
              <strong className="font-semibold text-foreground">
                The booster and tower are generic.
              </strong>{" "}
              They follow the published dimensions without the real
              vehicles&apos; markings, and this project isn&apos;t affiliated
              with SpaceX.
            </li>
          </ul>
        </section>

        <section
          id="numbers"
          aria-labelledby="numbers-title"
          className="mt-24 scroll-mt-6"
        >
          <h2
            id="numbers-title"
            className="heading-wide text-3xl font-extrabold sm:text-4xl"
          >
            Every number
          </h2>
          <p className="mt-3 max-w-[66ch] text-muted-foreground">
            These tables are rendered from{" "}
            <span className="readout">sim/model/params.json</span>, the same
            file the core is compiled from, so they can&apos;t drift from what
            you fly. Each number carries its basis:
          </p>
          <dl className="mt-6 grid max-w-4xl gap-x-8 gap-y-3 sm:grid-cols-2">
            {(Object.keys(BASIS) as ParamLabel[]).map((k) => (
              <div key={k} className="flex gap-3">
                <dt className="w-24 shrink-0 font-semibold text-foreground">
                  {BASIS[k].name}
                </dt>
                <dd className="text-muted-foreground">{BASIS[k].means}</dd>
              </div>
            ))}
          </dl>

          {paramGroups.map((g) => (
            <section
              key={g.id}
              id={`group-${g.id}`}
              aria-labelledby={`group-${g.id}-title`}
              className="mt-14 scroll-mt-6"
            >
              <h3 id={`group-${g.id}-title`} className="text-2xl font-bold">
                {g.title}
              </h3>
              {/* Phones: one entry per number, top to bottom, instead of a five-column table. */}
              <ul className="mt-4 divide-y divide-border rounded-2xl shadow-border sm:hidden">
                {g.params.map((p) => {
                  const src = p.source ? sources[p.source] : undefined
                  return (
                    <li key={p.key} className="px-4 py-3.5">
                      <p className="font-medium text-foreground">{p.name}</p>
                      <dl className="mt-1.5 grid grid-cols-[4.5rem_minmax(0,1fr)] gap-x-3 gap-y-1 text-body-sm">
                        <dt className="text-muted-foreground">Value</dt>
                        <dd className="min-w-0">
                          <Value p={p} />
                        </dd>
                        <dt className="text-muted-foreground">Basis</dt>
                        <dd>{BASIS[p.label].name}</dd>
                        {src && p.source && (
                          <>
                            <dt className="text-muted-foreground">Source</dt>
                            <dd className="min-w-0">
                              <a
                                href={`#src-${p.source}`}
                                className="break-words text-foreground underline"
                              >
                                [{REF.get(p.source)}] {short(src.title)}
                              </a>
                            </dd>
                          </>
                        )}
                        {p.note && (
                          <>
                            <dt className="text-muted-foreground">Note</dt>
                            <dd className="text-muted-foreground">
                              {prose(p.note)}
                            </dd>
                          </>
                        )}
                      </dl>
                    </li>
                  )
                })}
              </ul>
              <div
                role="region"
                aria-labelledby={`group-${g.id}-title`}
                tabIndex={0}
                className="relative mt-4 hidden overflow-x-auto rounded-2xl shadow-border focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:block"
              >
                <table className="w-full min-w-[860px] text-body-sm">
                  <thead>
                    <tr className="border-b border-border bg-raised text-muted-foreground">
                      <th
                        scope="col"
                        className="sticky start-0 z-[1] w-[30%] bg-raised px-4 py-2.5 text-start font-medium"
                      >
                        Parameter
                      </th>
                      <th
                        scope="col"
                        className="w-[18%] px-4 py-2.5 text-start font-medium"
                      >
                        Value
                      </th>
                      <th
                        scope="col"
                        className="w-[10%] px-4 py-2.5 text-start font-medium"
                      >
                        Basis
                      </th>
                      <th
                        scope="col"
                        className="w-[16%] px-4 py-2.5 text-start font-medium"
                      >
                        Source
                      </th>
                      <th
                        scope="col"
                        className="px-4 py-2.5 text-start font-medium"
                      >
                        Note
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {g.params.map((p) => {
                      const src = p.source ? sources[p.source] : undefined
                      return (
                        <tr
                          key={p.key}
                          className="border-b border-border align-top last:border-0"
                        >
                          <th
                            scope="row"
                            className="sticky start-0 z-[1] bg-background px-4 py-3 text-start font-normal text-foreground"
                          >
                            {p.name}
                          </th>
                          <td className="px-4 py-3">
                            <Value p={p} />
                          </td>
                          <td className="px-4 py-3 text-muted-foreground">
                            {BASIS[p.label].name}
                          </td>
                          <td className="px-4 py-3">
                            {src && p.source ? (
                              <a
                                href={`#src-${p.source}`}
                                className="text-foreground underline"
                              >
                                [{REF.get(p.source)}] {short(src.title)}
                              </a>
                            ) : (
                              <span className="sr-only">None</span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-muted-foreground">
                            {p.note ? prose(p.note) : ""}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          ))}
        </section>

        <section
          id="sources"
          aria-labelledby="sources-title"
          className="mt-24 scroll-mt-6"
        >
          <h2
            id="sources-title"
            className="heading-wide text-3xl font-extrabold sm:text-4xl"
          >
            Sources
          </h2>
          <p className="mt-3 max-w-[66ch] text-muted-foreground">
            Company and product names are used only to say where a number came
            from. Something wrong, or a better source? The{" "}
            <a
              href="https://github.com/brandon-lai/13to3/issues"
              className="text-foreground underline"
            >
              issue tracker
            </a>{" "}
            takes corrections, and each one changes the physics for everyone.
          </p>
          <ol className="mt-8 grid max-w-4xl gap-3">
            {ORDER.map((k) => (
              <li
                key={k}
                id={`src-${k}`}
                className="grid scroll-mt-6 grid-cols-[3ch_minmax(0,1fr)] gap-3 text-body-sm"
              >
                <span className="readout text-muted-foreground">
                  {REF.get(k)}
                </span>
                <a
                  href={sources[k].url}
                  className="break-words text-foreground underline"
                >
                  {sources[k].title}
                </a>
              </li>
            ))}
          </ol>
          <p className="mt-10">
            <Link
              href="/fly?a=0&c=4"
              className="text-body-sm font-medium text-primary underline"
            >
              Fly Flight 5&apos;s morning yourself
            </Link>
          </p>
        </section>
      </main>
      <SiteFooter />
    </>
  )
}
