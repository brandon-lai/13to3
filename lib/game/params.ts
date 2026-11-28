// The physics parameters, from the same file the Rust core compiles in. The renderer reads
// geometry from here so the picture and the collision model can never disagree.
import raw from "@/sim/model/params.json"

export type ParamLabel =
  "official" | "published" | "derived" | "estimate" | "fitted" | "standard"

export type Param = {
  key: string
  name: string
  value: number | number[]
  unit: string
  label: ParamLabel
  source?: string
  note?: string
}

export type ParamGroup = { id: string; title: string; params: Param[] }
export type Source = { title: string; url: string }

type Raw = {
  version: number
  sources: Record<string, Source>
  groups: ParamGroup[]
}
const data = raw as unknown as Raw

export const paramGroups: ParamGroup[] = data.groups
export const sources: Record<string, Source> = data.sources

const byKey = new Map<string, Param>()
for (const g of data.groups) for (const p of g.params) byKey.set(p.key, p)

export function param(key: string): number {
  const p = byKey.get(key)
  if (!p || typeof p.value !== "number")
    throw new Error(`unknown scalar parameter ${key}`)
  return p.value
}

export function paramInfo(key: string): Param | undefined {
  return byKey.get(key)
}

/** Geometry the scene needs, in metres and degrees. */
export const G = {
  length: param("LENGTH"),
  diameter: param("DIAMETER"),
  radius: param("DIAMETER") / 2,
  hsrHeight: param("HSR_HEIGHT"),
  finZ: param("GRIDFIN_Z"),
  finSpan: param("GRIDFIN_SPAN"),
  finWidth: param("GRIDFIN_WIDTH"),
  finPairAngle: param("GRIDFIN_PAIR_ANGLE"),
  pinZ: param("PIN_Z"),
  pinLength: param("PIN_LENGTH"),
  ringCenter: param("RING_CENTER_R"),
  ringInner: param("RING_INNER_R"),
  ringOuter: param("RING_OUTER_R"),
  gimbalZ: param("GIMBAL_POINT_Z"),
  towerHeight: param("TOWER_HEIGHT"),
  towerWidth: param("TOWER_WIDTH"),
  towerX: param("TOWER_X"),
  armLength: param("ARM_LENGTH"),
  armWidth: param("ARM_WIDTH"),
  armDepth: param("ARM_DEPTH"),
  armCatchHeight: param("ARM_CATCH_HEIGHT"),
  armOpenAngle: param("ARM_OPEN_ANGLE"),
  armClearance: param("ARM_CLEARANCE"),
  mountHeight: param("MOUNT_HEIGHT"),
  mountRadius: param("MOUNT_RADIUS"),
  armSensorLoad: param("ARM_SENSOR_LOAD"),
  armLoadLimit: param("ARM_LOAD_LIMIT"),
  sepTime: param("SEP_TIME"),
  catchTimeFlight5: 419,
} as const
