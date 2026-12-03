import * as THREE from 'three'
import { RAPIER, type Physics } from './physics'
import {
  ANIMALS, BALLOON_LIFT, BLOCKS, DAMAGE_FACTOR, DAMAGE_MIN_SPEED, MOTOR_THRUST, ROCKET_CHARGES, ROCKET_DURATION, ROCKET_FORCE,
  BURN_TIME, CAGE_SLOTS, agility, steadiness, sturdiness, FLAMMABLE, SHIELD_POOL, SPLASH_FACTOR, SPLASH_MIN_SPEED, hullMultiplier, type AnimalId, type BlockDef,
} from '../config/data'
import { typeOf, type Blueprint, type BlockEntry } from '../build/blueprint'
import { cellToLocal } from '../render/models'
import type { River } from '../world/river'

const G = 9.81
const CD_H = 6.5
const CD_V = 9

export interface SimBlock {
  entry: BlockEntry
  def: BlockDef
  local: THREE.Vector3
  hp: number
  maxHp: number
  alive: boolean
  collider: RAPIER.Collider | null
  wasSubmerged: boolean
  burnT: number
}

export interface Rider {
  animal: AnimalId
  block: number // index of seat or deck block
  seated: boolean
  aboard: boolean
  slot: number // cage slot, -1 otherwise
}

export interface BoatEvents {
  onDamage(block: number, amount: number, at: THREE.Vector3): void
  onDestroyed(block: number, at: THREE.Vector3): void
  onSplash(at: THREE.Vector3, strength: number): void
  onRiderLost(rider: number): void
}

const _v = new THREE.Vector3()
const _w = new THREE.Vector3()
const _q = new THREE.Quaternion()
const _imp = new THREE.Vector3()
const _t = new THREE.Vector3()

/** One rigid body made of many block colliders, floating via per-block buoyancy. */
export class Boat {
  body: RAPIER.RigidBody
  blocks: SimBlock[] = []
  riders: Rider[] = []
  s = 0
  lat = 0
  rocketCharges = 0
  rocketTime = 0
  aliveCount = 0
  current = true // false = still water test
  frozen = false
  inWhirl = false
  private colliderToBlock = new Map<number, number>()

