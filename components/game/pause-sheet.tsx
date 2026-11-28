"use client"

import { Button, ButtonLink } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Kbd } from "@/components/ui/kbd"
import { keyHints } from "@/lib/game/controls"
import type { Assist } from "@/lib/game/run"

export function PauseSheet({
  open,
  assist,
  onResume,
  onRestart,
}: {
  open: boolean
  assist: Assist
  onResume: () => void
  onRestart: () => void
}) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onResume()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="heading-wide text-2xl font-extrabold">
            Paused
          </DialogTitle>
          <DialogDescription>
            The flight is holding. Nothing moves until you resume.
          </DialogDescription>
        </DialogHeader>
        <section aria-labelledby="keys-title">
          <h3 id="keys-title" className="text-base font-semibold">
            Controls
          </h3>
          <p className="mt-2 hidden text-body-sm text-muted-foreground pointer-coarse:block">
            Tap the calls as they appear on screen.{" "}
            {assist > 0
              ? "The throttle lever and the engine buttons sit at the lower right, and appear when the flight needs them."
              : "The computer flies everything else."}
          </p>
          <dl className="mt-2 grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-2 text-body-sm pointer-coarse:hidden">
            {keyHints(assist).map((k) => (
              <div key={k.label} className="contents">
                <dt className="flex flex-wrap gap-1">
                  {k.keys.map((key) => (
                    <Kbd key={key}>{key}</Kbd>
                  ))}
                </dt>
                <dd className="text-muted-foreground">{k.label}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-3 text-sm text-muted-foreground pointer-coarse:hidden">
            Gamepads work too: A for GO, B for NO-GO, right trigger for
            throttle.
          </p>
        </section>
        <DialogFooter>
          <ButtonLink variant="ghost" href="/">
            Quit to the start
          </ButtonLink>
          <Button variant="secondary" onClick={onRestart}>
            Start over
          </Button>
          <Button onClick={onResume} autoFocus>
            Resume
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
