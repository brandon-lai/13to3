import Link from "next/link"

import { EngineMark } from "@/components/brand/engine-diagram"
import {
  ValidationChart,
  validationFacts,
} from "@/components/model/validation-chart"
import { AttractScene } from "@/components/site/attract"
import { SiteFooter, SiteHeader } from "@/components/site/chrome"
import { SwitchDemo } from "@/components/site/switch-demo"
import { ButtonLink } from "@/components/ui/button"
import { TodaySky } from "@/components/site/today"
import { ASSISTS } from "@/lib/game/run"

const f1 = (n: number) => n.toFixed(1)

export default function Home() {
  return (
    <>
      <SiteHeader overlay />
      <main id="main">
        <section
          aria-labelledby="hero-title"
          className="relative isolate h-[100dvh] min-h-[640px] overflow-hidden"
        >
          <AttractScene>
            <div className="pointer-events-none relative z-10 mx-auto flex h-full max-w-6xl items-center px-5 pt-16 pb-28">
              <div className="pointer-events-auto max-w-xl rounded-2xl bg-card p-6 shadow-float sm:p-8">
                <h1
                  id="hero-title"
                  className="display text-[clamp(3rem,8vw,5.5rem)] leading-[0.96] font-extrabold tracking-[-0.03em]"
                >
                  So you think you can catch a rocket?
                </h1>
                <p className="mt-5 max-w-[34ch] text-lg text-foreground">
                  Bring the booster home from 96 km and into the tower&apos;s
                  arms.
                </p>
                <p className="mt-2 max-w-[48ch] text-[15px] text-muted-foreground">
                  Thirty-three engines, a header tank&apos;s worth of propellant
                  and real Brownsville winds, on physics checked against a real
                  catch.
                </p>
                <div className="mt-7 flex flex-wrap gap-3">
                  <ButtonLink size="xl" href="/fly?a=0&c=0">
                    Fly the return
                  </ButtonLink>
                  <ButtonLink size="xl" variant="secondary" href="/fly">
                    Choose a level and sky
                  </ButtonLink>
                </div>
                <p className="mt-4 text-sm text-muted-foreground">
                  No install, no account. Your first flight is a calm morning:
                  the computer flies, you make the calls.
                </p>
              </div>
            </div>
          </AttractScene>
        </section>

        <section
          aria-labelledby="calls-title"
          className="mx-auto max-w-6xl px-5 py-24"
        >
          <div className="grid items-center gap-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <div>
              <h2
                id="calls-title"
                className="heading-wide text-4xl font-extrabold sm:text-5xl"
              >
                Two calls decide it
              </h2>
              <dl className="mt-8 flex flex-col gap-6">
                <div>
                  <dt className="text-xl font-bold text-strong">
                    The tower call
                  </dt>
                  <dd className="mt-1.5 max-w-[58ch] text-muted-foreground">
                    Before the boostback ends, the tower has to be called GO for
                    catch. Call NO-GO, miss the call, or fail a health check,
                    and the booster turns for the Gulf on its own, as the real
                    one does.
                  </dd>
                </div>
                <div>
                  <dt className="text-xl font-bold text-strong">
                    Thirteen to three
                  </dt>
                  <dd className="mt-1.5 max-w-[58ch] text-muted-foreground">
                    The landing burn lights thirteen engines, then all but the
                    centre three shut down. Switch late and thirteen engines
                    burn the propellant you need over the arms; switch early and
                    three may not stop you in time.
                  </dd>
                </div>
              </dl>
            </div>
            <SwitchDemo />
          </div>
        </section>

        <section
          aria-labelledby="levels-title"
          className="border-y border-border bg-card"
        >
          <div className="mx-auto max-w-6xl px-5 py-24">
            <h2
              id="levels-title"
              className="heading-wide text-4xl font-extrabold sm:text-5xl"
            >
              Fly as much of it as you like
            </h2>
            <p className="mt-3 max-w-[60ch] text-muted-foreground">
              The physics is the same at every level. What changes is how much
              of the solving the flight computer does for you, and each level
              has its own leaderboard.
            </p>
            <ol className="mt-10 grid divide-y divide-border rounded-xl shadow-border md:grid-cols-3 md:divide-x md:divide-y-0">
              {ASSISTS.map((a) => (
                <li key={a.id} className="p-6">
                  <p className="text-sm text-muted-foreground">
                    {a.role}, score ×{[1, 1.5, 2][a.id]}
                  </p>
                  <h3 className="mt-1 text-2xl font-bold">{a.name}</h3>
                  <p className="mt-2 text-[15px] text-muted-foreground">
                    {a.you}
                  </p>
                  <Link
                    href={`/fly?a=${a.id}&c=0`}
                    className="mt-4 inline-flex h-10 items-center text-[15px] font-medium text-primary underline"
                  >
                    Fly at {a.role.toLowerCase()}
                  </Link>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section
          aria-labelledby="real-title"
          className="mx-auto max-w-6xl px-5 py-24"
        >
          <h2
            id="real-title"
            className="heading-wide text-4xl font-extrabold sm:text-5xl"
          >
            Laid over the real flight
          </h2>
          <p className="mt-3 max-w-[62ch] text-muted-foreground">
            The autopilot flies the sim on Flight 5&apos;s morning winds, and
            its readouts go on the same axes as the webcast&apos;s. Its
            boostback runs from T+{f1(validationFacts.boostbackStart)} to T+
            {f1(validationFacts.boostbackEnd)}; the real one ran from T+169 to
            T+222. On the way down it passes every kilometre from 30 km to 1 km
            within {f1(validationFacts.maxGap)} seconds of the real booster.
          </p>
          <div className="mt-10 rounded-2xl bg-card p-4 shadow-border sm:p-6">
            <ValidationChart compact />
          </div>
          <p className="mt-6">
            <Link
              href="/model"
              className="text-[15px] font-medium text-primary underline"
            >
              Every number in the model, and where it came from
            </Link>
          </p>
        </section>

        <section
          aria-labelledby="daily-title"
          className="border-t border-border"
        >
          <div className="mx-auto flex max-w-6xl flex-col items-start gap-6 px-5 py-20 md:flex-row md:items-center md:justify-between">
            <div className="flex items-center gap-5">
              <EngineMark three size={72} label="" />
              <div>
                <h2
                  id="daily-title"
                  className="heading-wide text-3xl font-extrabold"
                >
                  Today&apos;s sky
                </h2>
                <p className="mt-1 max-w-[52ch] text-muted-foreground">
                  <TodaySky />
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-3">
              <ButtonLink size="lg" href="/fly?a=0&c=3">
                Fly today&apos;s sky
              </ButtonLink>
              <ButtonLink
                size="lg"
                variant="secondary"
                href="/leaderboard?condition=3"
              >
                See today&apos;s board
              </ButtonLink>
            </div>
          </div>
        </section>
      </main>
      <SiteFooter />
    </>
  )
}
