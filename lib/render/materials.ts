// TSL materials and shared shading for the scene. Everything is written in node form so it
// runs on WebGPU and on the WebGL 2 fallback alike.
import * as THREE from "three/webgpu"
import {
  Fn,
  abs,
  cameraPosition,
  clamp,
  dot,
  exp,
  float,
  fog,
  atan,
  reflect,
  fract,
  length,
  max,
  min,
  mix,
  mx_fractal_noise_float,
  mx_noise_float,
  normalize,
  normalView,
  positionLocal,
  positionView,
  positionWorld,
  pow,
  sin,
  smoothstep,
  step,
  time,
  uniform,
  uv,
  vec3,
} from "three/tsl"

// TSL's typings are generic per node kind; helpers here pass nodes of several kinds around.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type TNode = any

export const lin = (hex: number) => {
  const c = new THREE.Color(hex)
  return vec3(c.r, c.g, c.b)
}

export const EARTH_R = 6_371_000

/** World-space sun direction and camera altitude, shared by sky, ground and fog. */
export const uSun = uniform(new THREE.Vector3(0.96, 0.07, 0.26).normalize())
export const uCamAlt = uniform(0)

const zenithLow = lin(0x1d4374)
const zenithSpace = lin(0x02050d)
const antiHorizon = lin(0x9fb2c6)
const sunHorizon = lin(0xffc58a)
const belt = lin(0xd2a2a6)
const sunGlow = lin(0xffb46a)
const haze = lin(0x8aa0b6)

/** Sky radiance along a world direction: blue hour overhead, first light in the east. */
export const skyColor = Fn(([dirIn]: [TNode]) => {
  const d: TNode = normalize(dirIn)
  const elev = d.y
  const space = smoothstep(14000, 75000, uCamAlt)
  const dh = normalize(vec3(d.x, 0, d.z).add(vec3(0.00001, 0, 0)))
  const sh = normalize(vec3(uSun.x, 0, uSun.z))
  const toward = dot(dh, sh).mul(0.5).add(0.5)
  const zenith = mix(zenithLow, zenithSpace, space)
  const horizon = mix(antiHorizon, sunHorizon, pow(toward, 2.4))
  const limb = mix(horizon, horizon.mul(0.55), space)
  const t = pow(
    clamp(elev.add(0.015).div(mix(float(1), float(0.25), space)), 0, 1),
    0.42
  )
  const base = mix(limb, zenith, t)
  const beltBand = smoothstep(0.0, 0.05, elev)
    .mul(smoothstep(0.05, 0.2, elev).oneMinus())
    .mul(pow(toward.oneMinus(), 3))
    .mul(0.4)
    .mul(space.oneMinus())
  const withBelt = mix(base, belt, beltBand)
  const cs = max(dot(d, uSun), 0)
  const glow = sunGlow.mul(pow(cs, 6).mul(0.5).add(pow(cs, 90).mul(1.1)))
  const disc = vec3(1, 0.93, 0.8).mul(smoothstep(0.99965, 0.99985, cs).mul(14))
  const lit = withBelt.add(glow).add(disc)
  return mix(
    lit,
    haze,
    smoothstep(-0.09, 0.0, elev).oneMinus().mul(space.oneMinus().mul(0.8))
  )
})

/** Aerial perspective: thicker over long, low paths, almost nothing in near-vacuum. */
export const aerialFactor = Fn(() => {
  const d = length(positionWorld.sub(cameraPosition))
  const avgAlt = max(positionWorld.y.add(cameraPosition.y).mul(0.5), 0)
  const density = exp(avgAlt.div(-8500))
  return float(1)
    .sub(exp(d.mul(density).div(-32000)))
    .mul(0.92)
})

/** Scene fog node: every lit surface fades toward the sky colour behind it. */
export function fogNode() {
  return fog(skyColor(positionWorld.sub(cameraPosition)), aerialFactor())
}

