import { expect, it } from "vitest"

import { buttonVariants } from "@/components/ui/button"
import { cn } from "@/lib/utils"

it("keeps the theme's font-size steps apart from text colours", () => {
  const primary = buttonVariants()
  expect(primary).toContain("text-primary-foreground")
  expect(primary).toContain("text-body-sm")
  expect(cn("readout text-unit text-muted-foreground")).toBe(
    "readout text-unit text-muted-foreground"
  )
  expect(cn("text-body-sm", "text-sm")).toBe("text-sm")
})
