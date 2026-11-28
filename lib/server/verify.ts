// Re-flies submitted runs on the same wasm binary the browser runs.
import "server-only"

import { readFile } from "node:fs/promises"
import { join } from "node:path"

import { Core } from "@/lib/sim/core"

const g = globalThis as unknown as { __13to3Core?: Promise<Core> }

export function core(): Promise<Core> {
  g.__13to3Core ??= readFile(join(process.cwd(), "public/sim/sim.wasm")).then(
    (b) => Core.fromBytes(b)
  )
  return g.__13to3Core
}
