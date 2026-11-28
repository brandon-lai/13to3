import type { Metadata } from "next"

import { ReplayClient } from "./replay-client"

export const metadata: Metadata = {
  title: "Replay",
  description:
    "A booster return, re-flown from its seed and the pilot's inputs on the same physics.",
}

export default function ReplayPage() {
  return <ReplayClient />
}
