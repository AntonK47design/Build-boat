import * as THREE from 'three'
import { Stage, Particles } from '../render/scene'
import { BoatVisual, initModels, makeAnimal, blockGeo, blockMat, blockColor } from '../render/models'
import { FIXED_DT, Physics, RAPIER } from '../sim/physics'
import { Boat } from '../sim/boat'
import { River, SPEED_SCALE } from '../world/river'
import { Obstacles, type Croc } from '../world/obstacles'
import { Features } from '../world/features'
import { Environment } from '../render/sky'
import { WORLDS, densify } from '../world/level'
import {
  ANIMALS, BLOCKS, BURN_DPS, FIRST_RIDE_DAMAGE, GIFT_STONE, WRECK_TIME, DAMAGE_MIN_SPEED, CAGE_SLOTS, CANNON_COOLDOWN, CANNON_RANGE, FIREBALL_DAMAGE, FIREPROOF, GEYSER_DPS, HEAT_RESISTANT, ICE_MELT_DPS, DECK_BONUS, GOLD_BLOCK_BONUS, GOLD_BLOCK_MAX, GOLD_PER_ANIMAL_CHECKPOINT, HARD_HIT_SPEED, MAX_DEBRIS, MIN_BLOCKS, SINK_TIME, STUCK_DIST, STUCK_TIME,
  WORLD_FACTOR, WORLD_UNLOCK_SECTION, magnetRange, sectionGold, type AnimalId, type BlockId,
} from '../config/data'
import { blockBudget, canUse, ensureInventoryCovers, migrateDims, owned, persist, plateDims, type SaveData } from './save'
import { Editor, type EditorRules } from '../build/editor'
import { cloneBp, stats, typeOf, type Blueprint } from '../build/blueprint'
import { platform } from '../platform/bridge'
import { audio, vibrate } from '../audio/audio'
import { applyFind, blockPack, buyBlock, harborChest, type Find } from '../economy/economy'
import type { UI } from '../ui/ui'
import { meta } from '../meta/meta'
import { telemetry } from '../meta/telemetry'

/** Endless river: sections kept ahead of the boat, and how many are added at a time. */
const ENDLESS_AHEAD = 5
const ENDLESS_STEP = 6
/** The current stops getting faster at this factor (reached after ~43 sections). */
const ENDLESS_MAX_SPEEDUP = 2.5

export type Mode = 'dock' | 'build' | 'board' | 'ride' | 'test' | 'result' | 'harbor'
export type EndReason = 'finish' | 'sunk' | 'destroyed' | 'stuck' | 'quit'

export interface RideResult {
  reason: EndReason
  section: number
  sectionGold: number
  animalGold: number
  coinGold: number
  arrivalGold: number
  rescued: number
  passengers: number
  time: number
  total: number
  doubled: boolean
  newBest: boolean
  canRepair: boolean
  goldBonus?: number
  distance: number
  endless: boolean
  coins: number
  noBlockLoss: boolean
  sectionsThisRide: number
  /** Already banked by the ride before a "repair & continue" (only the rest is paid out). */
  paid?: { gold: number; coins: number; sections: number }
  committed?: boolean
  /** The captain's stone gift came with this result (first wreck). */
  gift?: number
}

interface Debris { body: RAPIER.RigidBody; mesh: THREE.Mesh; life: number; def: (typeof BLOCKS)[BlockId] }
interface Swimmer { mesh: THREE.Mesh; vel: THREE.Vector3; life: number; target: THREE.Vector3; phase: number; rejoin: number; t: number }
interface Shot { mesh: THREE.Mesh; from: THREE.Vector3; to: THREE.Vector3; t: number; croc: Croc }

interface Ride {
  boat: Boat
  visual: BoatVisual
  riderMeshes: THREE.Mesh[]
  time: number
  section: number
  goldSections: number
  goldAnimals: number
  goldCoins: number
  coins: number
  checkpointS: number
  sinkT: number
  stuckT: number
  stuckRef: number
  repaired: boolean
  ended: boolean
  paid?: { gold: number; coins: number; sections: number }
  animals: AnimalId[]
  hits: { block: number; t: number }[]
  shake: number
  startedAt: number
  bubble: THREE.Mesh | null
  boostFx: number
  stats: { ticks: number; steerTicks: number; firstSteer: number; hits: number; boosts: number; pads: number; slalom: number }
  speed: number
  frogJumped: Set<number>
  cannonCd: number
}

export class Game {
  stage: Stage
  phys!: Physics
  river: River
  obstacles!: Obstacles
  features!: Features
  env!: Environment
  particles: Particles
  mode: Mode = 'dock'
  ui!: UI
  editor: Editor | null = null
  ride: Ride | null = null
  result: RideResult | null = null
  paused = false
  userPaused = false
  dockVisual: BoatVisual | null = null
  dockAnimals: THREE.Mesh[] = []
  passengers: Partial<Record<AnimalId, number>> = {}
  lastFind: Find | null = null
  private waterMat!: THREE.ShaderMaterial
  private fallsMat!: THREE.ShaderMaterial
  private riverGroup!: THREE.Group
  private debris: Debris[] = []
  private swimmers: Swimmer[] = []
  private acc = 0
  /** Slow-motion wreck still playing before the result screen (s). */
  private wreckT = 0
  /** Current ride uses the fragile first-ride starter raft. */
  private fragile = false
  /** World 1: a stranded penguin a few seconds after the dock, an instant first win. */
  private stranded: { group: THREE.Group; animal: THREE.Object3D; s: number; state: 'wait' | 'fly' | 'done'; t: number; from: THREE.Vector3 } | null = null
  /** World whose harbor was just reached for the first time: leaving the harbor moves on to the next world. */
  clearedWorld = 0
  private time = 0
  private last = performance.now()
  private camPos = new THREE.Vector3()
  private camLook = new THREE.Vector3()
  // build camera orbit
  orbit = { yaw: 0.6, pitch: 0.65, dist: 13 }
  // input
  private keys = new Set<string>()
  private steerPointers = new Map<number, number>()
  /** Drag steering: where each pointer's neutral point is (screen x). */
  private steerAnchors = new Map<number, number>()
  boostQueued = false
  private testT = 0
  private chest: THREE.Group | null = null
  buildStart = 0
  buildPlaced = 0
  buildRemoved = 0

  constructor(canvas: HTMLCanvasElement, public save: SaveData) {
    initModels()
    if (!WORLDS[save.world - 1]) save.world = 1
    const pal = WORLDS[save.world - 1].palette
    this.stage = new Stage(canvas, pal.sky, pal.fog)
    this.river = new River(WORLDS[save.world - 1])
    this.particles = new Particles(this.stage.scene, 900)
    migrateDims(save)
    ensureInventoryCovers(save)
    this.passengers = { ...save.lastPassengers }
  }

  async init(ui: UI) {
    this.ui = ui
    this.buildWorld()
    this.makeChest()
    this.stage.setMode(this.save.settings.graphics)
    this.bindInput()
    this.enterDock()
    // render a first frame so the dock is visible before game_ready
    this.snapCamera()
    this.stage.render()
    requestAnimationFrame(() => this.loop())
  }

  get world() { return this.river.spec.id }
  get wf() { return WORLD_FACTOR[this.world - 1] }

  /** Rigid bodies of the river, obstacles and features (not the boat or debris). */
  private worldBodies: number[] = []

  private buildWorld(keepPhysics = false) {
    if (!keepPhysics) this.phys = new Physics()
    const before = new Set<number>()
    this.phys.world.bodies.forEach((b) => { before.add(b.handle) })
    this.river.buildColliders(this.phys)
    const r = this.river.buildMeshes(this.stage.scene)
    this.waterMat = r.water
    this.fallsMat = r.falls
    this.riverGroup = r.group
    this.obstacles = new Obstacles(this.river, this.phys, this.stage.scene)
    this.features = new Features(this.river, this.phys, this.stage.scene)
    this.env = new Environment(this.river, this.stage.scene)
    const pal = this.river.spec.palette
    this.stage.scene.background = new THREE.Color(pal.sky)
    ;(this.stage.scene.fog as THREE.Fog).color.set(pal.fog)
    this.worldBodies = []
    this.phys.world.bodies.forEach((b) => { if (!before.has(b.handle)) this.worldBodies.push(b.handle) })
  }

  private disposeWorldMeshes() {
    const dispose = (o: THREE.Object3D) => o.traverse((c) => {
      const m = c as THREE.Mesh
      m.geometry?.dispose()
      const mat = m.material as THREE.Material | THREE.Material[] | undefined
      if (Array.isArray(mat)) mat.forEach((x) => x.dispose()); else mat?.dispose()
    })
    this.stage.scene.remove(this.riverGroup, this.obstacles.group, this.features.group, this.env.group)
    dispose(this.env.group)
    dispose(this.riverGroup)
    dispose(this.obstacles.group)
    dispose(this.features.group)
  }

  /** Switch the river; only from the dock or harbor. */
  setWorld(id: number) {
    if (!WORLDS[id - 1] || (id === this.world && !this.endless)) return
    this.loadRiver(WORLDS[id - 1])
    this.endless = false
    this.save.world = id
    persist(this.save)
  }

  /**
   * Endless river: shuffled sections of all open worlds, getting faster. The river
   * grows while you ride; only the stretch around the boat is built.
   */
  endless = false
  private endlessGen: { order: number[]; seed: number; next: number } | null = null

  private endlessSections(n: number) {
    const gen = this.endlessGen!
    const rnd = () => { gen.seed = (gen.seed * 1664525 + 1013904223) >>> 0; return gen.seed / 4294967296 }
    const out = []
    for (let k = 0; k < n; k++) {
      const i = gen.next++
      const w = WORLDS[gen.order[Math.floor(i / 4) % gen.order.length] - 1]
      const src = w.sections[i < 2 ? i : Math.floor(rnd() * w.sections.length)]
      const c = structuredClone(src)
      c.current *= Math.min(ENDLESS_MAX_SPEEDUP, 1 + 0.035 * i)
      c.theme = w.id
      out.push(c)
    }
    return out
  }

