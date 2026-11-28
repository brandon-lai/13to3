// The scene: booster, tower, Starbase-like scenery, the Gulf at first light, and the four
// cameras. Everything lives inside one root group in the simulator's own frame (x east,
// y north, z up), so telemetry positions and quaternions apply without conversion.
import * as THREE from "three/webgpu"
import { mix, positionLocal, pow, uniform, vec3, float } from "three/tsl"
import { Line2 } from "three/addons/lines/webgpu/Line2.js"
import { LineGeometry } from "three/addons/lines/LineGeometry.js"

import { G } from "@/lib/game/params"
import { PH } from "@/lib/game/protocol"
import {
  ENGINE_BASE,
  EngineState,
  N_ENGINES,
  Outcome,
  Phase,
  T,
  engineLayout,
} from "@/lib/sim/layout"
import {
  darkMetal,
  fireMaterial,
  fogNode,
  glowMaterial,
  groundMaterial,
  latticeMaterial,
  plumeMaterial,
  skyMaterial,
  smokeMaterial,
  steelMaterial,
  towerMaterial,
  uCamAlt,
  uSun,
  type TNode,
} from "./materials"

/** `hero` is the landing page's shot; the other four are the player's cameras. */
export type CameraMode = "chase" | "engine" | "tower" | "long" | "hero"
export const CAMERA_MODES: { id: CameraMode; name: string }[] = [
  { id: "chase", name: "Chase" },
  { id: "engine", name: "Engine" },
  { id: "tower", name: "Tower" },
  { id: "long", name: "Long lens" },
]

export type Quality = "high" | "low"
export type Backend = "webgpu" | "webgl"

const SUN_AZ = 104 * (Math.PI / 180)
const SUN_EL = 4 * (Math.PI / 180)
/** Sun direction in the pad frame (east, north, up). */
const SUN = new THREE.Vector3(
  Math.sin(SUN_AZ) * Math.cos(SUN_EL),
  Math.cos(SUN_AZ) * Math.cos(SUN_EL),
  Math.sin(SUN_EL)
)
/** The long-lens spot: the beach at Isla Blanca, 8.5 km north across the pass. */
const BEACH = new THREE.Vector3(-444, 8478, 3.5)
/** The hero spot: a boat 2.8 km offshore, east-southeast of the pad, with the sun behind it. */
const OFFSHORE = new THREE.Vector3(2600, -900, 6)
const TOWER_FACE_X = -G.towerX + G.towerWidth / 2
const ARM_Y = G.radius + G.armClearance + G.armWidth / 2

const toWorld = (v: THREE.Vector3, out = new THREE.Vector3()) =>
  out.set(v.x, v.z, -v.y)

/** A tall box whose four side faces all run their texture's v up the height. */
function towerBox(width: number, height: number) {
  return new THREE.BoxGeometry(width, height, width).rotateX(Math.PI / 2)
}

function damp(current: number, target: number, lambda: number, dt: number) {
  return target + (current - target) * Math.exp(-lambda * dt)
}