  constructor(
    private phys: Physics,
    bp: Blueprint,
    public dims: [number, number, number],
    hullLevel: number,
    spawn: THREE.Vector3,
    yaw: number,
    animals: AnimalId[],
    private events: BoatEvents,
  ) {
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw)
    this.body = phys.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(spawn.x, spawn.y, spawn.z)
        .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
        .setLinearDamping(0.05)
        .setAngularDamping(0.6)
        .setCcdEnabled(true),
    )
    const hm = hullMultiplier(hullLevel)
    bp.blocks.forEach((e, i) => {
      const def = BLOCKS[typeOf(e)]
      const local = cellToLocal(e, dims)
      const h = def.height
      const ly = local.y - (1 - h) / 2
      local.y = ly
      const desc = RAPIER.ColliderDesc.cuboid(0.49, h / 2 - 0.01, 0.49)
        .setTranslation(local.x, ly, local.z)
        .setMass(def.weight)
        .setFriction(def.id === 'ice' ? 0 : 0.4)
        .setRestitution(0.1)
        .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS)
      const c = phys.world.createCollider(desc, this.body)
      phys.tag(c, { kind: 'block', index: i })
      this.colliderToBlock.set(c.handle, i)
      this.blocks.push({ entry: e, def, local, hp: def.hp * hm, maxHp: def.hp * hm, alive: true, collider: c, wasSubmerged: false, burnT: 0 })
      if (def.id === 'rocket') this.rocketCharges += ROCKET_CHARGES
    })
    this.aliveCount = this.blocks.length
    this.resetShields()
    this.assignRiders(animals)
  }

  private assignRiders(animals: AnimalId[]) {
    const seats = this.blocks.map((b, i) => ({ b, i })).filter((x) => x.b.def.id === 'seat').map((x) => x.i)
    const occ = new Set(this.blocks.map((b) => `${b.entry[0]},${b.entry[1]},${b.entry[2]}`))
    const cx = (this.dims[0] - 1) / 2, cz = (this.dims[1] - 1) / 2
    const deck = this.blocks.map((b, i) => ({ b, i }))
      .filter((x) => x.b.def.kind === 'material' && !occ.has(`${x.b.entry[0]},${x.b.entry[1] + 1},${x.b.entry[2]}`))
      .sort((a, b) => (Math.abs(a.b.entry[0] - cx) + Math.abs(a.b.entry[2] - cz)) - (Math.abs(b.b.entry[0] - cx) + Math.abs(b.b.entry[2] - cz)))
      .map((x) => x.i)
    const cages: { i: number; slot: number }[] = []
    this.blocks.forEach((b, i) => { if (b.def.id === 'cage') for (let k = 0; k < CAGE_SLOTS; k++) cages.push({ i, slot: k }) })
    for (const a of animals) {
      if (seats.length) this.riders.push({ animal: a, block: seats.shift()!, seated: true, aboard: true, slot: -1 })
      else if (cages.length) { const c = cages.shift()!; this.riders.push({ animal: a, block: c.i, seated: true, aboard: true, slot: c.slot }) }
      else if (deck.length) this.riders.push({ animal: a, block: deck.shift()!, seated: false, aboard: true, slot: -1 })
    }
    // passenger weight goes onto the block they stand on
    for (const b of this.blocks) this.updateMass(b)
  }

  private updateMass(b: SimBlock) {
    if (!b.collider) return
    const i = this.blocks.indexOf(b)
    const extra = this.riders.filter((r) => r.aboard && r.block === i).reduce((s, r) => s + ANIMALS[r.animal].weight, 0)
    b.collider.setMass(b.def.weight + extra)
  }

  /** Local position of a rider on its block. */
  riderLocal(ri: number, out = new THREE.Vector3()) {
    const r = this.riders[ri]
    const b = this.blocks[r.block]
    out.copy(b.local)
    if (r.slot >= 0) { out.x += (r.slot - 1) * 0.28; out.y -= 0.15 }
    else out.y += r.seated ? -0.08 : b.def.height / 2
    return out
  }

  /** Volcano: set a flammable block on fire. */
  ignite(i: number) {
    const b = this.blocks[i]
    if (b.alive && FLAMMABLE.includes(b.def.id)) b.burnT = BURN_TIME
  }

  get position() { return this.body.translation() }

  worldOf(local: THREE.Vector3, out = new THREE.Vector3()) {
    const t = this.body.translation()
    const r = this.body.rotation()
    _q.set(r.x, r.y, r.z, r.w)
    return out.copy(local).applyQuaternion(_q).add(_t.set(t.x, t.y, t.z))
  }

  quaternion(out = new THREE.Quaternion()) {
    const r = this.body.rotation()
    return out.set(r.x, r.y, r.z, r.w)
  }

  /** Tilt from vertical in degrees. */
  tilt() {
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.quaternion())
    return Math.acos(Math.min(1, Math.max(-1, up.y))) * 180 / Math.PI
  }

  forward(out = new THREE.Vector3()) {
    return out.set(0, 0, -1).applyQuaternion(this.quaternion())
  }

  readonly pre = { lin: new THREE.Vector3(), ang: new THREE.Vector3(), com: new THREE.Vector3() }

  /** Remember velocities before the physics step (impacts are resolved inside it). */
  snapshot() {
    const lv = this.body.linvel(), av = this.body.angvel(), c = this.body.worldCom()
    this.pre.lin.set(lv.x, lv.y, lv.z)
    this.pre.ang.set(av.x, av.y, av.z)
    this.pre.com.set(c.x, c.y, c.z)
  }

  preVelocityAt(p: THREE.Vector3, out = new THREE.Vector3()) {
    _v.copy(p).sub(this.pre.com)
    return out.crossVectors(this.pre.ang, _v).add(this.pre.lin)
  }

  velocityAt(p: THREE.Vector3, out = new THREE.Vector3()) {
    const lv = this.body.linvel(), av = this.body.angvel(), c = this.body.worldCom()
    _w.set(av.x, av.y, av.z)
    _v.set(p.x - c.x, p.y - c.y, p.z - c.z)
    return out.crossVectors(_w, _v).add(_t.set(lv.x, lv.y, lv.z))
  }

  /** Fixed-step forces: buoyancy, drag, current, steering, motors. */
  step(dt: number, river: River, steer: number, boost: boolean) {
    if (this.frozen) return
    const t = this.body.translation()
    const proj = river.project(t.x, t.z, this.s)
    this.s = proj.s
    this.lat = proj.lat
    const sm = river.sample(this.s)
    const tan = river.tangent(this.s, new THREE.Vector3())
    const right = new THREE.Vector3(Math.cos(sm.th), 0, Math.sin(sm.th))
    const cur = this.current ? sm.cur : 0
    let mass = this.body.mass()
    let submergedSum = 0
    let rudders = 0, motors = 0, balloons = 0
    const wp = new THREE.Vector3(), vp = new THREE.Vector3()
    for (let i = 0; i < this.blocks.length; i++) {
      const b = this.blocks[i]
      if (!b.alive) continue
      if (b.def.id === 'rudder') rudders++
      if (b.def.id === 'motor') motors++
      if (b.def.id === 'balloon') balloons++
      this.worldOf(b.local, wp)
      const bs = this.s + (wp.x - t.x) * tan.x + (wp.z - t.z) * tan.z
      const lvl = river.levelAt(bs) + Math.sin(bs * 0.9 + performance.now() * 0.002) * 0.04
      const h = b.def.height
      const frac = Math.min(1, Math.max(0, (lvl - (wp.y - h / 2)) / h))
      if (frac <= 0) { b.wasSubmerged = false; continue }
      this.velocityAt(wp, vp)
      if (!b.wasSubmerged && vp.y < -SPLASH_MIN_SPEED && this.current) {
        const dmg = (-vp.y - SPLASH_MIN_SPEED) * SPLASH_FACTOR * Math.max(0.25, 1 - 0.15 * balloons)
        this.events.onSplash(wp.clone(), -vp.y)
        this.damage(i, dmg)
        if (!b.alive) continue
      }
      b.wasSubmerged = true
      submergedSum += frac
      // buoyancy
      _imp.set(0, b.def.buoyancy * frac * G * dt, 0)
      // drag relative to flowing water
      const wx = tan.x * cur, wz = tan.z * cur
      _imp.x += -(vp.x - wx) * CD_H * frac * dt
      _imp.z += -(vp.z - wz) * CD_H * frac * dt
      _imp.y += -vp.y * CD_V * frac * dt
      this.body.applyImpulseAtPoint(_imp, wp, true)
    }
    // balloons: constant lift, softens drops
    if (balloons) {
      this.body.applyImpulse({ x: 0, y: balloons * BALLOON_LIFT * G * dt, z: 0 }, true)
    }
    const inWater = submergedSum > 0.2
    mass = Math.max(mass, 1)
    const lv = this.body.linvel()
    if (inWater) {
      // steering: approach a target lateral speed
      const latV = lv.x * right.x + lv.z * right.z
      const agi = Math.min(1.8, agility(mass, rudders, motors))
      const maxLat = 11.5 * 0.8 * agi // steering keeps up with the faster current
      if (steer !== 0) {
        const dv = steer * maxLat - latV
        const k = Math.min(1, 6 * Math.min(1.3, agi) * dt) * mass
        this.body.applyImpulse({ x: right.x * dv * k, y: 0, z: right.z * dv * k }, true)
      }
      // gentle pull to the middle (the current follows the river centre)
      // whirlpools: suck towards the centre and spin around it
      if (this.current) for (const wp2 of river.whirlpools) {
        if (Math.abs(wp2.s - this.s) > wp2.r * 2 + 6) continue
        const dx = wp2.x - t.x, dz = wp2.z - t.z
        const dist = Math.hypot(dx, dz)
        const reach = wp2.r * 1.7
        if (dist > reach || dist < 0.01) continue
        const k3 = (1 - dist / reach) * mass * dt * steadiness(mass)
        const nx = dx / dist, nz = dz / dist
        this.body.applyImpulse({ x: (nx * 7 - nz * 9) * k3, y: 0, z: (nz * 7 + nx * 9) * k3 }, true)
        this.body.applyTorqueImpulse({ x: 0, y: 2.5 * k3 * (this.dims[0] + this.dims[1]), z: 0 }, true)
        this.inWhirl = true
      }
      // rapids shove the boat sideways
      if (this.current && sm.rapid > 0.2) {
        const tt = performance.now() * 0.001
        const shove = (Math.sin(tt * 2.1 + this.s * 0.35) + 0.6 * Math.sin(tt * 3.7 + this.s * 0.9)) * sm.rapid * 3.2 * mass * dt * steadiness(mass)
        this.body.applyImpulse({ x: right.x * shove, y: 0, z: right.z * shove }, true)
      }
      if (this.current && !river.islands.some((is) => this.s > is.s0 && this.s < is.s1)) {
        const pull = -this.lat * 0.12 * mass * dt
        this.body.applyImpulse({ x: right.x * pull, y: 0, z: right.z * pull }, true)
      }
      // motors push along the boat's forward direction
      if (motors) {
        const f = this.forward(new THREE.Vector3())
        f.y = 0
        f.normalize().multiplyScalar(motors * MOTOR_THRUST * dt)
        this.body.applyImpulse(f, true)
      }
      // yaw: face downstream, lean into steering
      const fwd = this.forward(new THREE.Vector3())
      const desired = tan.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), -steer * 0.3)
      const yawErr = Math.atan2(fwd.x * desired.z - fwd.z * desired.x, fwd.x * desired.x + fwd.z * desired.z)
      const av = this.body.angvel()
      const inertia = mass * (this.dims[0] * this.dims[0] + this.dims[1] * this.dims[1]) / 12
      const yawTorque = (-yawErr * 1.6 - av.y * 1.2) * inertia * dt
      this.body.applyTorqueImpulse({ x: 0, y: yawTorque, z: 0 }, true)
      // righting moment so boats don't capsize too easily
      const up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.quaternion())
      const axis = new THREE.Vector3().crossVectors(up, new THREE.Vector3(0, 1, 0))
      const k2 = 2.2 * inertia * dt
      this.body.applyTorqueImpulse({ x: axis.x * k2 - av.x * 0.3 * inertia * dt, y: 0, z: axis.z * k2 - av.z * 0.3 * inertia * dt }, true)
    }
    // rockets
    if (boost && this.rocketCharges > 0 && this.rocketTime <= 0 && this.hasAlive('rocket')) {
      this.rocketCharges--
      this.rocketTime = ROCKET_DURATION
    }
    if (this.rocketTime > 0) {
      this.rocketTime -= dt
      const f = this.forward(new THREE.Vector3())
      f.y = 0.15
      f.normalize().multiplyScalar(ROCKET_FORCE * mass * dt)
      this.body.applyImpulse(f, true)
    }
  }

  hasAlive(id: string) {
    return this.blocks.some((b) => b.alive && b.def.id === id)
  }

  blockForCollider(handle: number) {
    return this.colliderToBlock.get(handle)
  }

  /** Handle a collision start between a block and the world. */
  impact(blockIndex: number, otherVel: THREE.Vector3, normal: THREE.Vector3 | null, factor = 1) {
    const b = this.blocks[blockIndex]
    if (!b.alive) return 0
    const wp = this.worldOf(b.local, new THREE.Vector3())
    const v = this.preVelocityAt(wp, new THREE.Vector3()).sub(otherVel)
    const speed = normal ? Math.max(Math.abs(v.dot(normal)), v.length() * 0.8) : v.length() * 0.8
    if (speed <= DAMAGE_MIN_SPEED) return speed
    let dmg = (speed - DAMAGE_MIN_SPEED) * DAMAGE_FACTOR * factor * sturdiness(this.body.mass()) * this.damageMult
    if (b.def.id === 'rubber') dmg *= 0.5
    if (b.def.id === 'ice') dmg *= 0.6 // slides off
    this.damage(blockIndex, dmg)
    return speed
  }

  /** Extra impact damage factor (fragile starter raft on the very first ride). */
  damageMult = 1

  /** Damage the shields still absorb in this section. */
  shieldPool = 0
  shieldHit = 0

  resetShields() {
    this.shieldPool = this.blocks.filter((b) => b.alive && b.def.id === 'shield').length * SHIELD_POOL
  }

  damage(i: number, amount: number) {
    const b = this.blocks[i]
    if (!b.alive || amount <= 0) return
    if (this.shieldPool > 0 && this.current) {
      const absorbed = Math.min(this.shieldPool, amount)
      this.shieldPool -= absorbed
      amount -= absorbed
      this.shieldHit = 0.4
      if (amount <= 0) return
    }
    b.hp -= amount
    const at = this.worldOf(b.local, new THREE.Vector3())
    this.events.onDamage(i, amount, at)
    if (b.hp <= 0) this.destroyBlock(i)
  }

  destroyBlock(i: number) {
    const b = this.blocks[i]
    if (!b.alive) return
    b.alive = false
    this.aliveCount--
    const at = this.worldOf(b.local, new THREE.Vector3())
    if (b.collider) {
      this.colliderToBlock.delete(b.collider.handle)
      this.phys.untag(b.collider)
      this.phys.world.removeCollider(b.collider, true)
      b.collider = null
    }
    if (b.def.id === 'rocket' && !this.hasAlive('rocket')) this.rocketCharges = 0
    this.events.onDestroyed(i, at)
    this.riders.forEach((r, ri) => {
      if (r.aboard && r.block === i) this.loseRider(ri)
    })
  }

  loseRider(ri: number) {
    const r = this.riders[ri]
    if (!r.aboard) return
    r.aboard = false
    const b = this.blocks[r.block]
    this.updateMass(b)
    this.events.onRiderLost(ri)
  }

  /** Frog jumps back onto its spot. */
  reboard(ri: number) {
    const r = this.riders[ri]
    const b = this.blocks[r.block]
    if (r.aboard || !b.alive) return
    r.aboard = true
    this.updateMass(b)
  }

  /** Free-standing animals fall off when tilted or on hard hits. */
  checkRiders(hardHit: boolean) {
    const tilt = this.tilt()
    this.riders.forEach((r, i) => {
      if (!r.aboard || r.seated) return
      if (tilt > ANIMALS[r.animal].tiltLimitDeg || (hardHit && r.animal !== 'cat' && r.animal !== 'turtle') || (hardHit && r.animal === 'cat' && Math.random() < 0.35) || (hardHit && r.animal === 'turtle' && Math.random() < 0.1)) this.loseRider(i)
    })
  }

  /** Highest point of any alive block relative to the water. */
  topAboveWater(river: River) {
    let best = -Infinity
    const wp = new THREE.Vector3()
    for (const b of this.blocks) {
      if (!b.alive) continue
      this.worldOf(b.local, wp)
      best = Math.max(best, wp.y + b.def.height / 2 - river.levelAt(this.s))
    }
    return best
  }

  dispose() {
    for (const b of this.blocks) if (b.collider) this.phys.untag(b.collider)
    this.phys.world.removeRigidBody(this.body)
  }
}
