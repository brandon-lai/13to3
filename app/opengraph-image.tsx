import { readFile } from "node:fs/promises"
import { join } from "node:path"

import { ImageResponse } from "next/og"

import { HEX, Nozzles } from "@/components/brand/og"

export const alt =
  "A rocket booster descending on thirteen engines toward its launch tower at dawn, beside the question: So you think you can catch a rocket?"
export const size = { width: 1200, height: 630 }
export const contentType = "image/png"

const font = (f: string) => readFile(join(process.cwd(), "assets/fonts", f))

export default async function OpenGraphImage() {
  const [display, text, poster] = await Promise.all([
    font("ArchivoSemiExpanded-ExtraBold.ttf"),
    font("Archivo-Medium.ttf"),
    readFile(join(process.cwd(), "public/poster.jpg"), "base64"),
  ])
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        position: "relative",
        background: HEX.bg,
      }}
    >
      {/* eslint-disable-next-line jsx-a11y/alt-text -- Satori draws this; the image's alt is exported above */}
      <img
        src={`data:image/jpeg;base64,${poster}`}
        width={1200}
        height={675}
        style={{
          position: "absolute",
          left: 0,
          top: -30,
          width: 1200,
          height: 675,
          objectFit: "cover",
        }}
      />
      <div
        style={{
          position: "absolute",
          left: 56,
          top: 56,
          bottom: 56,
          width: 600,
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "44px 46px",
          borderRadius: 28,
          background: HEX.card,
        }}
      >
        <div
          style={{
            display: "flex",
            fontFamily: "Display",
            fontSize: 72,
            lineHeight: 0.98,
            letterSpacing: -2,
            color: HEX.strong,
          }}
        >
          So you think you can catch a rocket?
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <Nozzles size={56} lit={3} />
          <div style={{ display: "flex", flexDirection: "column" }}>
            <div
              style={{ fontFamily: "Display", fontSize: 28, color: HEX.strong }}
            >
              Thirteen to Three
            </div>
            <div style={{ fontFamily: "Text", fontSize: 22, color: HEX.muted }}>
              Fly the booster home. Free, in the browser.
            </div>
          </div>
        </div>
      </div>
    </div>,
    {
      ...size,
      fonts: [
        { name: "Display", data: display, style: "normal", weight: 800 },
        { name: "Text", data: text, style: "normal", weight: 500 },
      ],
    }
  )
}
