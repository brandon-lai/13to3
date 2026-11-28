import { SiteFooter, SiteHeader } from "@/components/site/chrome"
import { ButtonLink } from "@/components/ui/button"

export default function NotFound() {
  return (
    <>
      <SiteHeader />
      <main
        id="main"
        className="mx-auto flex min-h-[60dvh] max-w-2xl flex-col justify-center px-5 py-20"
      >
        <p className="readout text-lg text-muted-foreground">404</p>
        <h1 className="heading-wide mt-2 text-4xl font-extrabold sm:text-5xl">
          This page diverted to the ocean
        </h1>
        <p className="mt-4 text-lg text-muted-foreground">
          There&apos;s nothing at this address. The flight, the leaderboard and
          the model are all still where they were.
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <ButtonLink size="lg" href="/fly?a=0&c=0">
            Fly the return
          </ButtonLink>
          <ButtonLink size="lg" variant="secondary" href="/">
            Go to the start
          </ButtonLink>
        </div>
      </main>
      <SiteFooter />
    </>
  )
}