export function skyMaterial() {
  const m = new THREE.MeshBasicNodeMaterial({
    side: THREE.BackSide,
    depthWrite: false,
  })
  m.colorNode = skyColor(positionWorld.sub(cameraPosition))
  m.fog = false
  return m
}

/** Coastline of the pad frame: Boca Chica's Gulf beach runs north–south east of the pad. */
const coastX = Fn(([y]: [TNode]) =>
  float(640)
    .add(sin(y.div(3100).add(0.6)).mul(240))
    .add(sin(y.div(870)).mul(60))
)

export function groundMaterial() {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.9, metalness: 0 })
  const p = positionLocal
  // Earth curvature: the disc drops away r^2 / 2R from the pad.
  const r2 = p.x.mul(p.x).add(p.y.mul(p.y))
  m.positionNode = vec3(p.x, p.y, p.z.sub(r2.div(2 * EARTH_R)))
  const x = p.x
  const y = p.y
  const cx = coastX(y)
  // Water: the Gulf east of the beach, Brazos Santiago Pass, the Laguna Madre behind the
  // island, the Rio Grande's mouth to the south.
  const gulf = step(cx, x)
  const pass = smoothstep(6150, 6250, y)
    .mul(smoothstep(6700, 6800, y).oneMinus())
    .mul(step(-9000, x))
  const laguna = step(6700, y)
    .mul(step(cx.sub(1500), x).oneMinus())
    .mul(step(-9500, x))
  const rio = smoothstep(-4300, -4200, y)
    .mul(smoothstep(-3900, -3800, y).oneMinus())
    .mul(step(-6000, x))
  const water = clamp(gulf.add(pass).add(laguna).add(rio), 0, 1)
  // Tidal flats: pale sand and grey mud, with low scrub in drifts.
  const n = mx_fractal_noise_float(vec3(x.div(900), y.div(900), 0), 4, 2.0, 0.5)
  const n2 = mx_noise_float(vec3(x.div(70), y.div(70), 3))
  const sand = mix(lin(0xcbb999), lin(0xd8c7a6), n2.mul(0.5).add(0.5))
  const mud = mix(lin(0xa49b86), lin(0xb2a991), n2.mul(0.5).add(0.5))
  const scrub = lin(0x8c8a69)
  const flats = mix(
    mix(sand, mud, smoothstep(-0.2, 0.3, n).mul(0.6)),
    scrub,
    smoothstep(0.25, 0.6, n).mul(0.45)
  )
  const shore = smoothstep(cx.sub(160), cx, x).mul(gulf.oneMinus())
  const land = mix(flats, lin(0xe7d9b8), shore)
  const r = length(vec3(x, y, 0))
  const deep = mix(
    lin(0x2a6c82),
    lin(0x14405a),
    smoothstep(cx.add(200), cx.add(6000), x)
  )
  const ocean = mix(deep, lin(0x1c5068), smoothstep(20000, 200000, r))
  const shallow = mix(lin(0x4e9a9a), ocean, smoothstep(cx, cx.add(500), x))
  m.colorNode = mix(land, mix(shallow, ocean, gulf.oneMinus()), water)
  m.roughnessNode = mix(float(0.95), float(0.22), water)
  // Sun glint off a moving sea.
  const wave = mx_noise_float(vec3(x.div(9), y.div(9), time.mul(0.35)))
    .mul(0.5)
    .add(mx_noise_float(vec3(x.div(37), y.div(31), time.mul(0.18))).mul(0.5))
  const viewDir = normalize(cameraPosition.sub(positionWorld))
  const nrm = normalize(vec3(wave.mul(0.06), 1, wave.mul(0.045)))
  const refl = reflect(viewDir.negate(), nrm)
  const glint = pow(max(dot(refl, uSun), 0), 220)
    .mul(water)
    .mul(2.5)
  m.emissiveNode = vec3(1, 0.82, 0.6).mul(glint)
  return m
}

