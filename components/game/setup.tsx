"use client"

import { useState } from "react"

import { Button } from "@/components/ui/button"
import { ASSISTS, CONDITIONS, type Assist } from "@/lib/game/run"
import { Condition } from "@/lib/sim/layout"
import { cn } from "@/lib/utils"

export function Setup({
  initialAssist,
  initialCondition,
  onFly,
}: {
  initialAssist: Assist
  initialCondition: Condition
  onFly: (a: Assist, c: Condition) => void
}) {
  const [assist, setAssist] = useState<Assist>(initialAssist)
  const [condition, setCondition] = useState<Condition>(initialCondition)
  return (
    <form
      className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-5 py-10 sm:py-16"
      onSubmit={(e) => {
        e.preventDefault()
        onFly(assist, condition)
      }}
    >
      <div>
        <h1 className="heading-wide text-4xl font-extrabold sm:text-5xl">
          Pick your seat
        </h1>
        <p className="mt-2 max-w-[60ch] text-muted-foreground">
          The physics never changes. What changes is how much of the flying the
          computer does for you, and what the sky throws at you.
        </p>
      </div>
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-3 text-lg font-bold text-strong">
          Who flies
        </legend>
        {ASSISTS.map((a) => (
          <Choice
            key={a.id}
            name="assist"
            checked={assist === a.id}
            onChange={() => setAssist(a.id)}
            title={`${a.name}`}
            tag={a.role}
            body={a.you}
          />
        ))}
        <p className="text-sm text-muted-foreground">
          Level 3, raw gimbals and fins, isn&apos;t in this release.
        </p>
      </fieldset>
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-3 text-lg font-bold text-strong">The sky</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          {CONDITIONS.map((c) => (
            <Choice
              key={c.id}
              name="condition"
              checked={condition === c.id}
              onChange={() => setCondition(c.id)}
              title={c.name}
              body={c.blurb}
            />
          ))}
        </div>
      </fieldset>
      <div>
        <Button type="submit" size="xl">
          Fly the return
        </Button>
      </div>
    </form>
  )
}

function Choice({
  name,
  checked,
  onChange,
  title,
  tag,
  body,
}: {
  name: string
  checked: boolean
  onChange: () => void
  title: string
  tag?: string
  body: string
}) {
  return (
    <label
      className={cn(
        "flex cursor-pointer gap-3 rounded-lg border border-transparent bg-card p-4 shadow-border transition-[box-shadow,background-color] duration-150 ease-out hover:bg-raised has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring",
        checked && "border-primary bg-raised"
      )}
    >
      <input
        type="radio"
        name={name}
        checked={checked}
        onChange={onChange}
        className="mt-1 size-4 shrink-0"
      />
      <span className="flex flex-col gap-1">
        <span className="font-semibold text-strong">
          {title}
          {tag ? (
            <span className="ml-2 text-sm font-normal text-muted-foreground">
              {tag}
            </span>
          ) : null}
        </span>
        <span className="text-body-sm text-muted-foreground">{body}</span>
      </span>
    </label>
  )
}
