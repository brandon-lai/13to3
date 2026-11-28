"use client"

import { Download } from "lucide-react"
import { useEffect, useRef, useState } from "react"

import { Button, buttonVariants } from "@/components/ui/button"
import { exportClip, clipSupported } from "@/lib/game/clip"
import type { RunSpec } from "@/lib/game/run"

export function ClipExporter({
  spec,
  log,
  onClose,
}: {
  spec: RunSpec
  log: Uint8Array
  onClose: () => void
}) {
  const [state, setState] = useState<
    "checking" | "unsupported" | "rendering" | "done" | "error"
  >("checking")
  const [progress, setProgress] = useState(0)
  const [url, setUrl] = useState<string | null>(null)
  const abort = useRef<AbortController | null>(null)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      if (!(await clipSupported())) {
        if (!cancelled) setState("unsupported")
        return
      }
      if (cancelled) return
      setState("rendering")
      const ac = new AbortController()
      abort.current = ac
      try {
        const blob = await exportClip(
          spec,
          log,
          (f) => !cancelled && setProgress(f),
          ac.signal
        )
        if (cancelled) return
        setUrl(URL.createObjectURL(blob))
        setState("done")
      } catch (e) {
        if (
          !cancelled &&
          !(e instanceof DOMException && e.name === "AbortError")
        )
          setState("error")
      }
    })()
    return () => {
      cancelled = true
      abort.current?.abort()
    }
  }, [spec, log])

  useEffect(() => () => void (url && URL.revokeObjectURL(url)), [url])

  return (
    <div className="rounded-lg bg-raised p-4 shadow-border">
      {state === "checking" && (
        <p className="text-body-sm text-muted-foreground">
          Checking the video encoder
        </p>
      )}
      {state === "unsupported" && (
        <p className="text-body-sm text-muted-foreground">
          This browser can&apos;t encode video here. Chrome, Edge and Safari 17
          or later can; the replay link works everywhere.
        </p>
      )}
      {state === "rendering" && (
        <div>
          <p className="text-body-sm">
            Rendering the last half minute, 720 by 1280
          </p>
          <div
            role="progressbar"
            aria-label="Clip export"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(progress * 100)}
            className="mt-2 h-1.5 overflow-hidden rounded-full bg-well"
          >
            <div
              className="h-full bg-primary"
              style={{ width: `${progress * 100}%` }}
            />
          </div>
          <Button
            variant="ghost"
            size="sm"
            className="mt-2"
            onClick={() => abort.current?.abort()}
          >
            Cancel
          </Button>
        </div>
      )}
      {state === "done" && url && (
        <div className="flex flex-wrap items-center gap-3">
          <a
            href={url}
            download="thirteen-to-three.mp4"
            className={buttonVariants()}
          >
            <Download absoluteStrokeWidth strokeWidth={1.75} />
            Download the clip
          </a>
          <Button variant="ghost" onClick={onClose}>
            Done
          </Button>
        </div>
      )}
      {state === "error" && (
        <p className="text-body-sm text-no-go">
          The clip didn&apos;t render. The replay link still works.
        </p>
      )}
    </div>
  )
}