/** Stainless steel that has been to the edge of space: soot low down, weld rings, streaks. */
export function steelMaterial(heat: TNode) {
  const m = new THREE.MeshStandardNodeMaterial({
    metalness: 0.6,
    roughness: 0.42,
  })
  const z = positionLocal.z
  const az = atan(positionLocal.y, positionLocal.x)
  const streak = mx_noise_float(vec3(az.mul(9), z.div(14), 1))
    .mul(0.5)
    .add(0.5)
  const soot = smoothstep(3, 22, z)
    .oneMinus()
    .mul(0.6)
    .add(
      smoothstep(0.62, 0.92, streak)
        .mul(smoothstep(12, 48, z).oneMinus())
        .mul(0.22)
    )
  const weldDist = abs(fract(z.div(1.83).add(0.5)).sub(0.5)).mul(1.83)
  const weld = smoothstep(0.0, 0.04, weldDist).oneMinus()
  const steel = mix(
    lin(0xdadee2),
    lin(0xc3c8ce),
    mx_noise_float(vec3(az.mul(2), z.div(6), 7))
      .mul(0.5)
      .add(0.5)
  )
  const base = mix(steel, lin(0x2c2a28), clamp(soot, 0, 0.85))
  m.colorNode = base.mul(weld.mul(0.35).oneMinus())
  m.roughnessNode = mix(float(0.36), float(0.8), clamp(soot, 0, 1))
  m.emissiveNode = lin(0xff6a1a).mul(
    heat.mul(smoothstep(0, 8, z).oneMinus()).mul(1.6)
  )
  return m
}

export function darkMetal(hex = 0x3b3835, roughness = 0.55) {
  return new THREE.MeshStandardNodeMaterial({
    color: hex,
    metalness: 0.5,
    roughness,
  })
}

/** A grid fin: open lattice, cut with alpha test. */
export function latticeMaterial(cells: number, bar: number, hex: number) {
  const m = new THREE.MeshStandardNodeMaterial({
    color: hex,
    metalness: 0.45,
    roughness: 0.6,
    side: THREE.DoubleSide,
  })
  const g = fract(uv().mul(cells))
  const bars = max(
    step(g.x, bar).add(step(1 - bar, g.x)),
    step(g.y, bar).add(step(1 - bar, g.y))
  )
  const edge = max(
    step(uv().x, 0.04).add(step(0.96, uv().x)),
    step(uv().y, 0.04).add(step(0.96, uv().y))
  )
  m.opacityNode = clamp(bars.add(edge), 0, 1)
  m.alphaTest = 0.5
  return m
}

/** The tower's lattice: corner legs, floors every few metres, X bracing between. */
export function towerMaterial(height: number, floor: number, hex = 0x3d4146) {
  const m = new THREE.MeshStandardNodeMaterial({
    color: hex,
    metalness: 0.4,
    roughness: 0.7,
    side: THREE.DoubleSide,
  })
  const u = uv().x
  const v = fract(uv().y.mul(height / floor))
  const legs = step(u, 0.07).add(step(0.93, u))
  const floors = step(v, 0.06)
  const d1 = step(abs(v.sub(u)), 0.035)
  const d2 = step(abs(v.sub(u.oneMinus())), 0.035)
  m.opacityNode = clamp(legs.add(floors).add(d1).add(d2), 0, 1)
  m.alphaTest = 0.5
  return m
}