  startEndless() {
    const base = WORLDS[this.world - 1]
    // all unlocked worlds, starting with the current one, 4 sections each
    const open = WORLDS.map((w) => w.id).filter((id) => this.isWorldOpen(id))
    const order = [...open.slice(open.indexOf(this.world)), ...open.slice(0, open.indexOf(this.world))]
    for (const id of order) densify(WORLDS[id - 1])
    this.endlessGen = { order, seed: (Date.now() & 0xffffff) >>> 0, next: 0 }
    const sections = this.endlessSections(ENDLESS_AHEAD + ENDLESS_STEP)
    const spec = { ...base, sections, noHarbor: true, _dense: true } as typeof base
    this.loadRiver(spec)
    this.endless = true
    platform.track('endless_start', { world: this.world })
    this.quickStart()
  }

  private loadRiver(spec: (typeof WORLDS)[number]) {
    this.clearRide()
    const dispose = (o: THREE.Object3D) => o.traverse((c) => {
      const m = c as THREE.Mesh
      m.geometry?.dispose()
      const mat = m.material as THREE.Material | THREE.Material[] | undefined
      if (Array.isArray(mat)) mat.forEach((x) => x.dispose()); else mat?.dispose()
    })
    this.stage.scene.remove(this.riverGroup, this.obstacles.group, this.features.group, this.env.group)
    dispose(this.env.group)
    dispose(this.riverGroup)
    dispose(this.obstacles.group)
    dispose(this.features.group)
    this.phys.world.free()
    this.river = new River(spec)
    this.buildWorld()
  }

  /**
   * Endless ride: add sections ahead and rebuild only the stretch from the boat's
   * section on. River coordinates of the existing part stay the same, so the boat
   * (and its physics) keeps going untouched.
   */
  private extendEndless() {
    const ride = this.ride
    if (!ride || !this.endlessGen) return
    const spec = this.river.spec
    spec.sections.push(...this.endlessSections(ENDLESS_STEP))
    const starts = this.river.sectionStarts
    const from = Math.max(0, Math.min(ride.section, starts.length) - 1)
    const s0 = Math.min(starts[from], ride.checkpointS - 2, ride.boat.s) - 60
    // take the river's colliders out of the physics world, keep boat and debris
    for (const h of this.worldBodies) {
      const b = this.phys.world.getRigidBody(h)
      if (!b) continue
      for (let i = 0; i < b.numColliders(); i++) this.phys.untag(b.collider(i))
      this.phys.world.removeRigidBody(b)
    }
    this.worldBodies = []
    const taken = this.obstacles.coins.filter((c) => c.taken).map((c) => c.home)
    this.disposeWorldMeshes()
    this.river = new River(spec, { s0, s1: Infinity })
    this.buildWorld(true)
    // coins already collected in the rebuilt stretch stay collected
    for (const c of this.obstacles.coins) if (taken.some((h) => h.distanceToSquared(c.home) < 0.01)) c.taken = true
    platform.track('endless_extend', { world: this.world, sections: spec.sections.length })
  }

  /** A world opens once section 7 (or the harbor) of the previous one is reached. */
  isWorldOpen(id: number) {
    return !!WORLDS[id - 1] && (id === 1 || this.save.harborReached.includes(id - 1) || (this.save.bestSection[id - 1] ?? 0) >= WORLD_UNLOCK_SECTION)
  }

  // ================================================================ modes
  enterDock() {
    if (this.endless) { this.endless = false; this.loadRiver(WORLDS[this.world - 1]) }
    this.clearRide()
    this.editor && this.stage.scene.remove(this.editor.group)
    this.editor = null
    this.mode = 'dock'
    this.rebuildDockBoat()
    audio.music('menu')
    this.ui.show('dock')
  }

  rebuildDockBoat() {
    if (this.dockVisual) { this.stage.scene.remove(this.dockVisual.group); this.dockVisual.dispose() }
    for (const a of this.dockAnimals) a.removeFromParent()
    this.dockAnimals = []
    this.dockVisual = new BoatVisual(this.save.boat, plateDims(this.save))
    this.stage.scene.add(this.dockVisual.group)
    // show chosen passengers on seats
    const seats = this.save.boat.blocks.filter((b) => typeOf(b) === 'seat')
    const list = this.passengerList()
    const dims = plateDims(this.save)
    list.slice(0, seats.length).forEach((a, i) => {
      const m = makeAnimal(a)
      const s = seats[i]
      m.position.set(s[0] - (dims[0] - 1) / 2, s[1] + 0.42, s[2] - (dims[1] - 1) / 2)
      this.dockVisual!.group.add(m)
      this.dockAnimals.push(m)
    })
  }

  dockTransform(out = new THREE.Vector3()) {
    const s = this.river.dockS
    this.river.point(s, 0, 0, out)
    return { pos: out, yaw: -this.river.sample(s).th }
  }

  editorRules(): EditorRules {
    return {
      dims: plateDims(this.save),
      budget: blockBudget(this.save),
      owned: (id) => (canUse(this.save, id) ? owned(this.save, id) : 0),
      usable: (id) => canUse(this.save, id),
      canBuy: (id, n) => canUse(this.save, id) && this.save.gold >= BLOCKS[id].price * n,
      buy: (id, n) => {
        if (!buyBlock(this.save, id, n)) return false
        persist(this.save)
        return true
      },
    }
  }

  enterBuild() {
    this.mode = 'build'
    if (this.dockVisual) this.dockVisual.group.visible = false
    this.editor = new Editor(this.save.boat, this.editorRules())
    const { pos, yaw } = this.dockTransform()
    this.editor.group.position.copy(pos).add(new THREE.Vector3(0, 0.35, 0))
    this.editor.group.rotation.y = yaw
    this.stage.scene.add(this.editor.group)
    this.orbit = { yaw: 0.7, pitch: 0.7, dist: Math.max(11, plateDims(this.save)[1] * 1.6) }
    this.editor.onChange = (err) => this.ui.updateBuild(err)
    this.editor.onPlaced = () => { this.buildPlaced++; telemetry.first('build_first_block'); this.ui.onBlockPlaced() }
    this.buildStart = performance.now()
    telemetry.send('build_enter', { blocks: this.save.boat.blocks.length, gold: this.save.gold })
    this.buildPlaced = this.buildRemoved = 0
    this.ui.show('build')
  }

  /** Leave build mode, keeping the edited boat. */
  commitBuild() {
    if (!this.editor) return
    this.save.boat = cloneBp(this.editor.bp)
    platform.track('build_exit', { blocks_placed: this.buildPlaced, blocks_removed: this.buildRemoved, seconds: Math.round((performance.now() - this.buildStart) / 1000) })
    this.stage.scene.remove(this.editor.group)
    this.editor = null
    this.clampPassengers()
    persist(this.save)
  }

  /** "Testen": 5 s in still water, no damage. */
  startTest() {
    telemetry.send('build_test')
    if (!this.editor) return
    const bp = cloneBp(this.editor.bp)
    if (!bp.blocks.length) return
    this.editor.group.visible = false
    this.mode = 'test'
    this.testT = 5
    this.startRideInternal(bp, [], false)
    this.ui.show('test')
  }

  endTest() {
    this.clearRide()
    this.mode = 'build'
    if (this.editor) this.editor.group.visible = true
    this.ui.show('build')
  }

  openBoarding() {
    this.mode = 'board'
    this.clampPassengers()
    this.ui.show('board')
  }

  capacity() {
    const st = stats(this.save.boat)
    const seats = st.seats + st.cages * CAGE_SLOTS
    return { seats, deck: st.deckSpots, total: seats + st.deckSpots }
  }

  passengerList(): AnimalId[] {
    const out: AnimalId[] = []
    for (const a of this.save.animals) for (let i = 0; i < (this.passengers[a] ?? 0); i++) out.push(a)
    return out
  }

  clampPassengers() {
    const cap = this.capacity().total
    let n = 0
    for (const a of this.save.animals) {
      const v = Math.max(0, Math.min(this.passengers[a] ?? 0, cap - n))
      this.passengers[a] = v
      n += v
    }
  }

  /** One tap from the dock: last passengers (or a full boat of penguins) and go. */
  quickStart() {
    this.clampPassengers()
    if (!this.passengerList().length) {
      const cap = this.capacity()
      this.passengers = { penguin: Math.max(1, cap.seats) }
      this.clampPassengers()
    }
    this.startRide()
  }

  startRide() {
    this.clampPassengers()
    this.save.lastPassengers = { ...this.passengers }
    this.save.worldSwitchHint = 0 // seen on the dock once
    if (this.dockVisual) this.dockVisual.group.visible = false
    const animals = this.passengerList()
    this.mode = 'ride'
    this.obstacles.resetCoins()
    this.features.reset()
    this.startRideInternal(cloneBp(this.save.boat), animals, true)
    // brand-new player: the starter raft breaks after ~20 s, so the wreck → build lesson comes early
    this.fragile = this.save.rides === 0 && this.world === 1
    if (this.fragile) this.ride!.boat.damageMult = FIRST_RIDE_DAMAGE
    if (!this.endless && this.world === 1 && !this.save.penguinRescued) this.spawnStranded()
    const st = stats(this.save.boat)
    if (st.blocks >= 100 && meta.unlock(this.save, 'boat_100')) this.ui.toastAchievement('boat_100')
    telemetry.first('first_ride_start', { mode: this.endless ? 'endless' : 'adventure' })
    platform.track('run_start', { world: this.world, blocks: st.blocks, passengers: animals.length })
    platform.message('level_started', this.world)
    audio.music(`ride_${Math.min(4, this.world)}` as 'ride_1')
    this.ui.show('ride')
  }