export class World {
  renderer!: THREE.WebGPURenderer
  backend: Backend = "webgl"
  readonly scene = new THREE.Scene()
  readonly camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.5, 3_000_000)
  readonly root = new THREE.Group()
  private sky!: THREE.Mesh
  private sunLight!: THREE.DirectionalLight
  private booster = new THREE.Group()
  private ring!: THREE.Mesh
  private fins: THREE.Group[] = []
  private bells: THREE.Group[] = []
  private bellHeat: TNode[] = []
  private plumes: {
    mesh: THREE.Mesh
    level: TNode
    core: THREE.Sprite
    coreStrength: TNode
  }[] = []
  private plumeLen = uniform(30)
  private plumeR0 = uniform(0.62)
  private plumeR1 = uniform(2.5)
  private pressure = uniform(1)
  private heat = uniform(0)
  private glow!: THREE.Sprite
  private glowStrength = uniform(0)
  private shock!: THREE.Sprite
  private shockStrength = uniform(0)
  private plumeLight!: THREE.PointLight
  private arms: THREE.Group[] = []
  private path!: Line2
  private pathMat!: THREE.Line2NodeMaterial
  private pathColor = uniform(new THREE.Color(0x54d795))
  private catchBox!: THREE.LineSegments
  private catchBoxMat!: THREE.LineBasicNodeMaterial
  private aim!: THREE.Mesh
  private fx = new THREE.Group()
  private fireAge = uniform(0)
  private fireball!: THREE.Mesh
  private smoke!: THREE.Mesh
  private smokeAge = uniform(0)
  private debris!: THREE.InstancedMesh
  private debrisState: {
    p: THREE.Vector3
    v: THREE.Vector3
    r: THREE.Euler
    w: THREE.Vector3
  }[] = []
  private exploded = false
  private explodeAt = new THREE.Vector3()
  private flash!: THREE.PointLight
  private dust!: THREE.Mesh
  private dustAge = uniform(0)
  private chaseDir = new THREE.Vector3(1, 0, 0.4)
  private shake = 0
  private quality: Quality = "high"
  private t = 0
  private boosterPos = new THREE.Vector3()
  private heroFov = 20
  private boosterQuat = new THREE.Quaternion()
  private tmp = new THREE.Vector3()
  private tmp2 = new THREE.Vector3()

  async init(
    canvas: HTMLCanvasElement,
    quality: Quality,
    forceWebGL = false
  ): Promise<Backend> {
    this.quality = quality
    this.renderer = new THREE.WebGPURenderer({
      canvas,
      antialias: quality === "high",
      logarithmicDepthBuffer: true,
      forceWebGL,
    })
    await this.renderer.init()
    const be = (
      this.renderer as unknown as { backend: { isWebGPUBackend?: boolean } }
    ).backend
    this.backend = be.isWebGPUBackend ? "webgpu" : "webgl"
    this.renderer.setPixelRatio(
      Math.min(window.devicePixelRatio || 1, quality === "high" ? 1.75 : 1)
    )
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.05
    this.renderer.shadowMap.enabled = quality === "high"
    this.renderer.shadowMap.type = THREE.PCFShadowMap
    this.build()
    return this.backend
  }

  /** Builds the scene's shaders ahead of the first frame, so the flight doesn't start under a stall. */
  async prepare(): Promise<void> {
    try {
      await this.renderer.compileAsync(this.scene, this.camera)
    } catch {
      // Compiling ahead is only an optimisation; the first draw compiles whatever is missing.
    }
  }

  private build() {
    const s = this.scene
    this.root.rotation.x = -Math.PI / 2
    s.add(this.root)
    uSun.value.copy(toWorld(SUN))
    s.fogNode = fogNode()

    this.sky = new THREE.Mesh(
      new THREE.SphereGeometry(1, 64, 32),
      skyMaterial()
    )
    this.sky.scale.setScalar(1_500_000)
    this.sky.frustumCulled = false
    this.sky.renderOrder = -10
    s.add(this.sky)

    const hemi = new THREE.HemisphereLight(0xa9c2df, 0x7d786f, 1.25)
    s.add(hemi)
    this.sunLight = new THREE.DirectionalLight(0xffd2a8, 2.9)
    this.sunLight.castShadow = this.quality === "high"
    this.sunLight.shadow.mapSize.set(2048, 2048)
    const sc = this.sunLight.shadow.camera
    sc.left = -170
    sc.right = 170
    sc.top = 170
    sc.bottom = -170
    sc.near = 10
    sc.far = 3000
    this.sunLight.shadow.bias = -0.0004
    s.add(this.sunLight)
    s.add(this.sunLight.target)

    this.buildGround()
    this.buildTower()
    this.buildScenery()
    this.buildBooster()
    this.buildGuidance()
    this.buildFx()
  }

  private buildGround() {
    // A polar grid: fine at the pad, coarse out to the horizon seen from 96 km.
    const rings: number[] = [0]
    for (let r = 12; r < 1_350_000; r *= 1.075) rings.push(r)
    const seg = this.quality === "high" ? 224 : 128
    const pos: number[] = []
    const idx: number[] = []
    for (let i = 0; i < rings.length; i++) {
      for (let j = 0; j < seg; j++) {
        const a = (j / seg) * Math.PI * 2
        pos.push(Math.cos(a) * rings[i], Math.sin(a) * rings[i], 0)
      }
    }
    for (let i = 0; i < rings.length - 1; i++) {
      for (let j = 0; j < seg; j++) {
        const a = i * seg + j
        const b = i * seg + ((j + 1) % seg)
        const c = (i + 1) * seg + j
        const d = (i + 1) * seg + ((j + 1) % seg)
        idx.push(a, c, b, b, c, d)
      }
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3))
    g.setAttribute(
      "normal",
      new THREE.Float32BufferAttribute(
        new Array(pos.length).fill(0).map((_, k) => (k % 3 === 2 ? 1 : 0)),
        3
      )
    )
    g.setIndex(idx)
    const ground = new THREE.Mesh(g, groundMaterial())
    ground.receiveShadow = true
    ground.frustumCulled = false
    this.root.add(ground)
  }

  private buildTower() {
    const steel = darkMetal(0x464a50, 0.6)
    const lattice = towerMaterial(G.towerHeight, 9)
    const tower = new THREE.Mesh(towerBox(G.towerWidth, G.towerHeight), lattice)
    tower.position.set(-G.towerX, 0, G.towerHeight / 2)
    tower.castShadow = true
    tower.receiveShadow = true
    this.root.add(tower)
    // Elevator core and plumbing inside the lattice.
    const core = new THREE.Mesh(
      new THREE.BoxGeometry(5, 5, G.towerHeight),
      darkMetal(0x30343a, 0.7)
    )
    core.position.set(-G.towerX - 1.5, 0, G.towerHeight / 2)
    core.castShadow = true
    this.root.add(core)
    const cap = new THREE.Mesh(
      new THREE.BoxGeometry(G.towerWidth + 1, G.towerWidth + 1, 5),
      steel
    )
    cap.position.set(-G.towerX, 0, G.towerHeight + 2.5)
    this.root.add(cap)
    const mast = new THREE.Mesh(
      new THREE.CylinderGeometry(0.35, 0.6, 22, 8).rotateX(Math.PI / 2),
      steel
    )
    mast.position.set(-G.towerX, 0, G.towerHeight + 16)
    this.root.add(mast)
    // The carriage that carries the arms, wrapped around the tower.
    const carriage = new THREE.Mesh(
      new THREE.BoxGeometry(G.towerWidth + 3, G.towerWidth + 3, 9),
      latticeMaterial(3, 0.18, 0x50555c)
    )
    carriage.position.set(-G.towerX, 0, G.armCatchHeight - 3.5)
    carriage.castShadow = true
    this.root.add(carriage)
    const armMat = latticeMaterial(4, 0.2, 0x4e535a)
    const railMat = darkMetal(0x8c9298, 0.35)
    const bumperMat = new THREE.MeshStandardNodeMaterial({
      color: 0xc9a227,
      roughness: 0.7,
      metalness: 0.1,
    })
    for (const side of [1, -1]) {
      const pivot = new THREE.Group()
      pivot.position.set(
        TOWER_FACE_X,
        side * ARM_Y,
        G.armCatchHeight - G.armDepth / 2
      )
      const beamGeo = new THREE.BoxGeometry(G.armLength, G.armWidth, G.armDepth)
      beamGeo.translate(G.armLength / 2, 0, 0)
      const beam = new THREE.Mesh(beamGeo, armMat)
      beam.castShadow = true
      pivot.add(beam)
      const rail = new THREE.Mesh(
        new THREE.BoxGeometry(
          G.armLength - 6,
          G.armWidth * 0.8,
          0.25
        ).translate((G.armLength - 6) / 2 + 3, 0, G.armDepth / 2 + 0.12),
        railMat
      )
      pivot.add(rail)
      const bumper = new THREE.Mesh(
        new THREE.BoxGeometry(10, 0.4, G.armDepth * 0.7).translate(
          24 + 5,
          -side * (G.armWidth / 2 + 0.1),
          0
        ),
        bumperMat
      )
      pivot.add(bumper)
      this.root.add(pivot)
      this.arms.push(pivot)
    }
    // Launch mount: a ring table on legs, with the flame trench below.
    const mountTop = G.mountHeight
    const ringGeo = new THREE.CylinderGeometry(
      G.mountRadius + 2.5,
      G.mountRadius + 2.5,
      4,
      48,
      1,
      true
    ).rotateX(Math.PI / 2)
    const ringMesh = new THREE.Mesh(ringGeo, darkMetal(0x6c6f72, 0.8))
    ringMesh.position.set(0, 0, mountTop - 2)
    ringMesh.castShadow = true
    this.root.add(ringMesh)
    const deck = new THREE.Mesh(
      new THREE.RingGeometry(G.mountRadius, G.mountRadius + 2.5, 48),
      darkMetal(0x7a7d80, 0.85)
    )
    deck.position.set(0, 0, mountTop)
    this.root.add(deck)
    const concrete = new THREE.MeshStandardNodeMaterial({
      color: 0x9a968e,
      roughness: 0.95,
    })
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + Math.PI / 6
      const leg = new THREE.Mesh(
        new THREE.BoxGeometry(4, 4, mountTop - 4),
        concrete
      )
      leg.position.set(
        Math.cos(a) * (G.mountRadius + 1),
        Math.sin(a) * (G.mountRadius + 1),
        (mountTop - 4) / 2
      )
      leg.castShadow = true
      this.root.add(leg)
    }
    const pad = new THREE.Mesh(
      new THREE.CylinderGeometry(42, 46, 1.2, 48).rotateX(Math.PI / 2),
      concrete
    )
    pad.position.set(-8, 0, 0.6)
    pad.receiveShadow = true
    this.root.add(pad)
  }

  private buildScenery() {
    const white = new THREE.MeshStandardNodeMaterial({
      color: 0xd9d7d2,
      roughness: 0.55,
      metalness: 0.2,
    })
    const grey = new THREE.MeshStandardNodeMaterial({
      color: 0x8e9196,
      roughness: 0.7,
      metalness: 0.15,
    })
    // Tank farm: vertical tanks and two spheres, west-southwest of the mount.
    const tanks: [number, number, number, number][] = [
      [-150, -150, 6, 34],
      [-150, -170, 6, 34],
      [-150, -190, 6, 34],
      [-172, -150, 5, 28],
      [-172, -170, 5, 28],
      [-172, -190, 5, 28],
      [-196, -160, 4, 22],
      [-196, -180, 4, 22],
    ]
    for (const [x, y, r, h] of tanks) {
      const m = new THREE.Mesh(
        new THREE.CylinderGeometry(r, r, h, 24).rotateX(Math.PI / 2),
        white
      )
      m.position.set(x, y, h / 2)
      m.castShadow = true
      this.root.add(m)
    }
    for (const [x, y] of [
      [-118, -205],
      [-118, -232],
    ]) {
      const sp = new THREE.Mesh(new THREE.SphereGeometry(10, 24, 16), white)
      sp.position.set(x, y, 12)
      this.root.add(sp)
    }
    // A second tower to the north, without arms.
    const tower2 = new THREE.Mesh(
      towerBox(G.towerWidth, G.towerHeight),
      towerMaterial(G.towerHeight, 9, 0x41454a)
    )
    tower2.position.set(-G.towerX, 520, G.towerHeight / 2)
    this.root.add(tower2)
    // The build site and high bays along the road, a couple of kilometres inland.
    const bays: [number, number, number, number, number][] = [
      [-2600, -260, 60, 120, 85],
      [-2700, -60, 45, 80, 62],
      [-2480, -520, 90, 60, 30],
      [-2900, -400, 70, 50, 24],
    ]
    for (const [x, y, w, d, h] of bays) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, d, h), grey)
      b.position.set(x, y, h / 2)
      this.root.add(b)
    }
    const road = new THREE.Mesh(
      new THREE.PlaneGeometry(9000, 14),
      new THREE.MeshStandardNodeMaterial({ color: 0x4a4b4d, roughness: 0.9 })
    )
    road.position.set(-4200, -300, 0.15)
    this.root.add(road)
  }

  private buildBooster() {
    const top = G.length - G.hsrHeight
    const steel = steelMaterial(this.heat)
    const body = new THREE.Mesh(
      new THREE.CylinderGeometry(G.radius, G.radius, top - 1.2, 72, 24, true)
        .rotateX(Math.PI / 2)
        .translate(0, 0, (top - 1.2) / 2 + 1.2),
      steel
    )
    body.castShadow = true
    body.receiveShadow = true
    this.booster.add(body)
    const dome = new THREE.Mesh(
      new THREE.CircleGeometry(G.radius, 48).translate(0, 0, 0),
      darkMetal(0x7d8186, 0.5)
    )
    dome.position.z = top
    this.booster.add(dome)
    const shield = new THREE.Mesh(
      new THREE.CircleGeometry(G.radius - 0.05, 48).rotateX(Math.PI),
      darkMetal(0x1f1d1c, 0.9)
    )
    shield.position.z = 1.6
    this.booster.add(shield)
    // Hot-stage ring on top until it is dropped after the boostback.
    const ringMat = latticeMaterial(18, 0.32, 0x5b5e62)
    this.ring = new THREE.Mesh(
      new THREE.CylinderGeometry(
        G.radius,
        G.radius,
        G.hsrHeight,
        48,
        1,
        true
      ).rotateX(Math.PI / 2),
      ringMat
    )
    this.ring.position.z = top + G.hsrHeight / 2
    this.booster.add(this.ring)
    // Catch pins, through which the booster hangs on the arms.
    const pinMat = darkMetal(0x55585c, 0.5)
    for (const side of [1, -1]) {
      const pin = new THREE.Mesh(
        new THREE.BoxGeometry(G.pinLength, 1.4, 1.1),
        pinMat
      )
      pin.position.set(side * (G.radius + G.pinLength / 2), 0, G.pinZ - 0.15)
      pin.castShadow = true
      this.booster.add(pin)
    }
    // Grid fins: pairs either side of each pin, hinged on their radial axis.
    const half = G.finPairAngle / 2
    const finMat = latticeMaterial(7, 0.16, 0x4a4e53)
    for (const az of [half, -half, 180 - half, 180 + half]) {
      const a = (az * Math.PI) / 180
      const mount = new THREE.Group()
      mount.position.set(Math.cos(a) * G.radius, Math.sin(a) * G.radius, G.finZ)
      mount.rotation.z = a
      const hinge = new THREE.Group()
      const fin = new THREE.Mesh(
        new THREE.BoxGeometry(G.finSpan, G.finWidth, 0.55).translate(
          G.finSpan / 2,
          0,
          0
        ),
        finMat
      )
      fin.castShadow = true
      hinge.add(fin)
      mount.add(hinge)
      this.booster.add(mount)
      this.fins.push(hinge)
    }
    // Engines: bells on gimbals, glowing when they run.
    const bellProfile = [
      new THREE.Vector2(0.64, 0),
      new THREE.Vector2(0.6, 0.35),
      new THREE.Vector2(0.48, 0.9),
      new THREE.Vector2(0.3, 1.55),
      new THREE.Vector2(0.24, 1.8),
      new THREE.Vector2(0.33, 2.15),
      new THREE.Vector2(0.36, 2.6),
    ]
    const bellGeo = new THREE.LatheGeometry(bellProfile, 28).rotateX(
      Math.PI / 2
    )
    const layout = engineLayout({
      center: G.ringCenter,
      inner: G.ringInner,
      outer: G.ringOuter,
    })
    for (let i = 0; i < N_ENGINES; i++) {
      const heat = uniform(0)
      const mat = darkMetal(0x2f2c2a, 0.45)
      mat.emissiveNode = uniformEmissive(heat)
      const g = new THREE.Group()
      g.position.set(layout[i].x, layout[i].y, G.gimbalZ)
      const bell = new THREE.Mesh(bellGeo, mat)
      bell.position.z = -G.gimbalZ
      g.add(bell)
      this.booster.add(g)
      this.bells.push(g)
      this.bellHeat.push(heat)
      if (i < 13) {
        const level = uniform(0)
        const pm = plumeMaterial(level, this.pressure)
        pm.positionNode = plumeShape(this.plumeLen, this.plumeR0, this.plumeR1)
        const plume = new THREE.Mesh(
          new THREE.CylinderGeometry(1, 1, 1, 24, 24, true)
            .rotateX(Math.PI / 2)
            .translate(0, 0, -0.5),
          pm
        )
        plume.frustumCulled = false
        plume.renderOrder = 5
        plume.position.set(layout[i].x, layout[i].y, 0)
        this.booster.add(plume)
        // A camera-facing core, so a plume seen down its own axis still burns bright.
        const coreStrength = uniform(0)
        const core = new THREE.Sprite(glowMaterial(0xfff0d6, coreStrength))
        core.position.set(layout[i].x, layout[i].y, -3)
        core.renderOrder = 6
        this.booster.add(core)
        this.plumes.push({ mesh: plume, level, core, coreStrength })
      }
    }
    this.glow = new THREE.Sprite(glowMaterial(0xffb462, this.glowStrength))
    this.glow.position.set(0, 0, -6)
    this.glow.renderOrder = 6
    this.booster.add(this.glow)
    this.shock = new THREE.Sprite(glowMaterial(0xff5a2a, this.shockStrength))
    this.shock.position.set(0, 0, -3)
    this.booster.add(this.shock)
    this.plumeLight = new THREE.PointLight(0xffa860, 0, 0, 2)
    this.plumeLight.position.set(0, 0, -14)
    this.booster.add(this.plumeLight)
    this.root.add(this.booster)
  }

  private buildGuidance() {
    this.pathMat = new THREE.Line2NodeMaterial({
      color: 0x54d795,
      linewidth: 3,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    })
    this.pathMat.fog = false
    this.path = new Line2(new LineGeometry(), this.pathMat)
    this.path.visible = false
    this.path.frustumCulled = false
    this.path.renderOrder = 8
    this.root.add(this.path)
    // The catch box: where the predicted rest point has to end for a green path.
    const box = new THREE.EdgesGeometry(new THREE.BoxGeometry(8, 8, 50))
    this.catchBoxMat = new THREE.LineBasicNodeMaterial({
      transparent: true,
      opacity: 0.6,
    })
    this.catchBoxMat.colorNode = this.pathColor
    this.catchBoxMat.fog = false
    this.catchBox = new THREE.LineSegments(box, this.catchBoxMat)
    this.catchBox.visible = false
    this.root.add(this.catchBox)
    const aimMat = new THREE.MeshBasicNodeMaterial({
      color: 0xf9a648,
      transparent: true,
      opacity: 0.9,
    })
    aimMat.fog = false
    this.aim = new THREE.Mesh(new THREE.RingGeometry(1.3, 1.7, 40), aimMat)
    this.aim.visible = false
    this.root.add(this.aim)
  }

  private buildFx() {
    this.fireball = new THREE.Mesh(
      new THREE.IcosahedronGeometry(1, 4),
      fireMaterial(this.fireAge)
    )
    this.smoke = new THREE.Mesh(
      new THREE.IcosahedronGeometry(1, 3),
      smokeMaterial(this.smokeAge)
    )
    this.dust = new THREE.Mesh(
      new THREE.CylinderGeometry(1, 1, 1, 32, 1, true).rotateX(Math.PI / 2),
      smokeMaterial(this.dustAge, 0xb9ab92, true)
    )
    this.dust.visible = false
    this.flash = new THREE.PointLight(0xffb070, 0, 0, 2)
    const debrisMat = darkMetal(0x2c2a28, 0.8)
    this.debris = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      debrisMat,
      80
    )
    this.debris.frustumCulled = false
    this.fx.add(this.fireball, this.smoke, this.debris, this.flash)
    this.fx.visible = false
    this.root.add(this.fx)
    this.root.add(this.dust)
  }

  /** Clears the aftermath of the last flight before the next one starts. */
  reset() {
    this.exploded = false
    this.fx.visible = false
    this.booster.visible = true
    this.fireAge.value = 0
    this.smokeAge.value = 0
    this.dust.visible = false
    this.heat.value = 0
    for (const p of this.plumes) p.level.value = 0
    this.hidePrediction()
  }

  /**
   * `focusX` moves the optical centre across the frame (0.5 is the middle), so a shot can
   * frame the booster beside a panel instead of behind it.
   */
  resize(w: number, h: number, focusX = 0.5) {
    this.renderer.setSize(w, h, false)
    const f = THREE.MathUtils.clamp(focusX, 0.2, 0.8)
    const full = f >= 0.5 ? 2 * f * w : 2 * (1 - f) * w
    this.camera.aspect = full / Math.max(h, 1)
    if (Math.abs(f - 0.5) > 1e-3)
      this.camera.setViewOffset(full, h, f >= 0.5 ? 0 : full - w, 0, w, h)
    else this.camera.clearViewOffset()
    this.camera.updateProjectionMatrix()
  }

  /** Points the guidance computer's predicted path; green inside the catch box, red outside. */
  setPrediction(header: Float64Array, path: Float64Array) {
    const n = Math.min(header[PH.count], path.length / 3)
    const inBox = header[PH.inBox] === 1
    this.pathColor.value.set(inBox ? 0x54d795 : 0xfc7a75)
    this.pathMat.color.set(inBox ? 0x54d795 : 0xfc7a75)
    const mode = header[PH.mode]
    this.catchBox.visible = mode >= 1
    if (n < 2) {
      this.path.visible = false
      return
    }
    const pts: THREE.Vector3[] = []
    const stride = Math.max(1, Math.floor(n / 160))
    for (let i = 0; i < n; i += stride)
      pts.push(new THREE.Vector3(path[i * 3], path[i * 3 + 1], path[i * 3 + 2]))
    pts.push(
      new THREE.Vector3(
        path[(n - 1) * 3],
        path[(n - 1) * 3 + 1],
        path[(n - 1) * 3 + 2]
      )
    )
    const flat: number[] = []
    for (const q of pts) flat.push(q.x, q.y, q.z)
    const geo = new LineGeometry()
    geo.setPositions(flat)
    this.path.geometry.dispose()
    this.path.geometry = geo
    this.path.computeLineDistances()
    this.path.visible = true
  }

  hidePrediction() {
    this.path.visible = false
    this.catchBox.visible = false
  }

  /** Applies one telemetry frame and moves the chosen camera. */
  update(tel: Float64Array, mode: CameraMode, dt: number, showAim: boolean) {
    this.t += dt
    const cgZ = tel[T.cgZ]
    const p = this.tmp.set(tel[T.px], tel[T.py], tel[T.pz])
    this.boosterQuat.set(tel[T.qx], tel[T.qy], tel[T.qz], tel[T.qw])
    const cg = this.tmp2.set(0, 0, cgZ).applyQuaternion(this.boosterQuat)
    this.booster.position.copy(p).sub(cg)
    this.booster.quaternion.copy(this.boosterQuat)
    this.boosterPos.set(tel[T.px], tel[T.py], tel[T.pz])
    const alt = tel[T.altitude]
    this.ring.visible = tel[T.ringAttached] === 1

    // Grid fins.
    for (let i = 0; i < 4; i++) this.fins[i].rotation.x = tel[T.fin0 + i]
    // Engines: gimbal, glow, plumes.
    const pr = Math.exp(-Math.max(alt, 0) / 8000)
    this.pressure.value = pr
    let total = 0
    for (let i = 0; i < N_ENGINES; i++) {
      const k = ENGINE_BASE + i * 4
      const state = tel[k] as EngineState
      const level = tel[k + 1]
      this.bells[i].rotation.set(-tel[k + 3], tel[k + 2], 0)
      const lit =
        state === EngineState.Running ||
        state === EngineState.Starting ||
        state === EngineState.Stopping
      this.bellHeat[i].value = damp(
        this.bellHeat[i].value,
        lit ? 0.6 + level * 0.6 : 0,
        1.5,
        dt
      )
      if (i < 13) {
        const target = lit ? Math.min(1, level * 1.15) : 0
        const u = this.plumes[i].level
        u.value = damp(u.value, target, 18, dt)
        this.plumes[i].mesh.visible = u.value > 0.01
        this.plumes[i].mesh.rotation.set(-tel[k + 3], tel[k + 2], 0)
        this.plumes[i].core.visible = u.value > 0.01
        this.plumes[i].coreStrength.value = u.value * (0.5 + 0.9 * pr)
        this.plumes[i].core.scale.setScalar(4 + 6 * u.value + 10 * (1 - pr))
        total += u.value
      }
    }
    const thrustFrac = total / 13
    // Thin air lets the plume bloom; sea-level air holds it in a tight column.
    this.plumeLen.value = 34 + 160 * (1 - pr) ** 1.4
    this.plumeR0.value = 0.62
    this.plumeR1.value = 1.6 + 38 * (1 - pr) ** 1.6
    this.glowStrength.value =
      Math.min(1.2, thrustFrac * 2.4) * (0.35 + 0.65 * pr)
    const gs = 10 + 26 * Math.sqrt(thrustFrac) + 18 * (1 - pr)
    this.glow.scale.setScalar(gs)
    this.plumeLight.intensity =
      thrustFrac > 0.001 ? 6e5 * Math.sqrt(thrustFrac) * (0.4 + 0.6 * pr) : 0
    // Heating on the way down: engine bay glow and the shock layer ahead of the base.
    const hf = tel[T.heatFlux]
    this.heat.value = damp(this.heat.value, Math.min(1, hf / 1.6e5), 2, dt)
    this.shockStrength.value = Math.min(1.4, hf / 1.1e5)
    this.shock.scale.setScalar(20 + 20 * Math.min(1, hf / 1.5e5))

    // Arms swing on their hinges.
    const ang = tel[T.armAngle]
    this.arms[0].rotation.z = ang
    this.arms[1].rotation.z = -ang
    const rail = tel[T.railZ]
    this.catchBox.position.set(0, 0, rail - (G.pinZ - 0.15) + cgZ)
    this.aim.visible = showAim && alt < 3000
    this.aim.position.set(tel[T.aimX], tel[T.aimY], rail + 0.4)

    // Plume on the ground near the end: dust and steam round the mount.
    const baseZ = this.booster.position.z
    const blasting =
      thrustFrac > 0.02 && baseZ < 70 && Math.hypot(p.x, p.y) < 120
    this.dustAge.value += dt
    if (blasting && !this.dust.visible) {
      this.dust.visible = true
      this.dustAge.value = 0
    }
    if (this.dust.visible) {
      const grow = Math.min(1, this.dustAge.value / 12)
      this.dust.scale.set(30 + 90 * grow, 30 + 90 * grow, 10 + 26 * grow)
      this.dust.position.set(p.x * 0.5, p.y * 0.5, 6 + 10 * grow)
      if (!blasting && this.dustAge.value > 30) this.dust.visible = false
    }

    this.updateFx(tel, dt)
    this.updateLights()
    this.moveCamera(tel, mode, dt)
    uCamAlt.value = Math.max(0, this.camera.position.y)
    this.sky.position.copy(this.camera.position)
  }

  private updateFx(tel: Float64Array, dt: number) {
    const outcome = tel[T.outcome] as Outcome
    const boom =
      outcome !== Outcome.Flying &&
      outcome !== Outcome.Caught &&
      outcome !== Outcome.HardLanding
    const fellAfterHard = outcome === Outcome.HardLanding && tel[T.pz] < 40
    if ((boom || fellAfterHard) && !this.exploded) {
      this.exploded = true
      this.explodeAt.copy(this.boosterPos)
      this.explodeAt.z = Math.max(this.explodeAt.z, 4)
      this.fx.visible = true
      this.fireAge.value = 0
      this.smokeAge.value = 0
      this.debrisState = Array.from({ length: 80 }, (_, i) => {
        const a = (i * 2.399963) % (Math.PI * 2)
        const up = 8 + ((i * 37) % 40)
        const out = 10 + ((i * 53) % 35)
        return {
          p: this.explodeAt.clone(),
          v: new THREE.Vector3(Math.cos(a) * out, Math.sin(a) * out, up),
          r: new THREE.Euler(i, i * 2, i * 3),
          w: new THREE.Vector3(
            ((i % 7) - 3) * 1.5,
            ((i % 5) - 2) * 2,
            ((i % 3) - 1) * 3
          ),
        }
      })
    }
    // Hide the booster once it has blown up, except after an in-flight breakup over the sea.
    this.booster.visible = !this.exploded || this.fireAge.value < 0.15
    if (!this.exploded) return
    this.fireAge.value += dt
    this.smokeAge.value += dt
    const a = this.fireAge.value
    const r = 14 + 70 * (1 - Math.exp(-a * 1.6))
    this.fireball.position
      .copy(this.explodeAt)
      .add(new THREE.Vector3(0, 0, a * 6))
    this.fireball.scale.setScalar(r)
    this.fireball.visible = a < 9
    this.smoke.position
      .copy(this.explodeAt)
      .add(new THREE.Vector3(0, 0, 25 + a * 9))
    this.smoke.scale.set(r * 1.3 + a * 4, r * 1.3 + a * 4, r * 1.1 + a * 6)
    this.flash.position.copy(this.explodeAt).add(new THREE.Vector3(0, 0, 10))
    this.flash.intensity = 4e7 * Math.exp(-a * 1.8)
    const m = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    for (let i = 0; i < this.debrisState.length; i++) {
      const d = this.debrisState[i]
      if (d.p.z > 0.5) {
        d.v.z -= 9.8 * dt
        d.p.addScaledVector(d.v, dt)
        d.r.x += d.w.x * dt
        d.r.y += d.w.y * dt
        d.r.z += d.w.z * dt
      } else {
        d.p.z = 0.5
      }
      q.setFromEuler(d.r)
      const s = 0.6 + (i % 4) * 0.5
      m.compose(d.p, q, new THREE.Vector3(s * 1.8, s, s * 0.4))
      this.debris.setMatrixAt(i, m)
    }
    this.debris.instanceMatrix.needsUpdate = true
  }

  private updateLights() {
    // The shadow camera follows the action when it is near the pad, the booster otherwise.
    const near =
      Math.hypot(this.boosterPos.x, this.boosterPos.y) < 1500 &&
      this.boosterPos.z < 1500
    const focus = near
      ? new THREE.Vector3(
          this.boosterPos.x * 0.5 - 12,
          this.boosterPos.y * 0.5,
          Math.min(this.boosterPos.z, 120) * 0.6
        )
      : this.boosterPos.clone()
    const fw = toWorld(focus, new THREE.Vector3())
    this.sunLight.target.position.copy(fw)
    this.sunLight.position.copy(fw).addScaledVector(uSun.value, 1500)
    this.sunLight.target.updateMatrixWorld()
  }

  private moveCamera(tel: Float64Array, mode: CameraMode, dt: number) {
    const b = this.boosterPos
    const cam = this.camera
    const alt = tel[T.altitude]
    const phase = tel[T.phase] as Phase
    const look = new THREE.Vector3()
    let fov = 45
    const thrust = tel[T.thrust]
    this.shake = damp(this.shake, Math.min(1, thrust / 3e7), 3, dt)
    const camPos = new THREE.Vector3()
    const axis = new THREE.Vector3(0, 0, 1).applyQuaternion(this.boosterQuat)
    if (mode === "chase") {
      const v = new THREE.Vector3(tel[T.vx], tel[T.vy], 0)
      const desired =
        v.lengthSq() > 4
          ? v.normalize().negate()
          : this.chaseDir.clone().setZ(0).normalize()
      // Level with or a little below a falling booster, so the horizon is in the shot;
      // above it near the ground and on the way up.
      desired.z =
        tel[T.vz] > 0 ? 0.4 : alt > 2500 ? -0.1 : 0.12 + 0.2 * (1 - alt / 2500)
      desired.normalize()
      const k = 1 - Math.exp(-dt * 0.6)
      this.chaseDir.lerp(desired, k).normalize()
      const dist = alt < 3000 ? 150 + Math.min(alt, 3000) * 0.04 : 120
      camPos.copy(b).addScaledVector(this.chaseDir, dist)
      // Keep the chase camera off the ground and out of the tower.
      camPos.z = Math.max(camPos.z, 6)
      look.copy(b).addScaledVector(axis, -8)
      fov = 42
    } else if (mode === "engine") {
      const radial = new THREE.Vector3(1, 0, 0).applyQuaternion(
        this.boosterQuat
      )
      camPos
        .copy(this.booster.position)
        .addScaledVector(radial, G.radius + 1.6)
        .addScaledVector(axis, 10)
      look
        .copy(this.booster.position)
        .addScaledVector(radial, G.radius + 9)
        .addScaledVector(axis, -80)
      fov = 74
      const j = this.shake * 0.04
      look.x += (Math.random() - 0.5) * j * 40
      look.y += (Math.random() - 0.5) * j * 40
      cam.up.copy(toWorld(radial, new THREE.Vector3()))
    } else if (mode === "tower") {
      // On the north arm, a few metres out from the carriage, looking up the approach.
      camPos.set(TOWER_FACE_X + 7, ARM_Y + 1.5, G.armCatchHeight - 1.5)
      look.copy(b)
      const d = camPos.distanceTo(b)
      fov = THREE.MathUtils.clamp(
        2 *
          THREE.MathUtils.radToDeg(
            Math.atan((G.length * 0.85) / Math.max(d, 1))
          ),
        5,
        78
      )
    } else if (mode === "hero") {
      // A two-shot that keeps the booster and the arms in frame and tightens as they close.
      camPos.copy(OFFSHORE)
      const base = this.booster.position
      const pts = [
        base.clone().addScaledVector(axis, G.length + 6),
        base.clone().addScaledVector(axis, thrust > 1e6 ? -30 : -6),
        new THREE.Vector3(-G.towerX, 0, G.armCatchHeight - 30),
        new THREE.Vector3(-G.towerX, 0, G.towerHeight + 34),
      ]
      const dirs = pts.map((q) => q.sub(camPos).normalize())
      const mid = new THREE.Vector3()
      for (const d of dirs) mid.add(d)
      mid.normalize()
      const half = Math.max(...dirs.map((d) => d.angleTo(mid)))
      const want = THREE.MathUtils.clamp(
        THREE.MathUtils.radToDeg(half * 2) * 1.3,
        3.4,
        40
      )
      this.heroFov = damp(this.heroFov, want, 3, dt)
      fov = this.heroFov
      const d = 2800
      look.copy(camPos).addScaledVector(mid, d)
      look.z += 0.12 * Math.sin(this.t * 15.3) * d * 0.00002
    } else {
      camPos.copy(BEACH)
      look.copy(b)
      const d = camPos.distanceTo(b)
      // Long lens: frame about 140 m at the booster, with a wobble of hot air in the glass.
      fov = THREE.MathUtils.clamp(
        2 * THREE.MathUtils.radToDeg(Math.atan(70 / Math.max(d, 1))),
        0.35,
        30
      )
      const wob =
        0.25 * Math.sin(this.t * 13.1) + 0.18 * Math.sin(this.t * 21.7 + 1)
      look.x += wob * d * 0.00004
      look.z += 0.18 * Math.sin(this.t * 17.3) * d * 0.00004
    }
    if (mode !== "engine") cam.up.set(0, 1, 0)
    if (phase === Phase.Done && mode === "chase") fov = 48
    toWorld(camPos, cam.position)
    cam.lookAt(toWorld(look, new THREE.Vector3()))
    if (Math.abs(cam.fov - fov) > 0.01) {
      cam.fov = fov
      cam.updateProjectionMatrix()
    }
  }

  render() {
    this.renderer.render(this.scene, this.camera)
  }

  dispose() {
    this.renderer?.setAnimationLoop(null)
    this.renderer?.dispose()
  }
}

/** Cone shape for a plume: nozzle radius widening to the bloom radius down its length. */
function plumeShape(len: TNode, r0: TNode, r1: TNode) {
  const s: TNode = positionLocal.z.negate().clamp(0, 1)
  const r: TNode = mix(r0, r1, pow(s, float(0.7)))
  const p: TNode = positionLocal
  return vec3(p.x.mul(r), p.y.mul(r), p.z.mul(len))
}

/** Nozzle extensions glow orange while they run and cool slowly after. */
function uniformEmissive(heat: TNode) {
  return vec3(1.0, 0.36, 0.08).mul(heat.mul(heat).mul(2.2))
}
