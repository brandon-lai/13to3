import { ImageResponse } from "next/og"

import { HEX, Nozzles } from "@/components/brand/og"

export const size = { width: 180, height: 180 }
export const contentType = "image/png"

export default function AppleIcon() {
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: HEX.bg,
      }}
    >
      <Nozzles size={148} lit={3} />
    </div>,
    size
  )
}