  private startRideInternal(bp: Blueprint, animals: AnimalId[], current: boolean, atS?: number) {
    const dims = plateDims(this.save)
    const s = atS ?? this.river.dockS
    const pos = this.river.point(s, 0, -0.2)
    const yaw = -this.river.sample(s).th
    const boat = new Boat(this.phys, bp, dims, this.save.upgrades.hull, pos, yaw, animals, {
      onDamage: (i, amount, at) => this.onBlockDamage(i, amount, at),
      onDestroyed: (i, at) => this.onBlockDestroyed(i, at),
      onSplash: (at, v) => {
        this.particles.emit(at, 10, [0xffffff, 0xbfefff], { speed: 5, up: 4, size: 0.25 })
        audio.play(v > 8 ? 'waterfall' : 'splash', Math.min(1, v / 10))
      },
      onRiderLost: (ri) => this.onRiderLost(ri),
    })
    boat.current = current
    boat.s = s
    if (current) {
      const tan = this.river.tangent(s)
      const v0 = Math.max(this.river.sample(s).cur, this.river.spec.sections[0].current * SPEED_SCALE * 0.8)
      boat.body.setLinvel({ x: tan.x * v0, y: 0, z: tan.z * v0 }, true)
    }
    const visual = new BoatVisual(bp, dims)
    this.stage.scene.add(visual.group)
    const riderMeshes = boat.riders.map((r) => {
      const m = makeAnimal(r.animal)
      const b = boat.blocks[r.block]
      void b
      boat.riderLocal(boat.riders.indexOf(r), m.position)
      if (r.slot >= 0) m.scale.setScalar(0.85)
      visual.group.add(m)
      return m
    })
    this.ride = {
      boat, visual, riderMeshes, time: 0, section: 0, goldSections: 0, goldAnimals: 0, goldCoins: 0, coins: 0,
      checkpointS: s, sinkT: 0, stuckT: 0, stuckRef: s, repaired: this.ride?.repaired ?? false, ended: false,
      animals, hits: [], shake: 0, startedAt: performance.now(), frogJumped: new Set(), cannonCd: 0, bubble: null, boostFx: 0, speed: 0, stats: this.ride?.stats ?? { ticks: 0, steerTicks: 0, firstSteer: -1, hits: 0, boosts: 0, pads: 0, slalom: 0 },
    }
    this.acc = 0
  }

  clearRide() {
    this.dot.clear()
    if (this.stranded) { this.stranded.group.removeFromParent(); this.stranded = null }
    if (!this.ride) return
    this.ride.boat.dispose()
    this.stage.scene.remove(this.ride.visual.group)
    this.ride.visual.dispose()
    this.ride = null
    for (const d of this.debris) { this.phys.world.removeRigidBody(d.body); d.mesh.removeFromParent() }
    this.debris = []
    for (const s of this.swimmers) s.mesh.removeFromParent()
    this.swimmers = []
    for (const s of this.shots) s.mesh.removeFromParent()
    this.shots = []
  }

  // ================================================================ ride events
  private onBlockDamage(i: number, _amount: number, at: THREE.Vector3) {
    if (!this.ride) return
    if (this.mode === 'test') return
    const b = this.ride.boat.blocks[i]
    this.ride.visual.tint(i, new THREE.Color(0xff4040))
    this.ride.hits.push({ block: i, t: 0.15 })
    this.particles.emit(at, 5, [BLOCKS[b.def.id].color, 0xffffff], { speed: 4, up: 2.5, size: 0.14 })
    const snd = b.def.id === 'stone' ? 'hit_stone' : b.def.id === 'motor' || b.def.id === 'magnet' ? 'hit_metal' : 'hit_wood'
    audio.play(snd)
  }