/** One engine's exhaust: a soft additive cone, bright at the nozzle, shock diamonds in air. */
export function plumeMaterial(level: TNode, pressure: TNode) {
  const m = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  })
  m.fog = false
  const s = uv().y.oneMinus() // 0 at the nozzle, 1 at the tip
  const facing = abs(
    dot(normalize(normalView), normalize(positionView).negate())
  )
  const soft = pow(mix(facing, float(1), 0.12), 1.3)
  const diamonds = pow(abs(sin(s.mul(22))), 10)
    .mul(pressure)
    .mul(smoothstep(0.0, 0.5, s).oneMinus())
    .mul(0.55)
  const flicker = mx_noise_float(
    vec3(s.mul(6).sub(time.mul(9)), uv().x.mul(5), time.mul(3))
  )
    .mul(0.18)
    .add(1)
  const fade = pow(
    s.oneMinus(),
    mix(float(1.2), float(0.6), pressure.oneMinus())
  )
  const core = mix(lin(0xfff1e0), lin(0xc6b8ff), pressure.oneMinus().mul(0.6))
  const outer = mix(lin(0xff8a2a), lin(0x7a6cff), pressure.oneMinus())
  const col = mix(core, outer, smoothstep(0.02, 0.45, s))
  const intensity = soft
    .mul(fade)
    .mul(flicker)
    .add(diamonds)
    .mul(level)
    .mul(mix(float(0.4), float(1.7), pressure))
  m.colorNode = col.mul(intensity)
  m.opacityNode = clamp(intensity, 0, 1)
  return m
}

/** Round additive glow, for the engine bay and the shock layer. */
export function glowMaterial(hex: number, strength: TNode) {
  const m = new THREE.SpriteNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  })
  m.fog = false
  const d = length(uv().sub(0.5)).mul(2)
  const g = pow(clamp(d.oneMinus(), 0, 1), 3.2)
  m.colorNode = lin(hex).mul(g).mul(strength).mul(0.7)
  m.opacityNode = g.mul(min(strength, 1)).mul(0.8)
  return m
}

/** Fireball: churning noise, white-hot inside, sooty at the rim, fading out. */
export function fireMaterial(age: TNode) {
  const m = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
  })
  m.fog = false
  const p = positionLocal
  const n = mx_fractal_noise_float(
    p.mul(0.06).add(vec3(0, time.mul(-0.4), time.mul(0.2))),
    4,
    2.0,
    0.55
  )
    .mul(0.5)
    .add(0.5)
  const facing = abs(
    dot(normalize(normalView), normalize(positionView).negate())
  )
  const heat = clamp(
    facing.mul(1.3).sub(age.mul(0.25)).add(n.mul(0.6)).sub(0.3),
    0,
    1
  )
  const fire = mix(
    lin(0x2a1a12),
    mix(lin(0xff6a10), lin(0xfff0c0), smoothstep(0.55, 0.95, heat)),
    smoothstep(0.15, 0.5, heat)
  )
  m.colorNode = fire.mul(mix(float(3.2), float(0.6), clamp(age.div(4), 0, 1)))
  m.opacityNode = clamp(n.mul(1.2).sub(age.div(9)), 0, 1).mul(
    smoothstep(0.05, 0.35, facing)
  )
  return m
}

/** `column` fades a unit open cylinder (height along local z) out at its rims, for ground dust. */
export function smokeMaterial(age: TNode, tint = 0x5b5a5c, column = false) {
  const m = new THREE.MeshStandardNodeMaterial({
    transparent: true,
    depthWrite: false,
    roughness: 1,
    metalness: 0,
  })
  const p = positionLocal
  const n = mx_fractal_noise_float(
    p.mul(0.05).add(vec3(time.mul(0.05), time.mul(-0.12), 0)),
    3,
    2.0,
    0.5
  )
    .mul(0.5)
    .add(0.5)
  const facing = abs(
    dot(normalize(normalView), normalize(positionView).negate())
  )
  const rims: TNode = column
    ? smoothstep(-0.5, -0.3, p.z).mul(smoothstep(-0.1, 0.5, p.z).oneMinus())
    : float(1)
  m.colorNode = mix(lin(tint), lin(0x9a948c), n)
  m.opacityNode = clamp(n.mul(1.4).sub(0.35), 0, 1)
    .mul(smoothstep(0.0, 0.5, facing))
    .mul(rims)
    .mul(clamp(float(1).sub(age.div(40)), 0, 1))
    .mul(0.85)
  return m
}
