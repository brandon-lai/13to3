import Link from "next/link"

import { EngineMark } from "@/components/brand/engine-diagram"

const NAV = [
  { href: "/fly", label: "Fly" },
  { href: "/leaderboard", label: "Leaderboard" },
  { href: "/model", label: "How real is it" },
]

export function SiteHeader({ overlay = false }: { overlay?: boolean }) {
  return (
    <header
      className={
        overlay
          ? "absolute inset-x-0 top-0 z-20 before:pointer-events-none before:absolute before:inset-x-0 before:top-0 before:h-36 before:bg-linear-to-b before:from-background before:from-25% before:to-transparent before:content-['']"
          : "border-b border-border"
      }
    >
      <a
        href="#main"
        className="sr-only rounded-sm px-3 py-2 text-foreground focus:not-sr-only focus:absolute focus:top-3 focus:left-3 focus:z-50 focus:bg-primary focus:text-primary-foreground"
      >
        Skip to content
      </a>
      <div className="relative mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-4 gap-y-1 px-5 py-4">
        <Link
          href="/"
          className="heading-wide flex h-10 items-center gap-2.5 rounded-sm text-lg font-extrabold whitespace-nowrap text-strong"
        >
          <EngineMark size={34} label="" />
          <span className="sr-only sm:not-sr-only">Thirteen to Three</span>
        </Link>
        <nav aria-label="Site">
          <ul className="flex items-center gap-1 sm:gap-2">
            {NAV.map((n) => (
              <li
                key={n.href}
                className={n.href === "/fly" ? "hidden sm:block" : undefined}
              >
                <Link
                  href={n.href}
                  className="inline-flex h-10 items-center rounded-sm px-2.5 text-body-sm font-medium whitespace-nowrap text-foreground transition-colors duration-150 hover:bg-secondary sm:px-3"
                >
                  {n.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </header>
  )
}

export function SiteFooter() {
  return (
    <footer className="border-t border-border">
      <div className="mx-auto grid max-w-6xl gap-8 px-5 py-10 text-body-sm text-muted-foreground md:grid-cols-[1fr_auto]">
        <div className="max-w-[62ch] space-y-3">
          <p>
            Thirteen to Three is an independent fan project. It is not
            affiliated with, endorsed by or connected to SpaceX. The vehicle,
            tower and livery are generic.
          </p>
          <p>
            Flight 5 webcast telemetry from Sofie Brink&apos;s
            StarshipTelemetryExtractor (MIT). Winds from NOAA&apos;s IGRA2
            balloon archive at Brownsville. Axial drag from DLR&apos;s RETALT1
            data (CC BY 4.0). Every other number and where it came from is on{" "}
            <Link href="/model" className="text-foreground underline">
              the model page
            </Link>
            .
          </p>
        </div>
        <ul className="flex flex-col gap-2">
          <li>
            <Link href="/fly" className="text-foreground underline">
              Fly the return
            </Link>
          </li>
          <li>
            <Link href="/leaderboard" className="text-foreground underline">
              Leaderboard
            </Link>
          </li>
          <li>
            <a
              href="https://github.com/brandon-lai/13to3"
              className="text-foreground underline"
            >
              Source on GitHub
            </a>
          </li>
        </ul>
      </div>
    </footer>
  )
}