  private onBlockDestroyed(i: number, at: THREE.Vector3) {
    const ride = this.ride
    if (!ride) return
    const b = ride.boat.blocks[i]
    ride.visual.hideBlock(i)
    this.particles.emit(at, 16, [blockColor(b.entry).getHex(), 0xffffff, 0x8a5a2b], { speed: 6, up: 4, size: 0.2, life: 1.1 })
    audio.play('break')
    vibrate(40, this.save.settings.vibration)
    // drifting debris for 3 s
    const q = ride.boat.quaternion()
    const body = this.phys.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic().setTranslation(at.x, at.y, at.z).setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }).setLinearDamping(0.5).setAngularDamping(0.5),
    )
    const lv = ride.boat.body.linvel()
    body.setLinvel({ x: lv.x + (Math.random() - 0.5) * 2, y: 2, z: lv.z + (Math.random() - 0.5) * 2 }, true)
    const c = this.phys.world.createCollider(RAPIER.ColliderDesc.cuboid(0.4, b.def.height / 2 - 0.05, 0.4).setMass(b.def.weight), body)
    this.phys.tag(c, { kind: 'debris' })
    const mesh = new THREE.Mesh(blockGeo(b.def.id), blockMat(b.def.id))
    mesh.scale.setScalar(0.85)
    this.stage.scene.add(mesh)
    this.debris.push({ body, mesh, life: 3, def: b.def })
    while (this.debris.length > MAX_DEBRIS) {
      const d = this.debris.shift()!
      this.phys.world.removeRigidBody(d.body)
      d.mesh.removeFromParent()
    }
  }

  private onRiderLost(ri: number) {
    const ride = this.ride
    if (!ride) return
    const m = ride.riderMeshes[ri]
    const wp = new THREE.Vector3()
    m.getWorldPosition(wp)
    m.removeFromParent()
    m.position.copy(wp)
    this.stage.scene.add(m)
    const proj = this.river.project(wp.x, wp.z, ride.boat.s)
    const side = proj.lat >= 0 ? 1 : -1
    const sm = this.river.sample(proj.s)
    const target = this.river.point(proj.s + 4, side * (sm.w / 2 + 1), 0.3)
    const lv = ride.boat.body.linvel()
    const rider = ride.boat.riders[ri]
    const canJump = rider.animal === 'frog' && !ride.frogJumped.has(ri)
    if (canJump) ride.frogJumped.add(ri)
    this.swimmers.push({ mesh: m, vel: new THREE.Vector3(lv.x * 0.6 + side * 2, 4, lv.z * 0.6), life: canJump ? 6 : 4, target, phase: 0, rejoin: canJump ? ri : -1, t: 0 })
    audio.play('animal_fall')
    this.ui.flashAnimals()
  }

  // ================================================================ loop
  private loop() {
    requestAnimationFrame(() => this.loop())
    const now = performance.now()
    const dt = Math.min(0.1, (now - this.last) / 1000)
    this.last = now
    this.stage.trackFps(dt)
    if (this.mode === 'ride' && !this.perfSent) {
      this.perfT += dt
      this.perfFrames++
      if (this.perfT > 10) {
        this.perfSent = true
        telemetry.send('perf', { fps: Math.round(this.perfFrames / this.perfT), quality: this.stage.quality, dpr: Math.round(this.stage.renderer.getPixelRatio() * 10) / 10, w: innerWidth, h: innerHeight, desktop: platform.isDesktop })
      }
    }
    const frozen = this.paused || this.userPaused || platform.paused
    if (!frozen) this.update(dt)
    this.stage.render()
  }

  private update(dt: number) {
    this.time += dt
    this.waterMat.uniforms.uTime.value = this.time
    this.fallsMat.uniforms.uTime.value = this.time
    this.waterMat.uniforms.uDetail.value = this.stage.quality === 'low' ? 0.3 : 1
    this.obstacles.update(this.time)
    this.features.update(this.time)
    this.env.update(this.time, this.stage.camera.position)
    if (this.river.mixed) this.updateThemeColors()
    this.riverGroup.traverse((o) => {
      if (o.userData.pulse) (o as THREE.Mesh).scale.setScalar(1 + Math.sin(this.time * 5) * 0.04)
    })
    if ((this.mode === 'ride' || this.mode === 'test') && this.ride && !this.ride.ended) {
      this.acc += dt
      let steps = 0
      while (this.acc >= FIXED_DT && steps < 5) {
        this.fixedStep()
        this.acc -= FIXED_DT
        steps++
      }
      if (steps === 5) this.acc = 0
      if (steps) this.updateRide(steps * FIXED_DT)
    } else if (this.ride && this.ride.ended && this.wreckT > 0) {
      // slow-motion wreck: debris keeps flying for a moment before the result screen
      this.wreckT -= dt
      this.acc += dt * 0.35
      while (this.acc >= FIXED_DT) { this.fixedStep(); this.acc -= FIXED_DT }
      this.syncBoatVisual()
    } else if (this.ride && this.ride.ended) {
      // keep visuals synced while the result screen is open
      this.syncBoatVisual()
    }
    this.updateDebris(dt)
    this.updateSwimmers(dt)
    this.particles.update(dt)
    if (this.mode === 'dock' || this.mode === 'board') this.animateDock()
    if (this.editor) this.editor.update(dt)
    if (this.chest) this.animateChest(dt)
    this.updateCamera(dt)
  }

  private fixedStep() {
    const ride = this.ride!
    const steer = this.steerInput()
    if (this.mode === 'ride') {
      ride.stats.ticks++
      if (steer !== 0) {
        ride.stats.steerTicks++
        if (ride.stats.firstSteer < 0) {
          ride.stats.firstSteer = ride.time
          telemetry.first('first_steer', { after_s: Math.round(ride.time * 10) / 10 })
        }
      }
    }
    const boost = this.boostQueued
    this.boostQueued = false
    const hadRocket = ride.boat.rocketTime > 0
    ride.boat.step(FIXED_DT, this.river, this.mode === 'ride' ? steer : 0, boost && this.mode === 'ride')
    if (!hadRocket && ride.boat.rocketTime > 0) {
      ride.stats.boosts++
      audio.play('rocket')
      this.ui.updateRideHud()
    }
    for (const d of this.debris) this.floatDebris(d)
    ride.boat.snapshot()
    this.phys.step()
    this.tameSwingHit(ride.boat)
    this.phys.events.drainCollisionEvents((h1, h2, started) => {
      if (!started || !this.ride || this.mode !== 'ride') return
      const b = ride.boat
      let bi = b.blockForCollider(h1), other = h2
      if (bi === undefined) { bi = b.blockForCollider(h2); other = h1 }
      if (bi === undefined) return
      const tag = this.phys.tags.get(other)
      if (!tag || tag.kind === 'block' || tag.kind === 'debris' || tag.kind === 'bed' || tag.kind === 'ramp') return
      const oc = this.phys.world.getCollider(other)
      const ov = new THREE.Vector3()
      const parent = oc?.parent()
      if (parent && parent.isKinematic()) {
        const v = parent.linvel()
        ov.set(v.x, v.y, v.z)
      }
      let normal: THREE.Vector3 | null = null
      const bc = this.phys.world.getCollider(h1 === other ? h2 : h1)
      if (bc && oc) {
        this.phys.world.contactPair(bc, oc, (manifold) => {
          const n = manifold.normal()
          if (n && (n.x || n.y || n.z)) normal = new THREE.Vector3(n.x, n.y, n.z)
        })
      }
      const speed = b.impact(bi, ov, normal, tag.kind === 'bank' ? 0.5 : tag.kind === 'obstacle' ? tag.mult ?? 1 : 1)
      if (tag.kind === 'obstacle' && tag.damage) {
        // crocodiles bite: fixed extra damage, always a hard hit
        b.damage(bi, tag.damage * (b.blocks[bi].def.id === 'rubber' ? 0.5 : 1))
        b.checkRiders(true)
        ride.shake = Math.min(0.6, ride.shake + 0.4)
        vibrate(80, this.save.settings.vibration)
      }
      if (speed > DAMAGE_MIN_SPEED) ride.stats.hits++
      if (speed > HARD_HIT_SPEED) {
        b.checkRiders(true)
        ride.shake = Math.min(0.6, ride.shake + 0.35)
        vibrate(60, this.save.settings.vibration)
      }
    })
  }

  /** A swinging log is kinematic and would fling the boat sky-high or onto the bank: cap what one step adds. */
  private tameSwingHit(boat: Boat) {
    if (!this.obstacles.swings.some((w) => Math.abs(w.s - boat.s) < 6)) return
    const v = boat.body.linvel(), pre = boat.pre.lin
    const tan = this.river.tangent(boat.s)
    const lateral = (x: number, z: number) => { const a = x * tan.x + z * tan.z; return { a, x: x - tan.x * a, z: z - tan.z * a } }
    const now = lateral(v.x, v.z), before = lateral(pre.x, pre.z)
    const side = Math.hypot(now.x, now.z), maxSide = Math.max(Math.hypot(before.x, before.z), 6)
    const k = side > maxSide ? maxSide / side : 1
    const vy = Math.min(v.y, Math.max(pre.y, 0) + 0.3, 2)
    if (k < 1 || vy < v.y) boat.body.setLinvel({ x: tan.x * now.a + now.x * k, y: vy, z: tan.z * now.a + now.z * k }, true)
    const av = boat.body.angvel(), am = Math.hypot(av.x, av.y, av.z)
    if (am > 2.5) boat.body.setAngvel({ x: av.x * 2.5 / am, y: av.y * 2.5 / am, z: av.z * 2.5 / am }, true)
  }

  private floatDebris(d: Debris) {
    const t = d.body.translation()
    const pr = this.river.project(t.x, t.z, this.ride?.boat.s ?? 0)
    const sm = this.river.sample(pr.s)
    const frac = Math.min(1, Math.max(0, (sm.lvl - (t.y - d.def.height / 2)) / d.def.height))
    if (frac <= 0) return
    const tan = this.river.tangent(pr.s)
    const v = d.body.linvel()
    d.body.applyImpulse({
      x: -(v.x - tan.x * sm.cur) * 3 * frac * FIXED_DT * d.def.weight,
      y: (d.def.buoyancy * frac * 9.81 - v.y * 4 * frac * d.def.weight) * FIXED_DT,
      z: -(v.z - tan.z * sm.cur) * 3 * frac * FIXED_DT * d.def.weight,
    }, true)
  }

  private updateDebris(dt: number) {
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i]
      d.life -= dt
      const t = d.body.translation(), r = d.body.rotation()
      d.mesh.position.set(t.x, t.y, t.z)
      d.mesh.quaternion.set(r.x, r.y, r.z, r.w)
      if (d.life < 0.5) d.mesh.scale.setScalar(Math.max(0.01, d.life / 0.5) * 0.85)
      if (d.life <= 0) {
        this.phys.world.removeRigidBody(d.body)
        d.mesh.removeFromParent()
        this.debris.splice(i, 1)
      }
    }
  }

  private updateSwimmers(dt: number) {
    for (let i = this.swimmers.length - 1; i >= 0; i--) {
      const s = this.swimmers[i]
      s.life -= dt
      const p = s.mesh.position
      const pr = this.river.project(p.x, p.z, 0)
      const lvl = this.river.levelAt(pr.s)
      if (s.phase === 0) {
        s.vel.y -= 9.8 * dt
        p.addScaledVector(s.vel, dt)
        s.mesh.rotation.x += dt * 8
        if (p.y < lvl) {
          s.phase = 1
          this.particles.emit(p.clone(), 8, 0xffffff, { speed: 3, up: 3, size: 0.18 })
          s.mesh.rotation.x = 0
        }
      } else if (s.rejoin >= 0 && this.ride) {
        // frog: one big leap back onto the boat
        s.t += dt
        const boat = this.ride.boat
        const r = boat.riders[s.rejoin]
        const b = boat.blocks[r.block]
        if (s.t > 0.7 && b.alive) {
          const dest = boat.worldOf(b.local.clone().add(new THREE.Vector3(0, 0.6, 0)))
          const k = Math.min(1, (s.t - 0.7) / 0.6)
          p.lerp(dest, k * 0.35 + 0.05)
          p.y += Math.sin(k * Math.PI) * 0.4
          if (k >= 1 || p.distanceTo(dest) < 0.4) {
            boat.reboard(s.rejoin)
            const m = this.ride.riderMeshes[s.rejoin]
            m.removeFromParent()
            boat.riderLocal(s.rejoin, m.position)
            m.rotation.set(0, 0, 0)
            m.scale.setScalar(1.25)
            this.ride.visual.group.add(m)
            this.particles.emit(dest, 8, [0x6cc551, 0xffffff], { speed: 3, up: 2, size: 0.15 })
            this.swimmers.splice(i, 1)
            continue
          }
        } else {
          p.y = lvl - 0.25 + Math.sin(this.time * 9) * 0.06
          if (!b.alive) s.rejoin = -1
        }
      } else {
        // paddle happily to the shore
        const dir = s.target.clone().sub(p).setY(0)
        const dist = dir.length()
        if (dist > 0.3) p.addScaledVector(dir.normalize(), Math.min(dist, 2.5 * dt))
        p.y = lvl - 0.25 + Math.sin(this.time * 9) * 0.06
        s.mesh.rotation.y = Math.atan2(-dir.x, -dir.z)
        s.mesh.rotation.z = Math.sin(this.time * 9) * 0.25
      }
      if (s.life < 0.5) s.mesh.scale.setScalar(Math.max(0.01, s.life / 0.5))
      if (s.life <= 0) {
        s.mesh.removeFromParent()
        this.swimmers.splice(i, 1)
      }
    }
  }

  private syncBoatVisual() {
    const ride = this.ride!
    const t = ride.boat.body.translation(), r = ride.boat.body.rotation()
    ride.visual.group.position.set(t.x, t.y, t.z)
    ride.visual.group.quaternion.set(r.x, r.y, r.z, r.w)
  }

  private updateRide(dt: number) {
    const ride = this.ride!
    const boat = ride.boat
    ride.time += dt
    this.syncBoatVisual()
    // restore damage tint
    for (let i = ride.hits.length - 1; i >= 0; i--) {
      ride.hits[i].t -= dt
      if (ride.hits[i].t <= 0) {
        const b = boat.blocks[ride.hits[i].block]
        if (b.alive) ride.visual.tint(ride.hits[i].block, blockColor(b.entry))
        ride.hits.splice(i, 1)
      }
    }
    // animals wobble with the waves
    ride.riderMeshes.forEach((m, i) => {
      if (!boat.riders[i].aboard) return
      m.rotation.z = Math.sin(this.time * 3 + i) * 0.12
      boat.riderLocal(i, m.position)
      m.position.y += Math.abs(Math.sin(this.time * 6 + i)) * 0.04
    })
    // wake: foam at the stern corners and spray when steering
    {
      const lv = boat.body.linvel()
      const speed = Math.hypot(lv.x, lv.z)
      ride.speed = speed
      if (boat.rocketTime > 0) ride.boostFx = Math.max(ride.boostFx, 0.8)
      ride.boostFx = Math.max(0, ride.boostFx - dt * 1.2)
      if (speed > 2 && boat.topAboveWater(this.river) > -0.5 && this.stage.quality !== 'low') {
        // the hull's real outline (the plate can be much bigger than the boat)
        let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9
        for (const b of boat.blocks) {
          if (!b.alive) continue
          x0 = Math.min(x0, b.local.x); x1 = Math.max(x1, b.local.x); z0 = Math.min(z0, b.local.z); z1 = Math.max(z1, b.local.z)
        }
        const lvl = this.river.levelAt(boat.s)
        for (const side of [-1, 1]) {
          if (Math.random() > Math.min(1, speed / 8)) continue
          const p = boat.worldOf(new THREE.Vector3(side < 0 ? x0 - 0.2 : x1 + 0.2, 0, z1 + 0.6))
          p.y = lvl + 0.05
          this.particles.emit(p, 1, [0xffffff, 0xe8fbff], { speed: 0.8, up: 0.6, size: 0.28, life: 0.7, gravity: 1.5 })
        }
        if (this.steering !== 0 && Math.random() < 0.6) {
          const p = boat.worldOf(new THREE.Vector3(this.steering < 0 ? x0 - 0.5 : x1 + 0.5, 0, z0))
          p.y = lvl + 0.1
          this.particles.emit(p, 1, 0xffffff, { speed: 2.5, up: 2.2, size: 0.18, life: 0.5 })
        }
      }
    }
    // rocket flame
    if (boat.rocketTime > 0) {
      for (const b of boat.blocks) {
        if (!b.alive || b.def.id !== 'rocket') continue
        const back = new THREE.Vector3(0, 0, 0.7).applyAxisAngle(new THREE.Vector3(0, 1, 0), -b.entry[4] * Math.PI / 2).add(b.local)
        this.particles.emit(boat.worldOf(back), 2, [0xffb02e, 0xff6a2e, 0xfff1a0], { speed: 1, up: 0.5, size: 0.22, life: 0.35, gravity: 0 })
      }
    }
    if (this.mode === 'test') {
      this.testT -= dt
      this.ui.updateTest(this.testT, stats(this.editor?.bp ?? this.save.boat), boat.topAboveWater(this.river))
      if (this.testT <= 0) this.endTest()
      return
    }
    boat.checkRiders(false)
    this.updateCannons(dt)
    this.updateShieldBubble(dt)
    this.updateHeat(dt)
    // endless river: keep enough sections ahead of the boat
    if (this.endless && ride.section >= this.river.sectionStarts.length - ENDLESS_AHEAD) this.extendEndless()
    // checkpoints
    const starts = this.river.sectionStarts
    while (ride.section < starts.length && boat.s >= starts[ride.section]) {
      ride.section++
      const wf = this.wf
      const gwf = this.endless ? WORLD_FACTOR[this.river.themeAt(boat.s).id - 1] ?? wf : wf
      ride.goldSections += sectionGold(this.endless ? Math.min(ride.section, 10) : ride.section) * gwf * (this.endless ? 0.6 : 1)
      const aboard = boat.riders.filter((r) => r.aboard)
      for (const r of aboard) ride.goldAnimals += GOLD_PER_ANIMAL_CHECKPOINT * wf * (r.seated ? 1 : DECK_BONUS)
      ride.checkpointS = starts[ride.section - 1] + 2
      boat.resetShields()
      platform.track('section_reached', { world: this.world, section: ride.section })
      audio.play('checkpoint')
      this.particles.emit(this.river.point(starts[ride.section - 1], 0, 4.5), 30, [0xffd34d, 0xe5533d, 0x47b6e6, 0x6cc551], { speed: 8, up: 3, size: 0.22, life: 1.4 })
      this.ui.toastGold(sectionGold(ride.section) * wf + aboard.length * GOLD_PER_ANIMAL_CHECKPOINT * wf)
      if (!this.endless) this.ui.toast(this.ui.sectionNameText(this.world, ride.section))
      if (!this.endless && ride.section > (this.save.bestSection[this.world] ?? 0)) this.ui.toast(this.ui.sectionReachedText(ride.section))
    }
    // speed pads
    for (const pad of this.features.pads) {
      if (pad.used || boat.s < pad.s - 1.5 || boat.s > pad.s + 2) continue
      if (Math.abs(boat.lat - pad.lat) > 2.8) continue
      pad.used = true
      ride.stats.pads++
      const tan = this.river.tangent(boat.s)
      const m = boat.body.mass()
      boat.body.applyImpulse({ x: tan.x * m * 7, y: m * 0.8, z: tan.z * m * 7 }, true)
      ride.boostFx = 1
      audio.play('rocket')
      this.particles.emit(ride.visual.group.position.clone(), 18, [0xffd34d, 0xffffff], { speed: 6, up: 3, size: 0.2, life: 0.6 })
    }
    // buoy slalom: pass between the buoys for bonus gold
    for (const g of this.features.gates) {
      if (g.passed || g.missed || boat.s < g.s || boat.s > g.s + 6) continue
      if (Math.abs(boat.lat - g.lat) < g.gap / 2) {
        g.passed = true
        ride.stats.slalom++
        ride.goldCoins += 3 * this.wf
        audio.play('coin')
        this.ui.toastGold(3 * this.wf)
        const group = this.features.gates.filter((x) => x.group === g.group)
        if (group.every((x) => x.passed)) {
          ride.goldCoins += 10 * this.wf
          this.ui.toast(this.ui.slalomPerfectText(10 * this.wf), 'gold')
        }
      } else g.missed = true
    }
    this.updateStranded(dt)
    // coins & magnet
    this.collectCoins(dt)
    // end conditions
    if (boat.s >= this.river.finishS) return this.endRide('finish')
    if (boat.aliveCount < MIN_BLOCKS) return this.endRide('destroyed')
    if (boat.topAboveWater(this.river) < 0) ride.sinkT += dt
    else ride.sinkT = 0
    if (ride.sinkT > SINK_TIME) return this.endRide('sunk')
    if (ride.time > 3) {
      if (boat.s - ride.stuckRef > STUCK_DIST) { ride.stuckRef = boat.s; ride.stuckT = 0 }
      else ride.stuckT += dt
      if (ride.stuckT > STUCK_TIME) return this.endRide('stuck')
    }
    this.stage.follow(this.ride!.visual.group.position)
    this.ui.updateRideHud()
  }

  private shots: Shot[] = []

  private themeSky = new THREE.Color()
  private themeFog = new THREE.Color()
  private musicTheme = 0

  /** Mixed rivers: sky, fog and music follow the section the camera is in. */
  private updateThemeColors() {
    const s = this.ride ? this.ride.boat.s : this.river.dockS
    this.river.palColor(s, 'sky', this.themeSky)
    this.river.palColor(s, 'fog', this.themeFog)
    ;(this.stage.scene.background as THREE.Color).copy(this.themeSky)
    ;(this.stage.scene.fog as THREE.Fog).color.copy(this.themeFog)
    this.env.setColors(this.themeSky, this.themeFog)
    if (this.ride && this.mode === 'ride') {
      const id = Math.min(4, this.river.themeAt(s + 5).id)
      if (id !== this.musicTheme) { this.musicTheme = id; audio.music(`ride_${id}` as 'ride_1') }
    }
  }

  private perfSent = false
  private perfT = 0
  private perfFrames = 0
  private dot = new Map<number, number>()

  /** Damage over time, applied in chunks so effects don't fire every frame. */
  private addDot(i: number, amount: number) {
    const v = (this.dot.get(i) ?? 0) + amount
    if (v >= 4) { this.ride!.boat.damage(i, v); this.dot.set(i, 0) } else this.dot.set(i, v)
  }

  private updateHeat(dt: number) {
    const ride = this.ride!
    const boat = ride.boat
    const wp = new THREE.Vector3()
    const heatFactor = (id: BlockId) => (FIREPROOF.includes(id) ? 0 : HEAT_RESISTANT.includes(id) ? 0.4 : 1)
    for (const p of this.obstacles.fireImpacts) {
      this.particles.emit(p.clone().add(new THREE.Vector3(0, 0.4, 0)), 22, [0xff6a1a, 0xffb02e, 0x3a3a3a], { speed: 7, up: 6, size: 0.28, life: 1 })
      audio.play('splash')
      let hit = false
      boat.blocks.forEach((b, i) => {
        if (!b.alive) return
        if (boat.worldOf(b.local, wp).distanceTo(p) > 2.2) return
        hit = true
        const f = heatFactor(b.def.id)
        if (f) boat.damage(i, FIREBALL_DAMAGE * f)
        boat.ignite(i)
      })
      if (hit) { boat.checkRiders(true); ride.shake = Math.min(0.6, ride.shake + 0.4); vibrate(70, this.save.settings.vibration) }
    }
    for (const g of this.obstacles.geysers) {
      if (!g.erupting) continue
      boat.blocks.forEach((b, i) => {
        if (!b.alive) return
        boat.worldOf(b.local, wp)
        if (Math.hypot(wp.x - g.pos.x, wp.z - g.pos.z) > g.r + 0.6 || wp.y > g.pos.y + 6) return
        const f = heatFactor(b.def.id)
        if (f) this.addDot(i, GEYSER_DPS * f * dt)
        boat.ignite(i)
      })
    }
    const lvl = this.river.levelAt(boat.s)
    boat.blocks.forEach((b, i) => {
      if (!b.alive) return
      if (b.burnT > 0) {
        b.burnT -= dt
        boat.worldOf(b.local, wp)
        if (wp.y < lvl - 0.2) b.burnT = 0 // doused
        this.addDot(i, BURN_DPS * dt)
        if (Math.random() < dt * 14) this.particles.emit(wp.clone().add(new THREE.Vector3(0, 0.5, 0)), 1, [0xff8a1a, 0xffc02e, 0xff4a1a], { speed: 0.6, up: 1.5, size: 0.25, life: 0.5, gravity: -2 })
      }
      if (this.river.themeAt(boat.s).heat && b.def.id === 'ice') this.addDot(i, ICE_MELT_DPS * dt)
    })
  }

  private updateShieldBubble(dt: number) {
    const ride = this.ride!
    const b = ride.boat
    if (b.shieldHit <= 0 && !ride.bubble) return
    if (!ride.bubble) {
      const [w, l, h] = plateDims(this.save)
      const m = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), new THREE.MeshBasicMaterial({ color: 0x7fd8ff, transparent: true, opacity: 0, depthWrite: false }))
      m.scale.set(w * 0.75, h * 0.6 + 1, l * 0.75)
      m.position.y = 0.8
      ride.visual.group.add(m)
      ride.bubble = m
    }
    b.shieldHit = Math.max(0, b.shieldHit - dt)
    ;(ride.bubble.material as THREE.MeshBasicMaterial).opacity = b.shieldHit * 0.9
  }

  private updateCannons(dt: number) {
    const ride = this.ride!
    const boat = ride.boat
    ride.cannonCd -= dt
    const cannons = boat.blocks.filter((b) => b.alive && b.def.id === 'cannon')
    if (cannons.length && ride.cannonCd <= 0) {
      const center = ride.visual.group.position
      const target = this.obstacles.crocs.find((c) => {
        if (!c.alive || this.shots.some((s) => s.croc === c)) return false
        const ds = c.s - boat.s
        return ds > 2 && ds < CANNON_RANGE && c.mesh.position.distanceTo(center) < CANNON_RANGE
      })
      if (target) {
        const cb = cannons[Math.floor(Math.random() * cannons.length)]
        const from = boat.worldOf(cb.local.clone().add(new THREE.Vector3(0, 0.3, -0.6)))
        const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 6), new THREE.MeshLambertMaterial({ color: 0x222831 }))
        mesh.position.copy(from)
        this.stage.scene.add(mesh)
        this.shots.push({ mesh, from, to: target.mesh.position.clone(), t: 0, croc: target })
        this.particles.emit(from, 8, [0xdddddd, 0xffb02e], { speed: 2, up: 1.5, size: 0.2, life: 0.5, gravity: -1 })
        audio.play('hit_metal')
        ride.cannonCd = CANNON_COOLDOWN / cannons.length
      }
    }
    for (let i = this.shots.length - 1; i >= 0; i--) {
      const s = this.shots[i]
      s.t += dt / 0.45
      s.to.copy(s.croc.mesh.position)
      s.mesh.position.lerpVectors(s.from, s.to, Math.min(1, s.t))
      s.mesh.position.y += Math.sin(Math.min(1, s.t) * Math.PI) * 2
      if (s.t >= 1) {
        s.croc.alive = false
        s.croc.collider.setEnabled(false)
        this.particles.emit(s.to.clone().add(new THREE.Vector3(0, 0.5, 0)), 16, [0xffffff, 0xbfefff, 0x4d7a2a], { speed: 5, up: 5, size: 0.25 })
        audio.play('splash')
        s.mesh.removeFromParent()
        s.mesh.geometry.dispose()
        this.shots.splice(i, 1)
      }
    }
  }

  private collectCoins(dt: number) {
    const ride = this.ride!
    const boat = ride.boat
    const magnets = boat.blocks.filter((b) => b.alive && b.def.id === 'magnet').length
    const range = magnets ? magnetRange(this.save.upgrades.magnetRange) : 0
    const center = ride.visual.group.position
    const wp = new THREE.Vector3()
    for (const c of this.obstacles.coins) {
      if (c.taken) continue
      const d = c.pos.distanceTo(center)
      if (d > 25) continue
      if (magnets && d < range) {
        c.pulled = true
      }
      if (c.pulled) c.pos.lerp(center, Math.min(1, dt * 6))
      let hit = d < 1.2
      if (!hit) for (const b of boat.blocks) {
        if (!b.alive) continue
        if (boat.worldOf(b.local, wp).distanceTo(c.pos) < 1.15) { hit = true; break }
      }
      if (hit) {
        c.taken = true
        ride.coins++
        ride.goldCoins += c.value * this.wf
        audio.play('coin', 0.6)
        this.particles.emit(c.pos.clone(), 5, [0xffd34d, 0xfff1a0], { speed: 2, up: 2, size: 0.12, life: 0.5 })
      }
    }
  }

  endRide(reason: EndReason) {
    const ride = this.ride
    if (!ride || ride.ended) return
    ride.ended = true
    const aboard = ride.boat.riders.filter((r) => r.aboard)
    let arrival = 0
    if (reason === 'finish') for (const r of aboard) arrival += ANIMALS[r.animal].arrivalBonus * (r.seated ? 1 : DECK_BONUS) * this.wf
    const prevBest = this.save.bestSection[this.world] ?? 0
    const reached = reason === 'finish' ? 10 : ride.section
    const res: RideResult = {
      reason,
      section: reached,
      sectionGold: Math.round(ride.goldSections),
      animalGold: Math.round(ride.goldAnimals),
      coinGold: Math.round(ride.goldCoins * (ride.animals.includes('hamster') ? 2 : 1)),
      arrivalGold: Math.round(arrival),
      rescued: reason === 'finish' ? aboard.length : 0,
      passengers: ride.animals.length,
      time: ride.time,
      total: 0,
      doubled: false,
      newBest: this.endless ? Math.max(0, ride.boat.s) > (this.save.endlessBest[this.world] ?? 0) : reached > prevBest,
      distance: Math.max(0, Math.round(ride.boat.s)),
      endless: this.endless,
      canRepair: reason !== 'finish' && reason !== 'quit' && !ride.repaired,
      coins: ride.coins,
      noBlockLoss: ride.boat.aliveCount === ride.boat.blocks.length && !ride.repaired,
      sectionsThisRide: ride.section,
    }
    const golds = ride.boat.blocks.filter((b) => b.def.id === 'gold').length
    res.goldBonus = Math.min(GOLD_BLOCK_MAX, golds * GOLD_BLOCK_BONUS)
    res.total = Math.round((res.sectionGold + res.animalGold + res.coinGold + res.arrivalGold) * (1 + res.goldBonus))
    res.paid = ride.paid
    this.result = res
    this.mode = 'result'
    // sent when the ride ends, so it isn't lost if the tab closes on the result screen
    const st = ride.stats
    telemetry.send('run_end', {
      reason, world: this.world, section: res.section, passengers_saved: res.rescued, passengers: res.passengers,
      gold: res.total, endless: this.endless, distance: Math.max(0, Math.round(ride.boat.s)),
      duration: Math.round(ride.time), steer_pct: st.ticks ? Math.round(st.steerTicks / st.ticks * 100) : 0,
      first_steer_s: st.firstSteer < 0 ? -1 : Math.round(st.firstSteer * 10) / 10,
      hits: st.hits, blocks_lost: ride.boat.blocks.length - ride.boat.aliveCount, boosts: st.boosts, pads: st.pads, slalom_gates: st.slalom,
      coins: ride.coins, repaired: ride.repaired, ride_no: this.save.rides + 1, fragile: this.fragile,
    })
    const wreck = reason === 'destroyed' || reason === 'sunk' || reason === 'stuck'
    // first wreck before the player has ever built: the captain hands out stone for the first upgrade
    if (wreck && !this.save.giftStone && this.save.tutorial < 4) {
      this.save.giftStone = true
      this.save.inventory.stone = (this.save.inventory.stone ?? 0) + GIFT_STONE
      res.gift = GIFT_STONE
      telemetry.send('gift_stone', { n: GIFT_STONE, reason })
    }
    platform.message(reason === 'finish' ? 'level_completed' : 'level_failed', this.world)
    // bank everything right away: closing the game on the result screen must not lose the ride
    this.commitResult(res, ride.repaired)
    if (reason === 'finish') {
      audio.music('victory')
      this.particles.emit(ride.visual.group.position.clone().add(new THREE.Vector3(0, 3, 0)), 80, [0xffd34d, 0xe5533d, 0x47b6e6, 0x6cc551, 0xff6fa8], { speed: 10, up: 7, size: 0.25, life: 2 })
    }
    if (wreck) {
      // a short, loud wreck moment that says why, then the result screen
      const at = ride.visual.group.position.clone().add(new THREE.Vector3(0, 1, 0))
      if (reason === 'destroyed') {
        this.particles.emit(at, 70, [0xc98a4b, 0x8a5a2b, 0xe0a86a, 0xffffff], { speed: 9, up: 6, size: 0.3, life: 1.6 })
        audio.play('break')
      } else this.particles.emit(at, 30, [0xffffff, 0xbfefff], { speed: 5, up: 5, size: 0.3, life: 1.2 })
      ride.shake = 0.8
      vibrate(160, this.save.settings.vibration)
      this.wreckT = WRECK_TIME
      this.acc = 0
      this.ui.showWreck(reason)
      setTimeout(() => {
        this.wreckT = 0
        if (this.mode === 'result' && this.result === res) this.ui.show('result')
      }, WRECK_TIME * 1000)
    } else this.ui.show('result')
  }

  /** Leaving the result screen (progress is already banked when the ride ends). */
  finalizeResult() {
    const res = this.result
    if (!res) return
    if (!res.committed) this.commitResult(res, false)
    this.result = null
  }

  /** Rewarded "Gold x2": pay the ride's gold a second time and save at once. */
  doubleResult() {
    const res = this.result
    if (!res || res.doubled) return
    res.doubled = true
    this.save.gold += res.total // matches the "total ×2" shown on the result screen
    persist(this.save)
  }

  /** Bank gold & progress and save. */
  private commitResult(res: RideResult, continued: boolean) {
    res.committed = true
    const paid = res.paid ?? { gold: 0, coins: 0, sections: 0 }
    const s = this.save
    s.gold += Math.max(0, res.total - paid.gold)
    if (!continued) s.rides++
    s.rescued += res.rescued
    // board is "animals rescued (total)" with best-score mode: send the lifetime total
    if (res.rescued > 0) platform.submitScore('animals_rescued', s.rescued)
    if (res.endless) {
      platform.submitScore('endless_distance', res.distance)
      if (res.distance > (s.endlessBest[this.world] ?? 0)) s.endlessBest[this.world] = res.distance
      platform.track('endless_end', { world: this.world, distance: res.distance, reason: res.reason })
    }
    const nextWasOpen = this.isWorldOpen(this.world + 1)
    if (!res.endless && res.section > (s.bestSection[this.world] ?? 0)) s.bestSection[this.world] = res.section
    if (!res.endless && !nextWasOpen && WORLDS[this.world] && (res.section >= WORLD_UNLOCK_SECTION || res.reason === 'finish')) {
      this.ui.toastWorldUnlocked(this.world + 1)
      if (res.reason !== 'finish') platform.track('world_unlocked', { world: this.world + 1 })
    }
    const firstHarbor = !res.endless && res.reason === 'finish' && !s.harborReached.includes(this.world)
    if (res.reason === 'finish' && !res.endless) {
      if (firstHarbor) {
        this.clearedWorld = this.world
        s.harborReached.push(this.world)
        platform.track('world_unlocked', { world: this.world + 1 })
      }
      if (!s.bestTime[this.world] || res.time < s.bestTime[this.world]) s.bestTime[this.world] = res.time
    }
    // tasks & achievements
    meta.progress('coin_collected', Math.max(0, res.coins - paid.coins))
    meta.progress('section_reached', Math.max(0, res.sectionsThisRide - paid.sections))
    meta.progress('animal_rescued', res.rescued)
    if (res.reason === 'finish' && res.rescued === res.passengers && res.passengers > 0) meta.progress('harbor_no_loss', 1)
    const got: string[] = []
    const un = (id: string) => { if (meta.unlock(s, id)) got.push(id) }
    un('first_ride')
    for (const w of s.harborReached) if (w <= 4) un('harbor_' + w)
    if (s.rescued >= 100) un('rescued_100')
    if (s.rescued >= 1000) un('rescued_1000')
    if (s.rescued >= 10000) un('rescued_10000')
    if (res.reason === 'finish' && res.noBlockLoss) un('harbor_no_block_loss')
    if (res.reason === 'finish' && res.rescued >= 8) un('harbor_8_animals')
    for (const id of got) this.ui.toastAchievement(id)
    persist(s)
  }

  private spawnStranded() {
    const s = 8, lat = 3.2
    const group = new THREE.Group()
    // a penguin in an orange life ring: clearly something to pick up, not an obstacle (no collider)
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.2, 8, 20), new THREE.MeshLambertMaterial({ color: 0xff6a2a, flatShading: true }))
    ring.rotation.x = -Math.PI / 2
    ring.position.y = 0.12
    group.add(ring)
    const stripes = new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true })
    for (let i = 0; i < 4; i++) {
      const st = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.215, 8, 3, Math.PI / 9), stripes)
      st.rotation.set(-Math.PI / 2, 0, i * Math.PI / 2)
      st.position.y = 0.12
      group.add(st)
    }
    // pulsing gold circle on the water, like a pickup
    const glow = new THREE.Mesh(new THREE.RingGeometry(1.25, 1.5, 32), new THREE.MeshBasicMaterial({ color: 0xffd34d, transparent: true, opacity: 0.8, depthWrite: false }))
    glow.rotation.x = -Math.PI / 2
    glow.position.y = 0.06
    glow.userData.pickupGlow = true
    group.add(glow)
    const animal = makeAnimal('penguin')
    animal.position.y = 0.35
    group.add(animal)
    group.position.copy(this.river.point(s, lat, 0))
    this.stage.scene.add(group)
    this.stranded = { group, animal, s, state: 'wait', t: 0, from: new THREE.Vector3() }
  }

  /** Pass close to the stranded penguin: it hops aboard, +gold. Missing it costs nothing. */
  private updateStranded(dt: number) {
    const st = this.stranded, ride = this.ride
    if (!st || !ride || st.state === 'done') return
    const boatPos = ride.visual.group.position
    if (st.state === 'wait') {
      st.animal.position.y = 0.35 + Math.abs(Math.sin(this.time * 5)) * 0.18 // bobs and waves
      st.animal.rotation.y = Math.sin(this.time * 3) * 0.5
      st.group.position.y = this.river.point(st.s, 0, 0).y + Math.sin(this.time * 2.2) * 0.06 // floats on the water
      for (const c of st.group.children) if (c.userData.pickupGlow) {
        const k = (this.time * 1.4) % 1
        c.scale.setScalar(0.8 + k * 0.6)
        ;((c as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = 0.85 * (1 - k)
      }
      const at = st.group.localToWorld(st.animal.position.clone())
      if (at.distanceTo(boatPos) < 3.5) {
        st.state = 'fly'
        st.t = 0
        for (const c of st.group.children) if (c.userData.pickupGlow) c.visible = false
        st.from.copy(at)
        st.group.attach(st.animal)
        this.stage.scene.attach(st.animal)
        const gold = 15 * this.wf
        ride.goldAnimals += gold
        this.save.penguinRescued = true // a one-time welcome, saved with the ride result
        audio.play('checkpoint')
        this.particles.emit(at.clone().add(new THREE.Vector3(0, 0.5, 0)), 24, [0xffd34d, 0xffffff, 0x47b6e6], { speed: 5, up: 4, size: 0.2, life: 0.9 })
        this.ui.toast(this.ui.rescueText(gold), 'gold')
        telemetry.send('stranded_rescued', { t: Math.round(ride.time * 10) / 10 })
      } else {
        // passed it (more than 6 m behind the raft along the river): no rescue this time
        const ahead = at.clone().sub(boatPos).dot(this.river.tangent(ride.boat.s))
        if (ahead < -6) st.state = 'done'
      }
      return
    }
    // fly: arc onto the raft, then vanish into the crew
    st.t += dt / 0.55
    const k = Math.min(1, st.t)
    st.animal.position.lerpVectors(st.from, boatPos, k).add(new THREE.Vector3(0, Math.sin(k * Math.PI) * 2.2 + 0.6, 0))
    st.animal.scale.setScalar(1 - k * 0.6)
    if (k >= 1) { st.animal.removeFromParent(); st.state = 'done' }
  }

  /** Rewarded "Repair & continue": fresh boat at the last checkpoint. */
  repairAndContinue() {
    const ride = this.ride
    if (!ride) return
    const prev = this.result
    const paid = prev ? { gold: prev.total, coins: prev.coins, sections: prev.sectionsThisRide } : undefined
    const keep = { section: ride.section, goldSections: ride.goldSections, goldAnimals: ride.goldAnimals, goldCoins: ride.goldCoins, coins: ride.coins, time: ride.time, paid }
    const animals = ride.boat.riders.filter((r) => r.aboard).map((r) => r.animal)
    const allAnimals = ride.animals
    const s = ride.checkpointS
    this.clearRide()
    this.startRideInternal(cloneBp(this.save.boat), animals, true, s)
    const r = this.ride!
    Object.assign(r, keep)
    r.repaired = true
    r.animals = allAnimals
    r.stuckRef = s
    this.result = null
    this.mode = 'ride'
    this.ui.show('ride')
  }

  goToHarbor() {
    this.mode = 'harbor'
    this.clearRide()
    if (this.chest) {
      const p = this.river.point(this.river.harborStart + 20, 9, 1.1)
      this.chest.position.copy(p)
      this.chest.rotation.y = -this.river.sample(this.river.harborStart + 20).th - Math.PI / 2
      this.chest.visible = true
      this.chest.userData.open = 0
      this.chest.userData.opening = false
    }
    this.ui.show('harbor')
  }

  openChest(): Find {
    const f = harborChest(this.save, this.world)
    applyFind(this.save, f)
    this.lastFind = f
    if (this.chest) this.chest.userData.opening = true
    audio.play('chest')
    const p = this.chest ? this.chest.position.clone().add(new THREE.Vector3(0, 1.5, 0)) : new THREE.Vector3()
    this.particles.emit(p, 60, [0xffd34d, 0xe5533d, 0x47b6e6, 0x6cc551, 0xff6fa8], { speed: 7, up: 8, size: 0.2, life: 2 })
    persist(this.save)
    return f
  }

  bonusFind(): Find {
    const f: Find = { gold: 0, blocks: blockPack(this.save, 6), parts: [] }
    applyFind(this.save, f)
    persist(this.save)
    return f
  }

  leaveHarbor(nextWorld?: number) {
    if (this.chest) this.chest.visible = false
    platform.interstitial('world_change')
    // first time through a world: carry on into the next one and point at the world changer
    const auto = this.clearedWorld && this.isWorldOpen(this.clearedWorld + 1) ? this.clearedWorld + 1 : 0
    this.clearedWorld = 0
    const target = nextWorld ?? auto
    if (target && this.isWorldOpen(target)) this.setWorld(target)
    if (auto && target === auto) {
      this.save.worldSwitchHint = auto
      this.save.worldHintSeen = Math.max(this.save.worldHintSeen ?? 1, auto)
      persist(this.save)
      telemetry.send('world_auto_switch', { world: auto })
    }
    this.enterDock()
  }

  private makeChest() {
    const g = new THREE.Group()
    const wood = new THREE.MeshLambertMaterial({ color: 0xc98a4b, flatShading: true })
    const gold = new THREE.MeshLambertMaterial({ color: 0xffc928, emissive: 0x553300 })
    const base = new THREE.Mesh(new THREE.BoxGeometry(2, 1.1, 1.3), wood)
    base.position.y = 0.55
    const lidPivot = new THREE.Group()
    lidPivot.position.set(0, 1.1, 0.65)
    const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.65, 2, 10, 1, false, 0, Math.PI), wood)
    lid.rotation.z = Math.PI / 2
    lid.position.z = -0.65
    lidPivot.add(lid)
    const lock = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.45, 0.1), gold)
    lock.position.set(0, 0.95, -0.68)
    const pile = new THREE.Mesh(new THREE.SphereGeometry(0.8, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), gold)
    pile.scale.set(1.1, 0.4, 0.7)
    pile.position.y = 1.0
    g.add(base, lidPivot, lock, pile)
    g.userData.lid = lidPivot
    g.visible = false
    this.chest = g
    this.stage.scene.add(g)
  }

  private animateChest(dt: number) {
    const c = this.chest!
    if (!c.visible) return
    if (c.userData.opening) c.userData.open = Math.min(1, c.userData.open + dt * 1.5)
    const lid = c.userData.lid as THREE.Group
    lid.rotation.x = -c.userData.open * 1.9
    c.scale.setScalar(1 + (c.userData.opening ? 0 : Math.sin(this.time * 4) * 0.03))
  }

  private animateDock() {
    if (!this.dockVisual) return
    const { pos, yaw } = this.dockTransform()
    const g = this.dockVisual.group
    g.position.copy(pos).add(new THREE.Vector3(0, -0.45 + Math.sin(this.time * 1.4) * 0.06, 0))
    g.rotation.set(Math.sin(this.time * 1.1) * 0.025, yaw, Math.sin(this.time * 0.9) * 0.03)
    this.dockVisual.group.visible = true
    this.dockAnimals.forEach((a, i) => { a.rotation.z = Math.sin(this.time * 2 + i) * 0.1 })
    this.stage.follow(g.position)
  }

  // ================================================================ camera
  snapCamera() {
    this.updateCamera(1, true)
  }

  private updateCamera(dt: number, snap = false) {
    const cam = this.stage.camera
    if (!this.ride && cam.fov !== 55) { cam.fov = 55; cam.updateProjectionMatrix() }
    const portrait = this.stage.aspect < 1
    const desired = new THREE.Vector3()
    const look = new THREE.Vector3()
    if (this.mode === 'build' || (this.mode === 'test' && !this.ride)) {
      const c = this.editor?.group.position ?? this.dockTransform().pos
      const yawBase = this.dockTransform().yaw
      const h = plateDims(this.save)[2] / 2
      look.copy(c).add(new THREE.Vector3(0, h * 0.6, 0))
      const d = this.orbit.dist * (portrait ? 1.35 : 1)
      const yw = this.orbit.yaw + yawBase
      desired.set(
        look.x + Math.sin(yw) * Math.cos(this.orbit.pitch) * d,
        look.y + Math.sin(this.orbit.pitch) * d,
        look.z + Math.cos(yw) * Math.cos(this.orbit.pitch) * d,
      )
      this.stage.follow(c)
      snap = true
    } else if ((this.mode === 'ride' || this.mode === 'test' || this.mode === 'result') && this.ride) {
      const p = this.ride.visual.group.position
      const tan = this.river.tangent(this.ride.boat.s + 3)
      const dims = plateDims(this.save)
      const lv = this.ride.boat.body.linvel()
      const speed = Math.hypot(lv.x, lv.z)
      const dist = (10 + dims[1] * 0.4 + speed * 0.35) * (portrait ? 1.5 : 1)
      const height = (5.5 + dims[1] * 0.2 + speed * 0.15) * (portrait ? 1.4 : 1)
      const fov = 55 + Math.min(14, speed * 1.1) + this.ride.boostFx * 10
      if (Math.abs(cam.fov - fov) > 0.05) { cam.fov += (fov - cam.fov) * Math.min(1, dt * 3); cam.updateProjectionMatrix() }
      desired.copy(p).addScaledVector(tan, -dist).add(new THREE.Vector3(0, height, 0))
      // stay above the water upstream of a waterfall
      const camS = this.ride.boat.s - dist
      desired.y = Math.max(desired.y, this.river.levelAt(camS) + height * 0.8)
      look.copy(p).addScaledVector(tan, (portrait ? 9 : 6) + speed * 0.5).add(new THREE.Vector3(0, 0.5, 0))
      if (this.ride.shake > 0) {
        this.ride.shake = Math.max(0, this.ride.shake - dt * 1.5)
        desired.add(new THREE.Vector3((Math.random() - 0.5) * this.ride.shake, (Math.random() - 0.5) * this.ride.shake, 0))
      }
    } else if (this.mode === 'harbor' && this.chest) {
      const p = this.chest.position
      const s = this.river.harborStart + 20
      const tan = this.river.tangent(s)
      const right = new THREE.Vector3(-tan.z, 0, tan.x)
      desired.copy(p).addScaledVector(right, -6 * (portrait ? 1.5 : 1)).addScaledVector(tan, -2).add(new THREE.Vector3(0, 5 * (portrait ? 1.4 : 1), 0))
      look.copy(p).add(new THREE.Vector3(0, portrait ? -2.5 : -1.6, 0))
    } else {
      // dock: three-quarter view of the boat with the river ahead
      const { pos } = this.dockTransform()
      const s = this.river.dockS
      const tan = this.river.tangent(s)
      const right = new THREE.Vector3(-tan.z, 0, tan.x)
      const dims = plateDims(this.save)
      const k = (portrait ? 1.6 : 1) * (0.8 + dims[1] * 0.06)
      desired.copy(pos).addScaledVector(tan, -9 * k).addScaledVector(right, 6 * k).add(new THREE.Vector3(0, 5.5 * k, 0))
      look.copy(pos).addScaledVector(tan, 3).add(new THREE.Vector3(0, 0.5, 0))
    }
    const a = snap ? 1 : 1 - Math.exp(-dt * 4)
    this.camPos.lerp(desired, a)
    this.camLook.lerp(look, a)
    cam.position.copy(this.camPos)
    cam.lookAt(this.camLook)
  }

  // ================================================================ input
  private steerInput() {
    let s = 0
    if (this.keys.has('a') || this.keys.has('arrowleft')) s -= 1
    if (this.keys.has('d') || this.keys.has('arrowright')) s += 1
    for (const v of this.steerPointers.values()) s += v
    return Math.max(-1, Math.min(1, s))
  }

  get steering() { return this.steerInput() }

  private bindInput() {
    const canvas = this.stage.canvas
    window.addEventListener('keydown', (e) => {
      const k = e.key.toLowerCase()
      this.keys.add(k)
      this.ui.onKey(e)
    })
    window.addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()))
    window.addEventListener('blur', () => { this.keys.clear(); this.steerPointers.clear(); this.steerAnchors.clear() })
    canvas.addEventListener('contextmenu', (e) => e.preventDefault())

    const ptrs = new Map<number, { x: number; y: number; sx: number; sy: number; t: number; button: number }>()
    let pinch0 = 0
    let dragging = false
    const ndc = (x: number, y: number) => new THREE.Vector2((x / window.innerWidth) * 2 - 1, -(y / window.innerHeight) * 2 + 1)

    canvas.addEventListener('pointerdown', (e) => {
      canvas.setPointerCapture(e.pointerId)
      ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t: performance.now(), button: e.button })
      if (ptrs.size === 2) {
        const [a, b] = [...ptrs.values()]
        pinch0 = Math.hypot(a.x - b.x, a.y - b.y)
      }
      if (this.mode === 'build' && this.editor && e.pointerType !== 'mouse' && ptrs.size === 1) {
        this.editor.hover(ndc(e.clientX, e.clientY), this.stage.camera)
      }
      if (this.mode === 'ride') {
        // drag steering: press anywhere, drag left/right; the further, the harder it steers
        this.steerAnchors.set(e.pointerId, e.clientX)
        this.steerPointers.set(e.pointerId, 0)
      }
      dragging = false
    })
    canvas.addEventListener('pointermove', (e) => {
      const p = ptrs.get(e.pointerId)
      if (this.mode === 'build' && this.editor && !p) {
        this.editor.hover(e.pointerType === 'mouse' ? ndc(e.clientX, e.clientY) : null, this.stage.camera)
      }
      if (!p) return
      const dx = e.clientX - p.x, dy = e.clientY - p.y
      p.x = e.clientX
      p.y = e.clientY
      if (this.mode === 'ride' && this.steerAnchors.has(e.pointerId)) {
        const range = Math.max(40, Math.min(window.innerWidth, window.innerHeight) * 0.12) // full lock after this many px
        let anchor = this.steerAnchors.get(e.pointerId)!
        const off = e.clientX - anchor
        // dragged past full lock: the neutral point follows, so turning back reacts at once
        if (Math.abs(off) > range) { anchor = e.clientX - Math.sign(off) * range; this.steerAnchors.set(e.pointerId, anchor) }
        const v = (e.clientX - anchor) / range
        this.steerPointers.set(e.pointerId, Math.abs(v) < 0.08 ? 0 : v)
        if (v !== 0) this.ui.tutorialSteered()
        return
      }
      if (this.mode !== 'build') return
      if (ptrs.size === 2) {
        const [a, b] = [...ptrs.values()]
        const d = Math.hypot(a.x - b.x, a.y - b.y)
        if (pinch0 > 0) this.zoom(pinch0 / d)
        pinch0 = d
        dragging = true
        return
      }
      if (Math.hypot(e.clientX - p.sx, e.clientY - p.sy) > 8) dragging = true
      if (dragging) {
        this.orbit.yaw -= dx * 0.008
        this.orbit.pitch = Math.min(1.45, Math.max(0.15, this.orbit.pitch + dy * 0.006))
        this.editor?.hover(null, this.stage.camera)
      }
    })
    const up = (e: PointerEvent) => {
      const p = ptrs.get(e.pointerId)
      ptrs.delete(e.pointerId)
      this.steerPointers.delete(e.pointerId)
      this.steerAnchors.delete(e.pointerId)
      if (ptrs.size < 2) pinch0 = 0
      if (!p) return
      if (this.mode === 'build' && this.editor && !dragging && performance.now() - p.t < 600 && ptrs.size === 0) {
        const before = this.editor.bp.blocks.length
        this.editor.tap(ndc(e.clientX, e.clientY), this.stage.camera, p.button)
        if (this.editor.bp.blocks.length < before) { this.buildRemoved++; audio.play('remove') }
        else if (this.editor.bp.blocks.length > before) audio.play('place')
        if (e.pointerType === 'mouse') this.editor.hover(ndc(e.clientX, e.clientY), this.stage.camera)
        else this.editor.hover(null, this.stage.camera)
      }
    }
    canvas.addEventListener('pointerup', up)
    canvas.addEventListener('pointercancel', up)
    canvas.addEventListener('wheel', (e) => {
      if (this.mode !== 'build') return
      e.preventDefault()
      this.zoom(e.deltaY > 0 ? 1.1 : 0.9)
    }, { passive: false })
  }

  zoom(f: number) {
    this.orbit.dist = Math.min(30, Math.max(6, this.orbit.dist * f))
  }

  rotateCam(d: number) {
    this.orbit.yaw += d
  }

  hpPercent() {
    if (!this.ride) return 100
    let hp = 0, max = 0
    for (const b of this.ride.boat.blocks) { max += b.maxHp; hp += b.alive ? Math.max(0, b.hp) : 0 }
    return max ? Math.round(hp / max * 100) : 0
  }
}
