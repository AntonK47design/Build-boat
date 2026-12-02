import * as THREE from 'three'
import { RAPIER, type Physics } from '../sim/physics'
import type { River } from './river'
import { WORLDS, type WorldSpec } from './level'
import { rng } from '../render/textures'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { CROC_DAMAGE, ICICLE_DAMAGE } from '../config/data'

export interface Croc {
  kind: 'croc' | 'floe'
  body: RAPIER.RigidBody
  collider: RAPIER.Collider
  mesh: THREE.Group
  s: number
  lat: number
  amp: number
  speed: number
  phase: number
  alive: boolean
  dive: number
  yaw: number
}

interface Icicle {
  body: RAPIER.RigidBody
  mesh: THREE.Mesh
  marker: THREE.Mesh
  top: THREE.Vector3
  water: number
  period: number
  offset: number
}

export interface Geyser { pos: THREE.Vector3; r: number; period: number; offset: number; column: THREE.Mesh; pool: THREE.Mesh; erupting: boolean }
interface Fireball { launch: THREE.Vector3; target: THREE.Vector3; period: number; offset: number; ball: THREE.Mesh; ring: THREE.Mesh; landed: boolean }

interface Swing {
  body: RAPIER.RigidBody
  mesh: THREE.Mesh
  rope: THREE.LineSegments
  s: number
  amp: number
  speed: number
  phase: number
  len: number
}

const crocBody = (() => {
  const parts: THREE.BufferGeometry[] = []
  const b = new THREE.BoxGeometry(2.4, 0.5, 0.9); parts.push(b)
  const sn = new THREE.BoxGeometry(1.1, 0.32, 0.6); sn.translate(1.6, -0.05, 0); parts.push(sn)
  const tail = new THREE.ConeGeometry(0.35, 1.6, 4); tail.rotateZ(Math.PI / 2); tail.translate(-1.9, 0, 0); parts.push(tail)
  for (let i = 0; i < 5; i++) { const r = new THREE.ConeGeometry(0.12, 0.25, 4); r.translate(-0.9 + i * 0.4, 0.33, 0); parts.push(r) }
  return mergeGeometries(parts.map((g) => g.index ? g.toNonIndexed() : g).map((g) => { for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k); return g }))
})()
const crocEyes = (() => {
  const parts: THREE.BufferGeometry[] = []
  for (const z of [-0.22, 0.22]) { const e = new THREE.SphereGeometry(0.13, 8, 6); e.translate(1.15, 0.33, z); parts.push(e) }
  return mergeGeometries(parts)
})()

interface MovingLog {
  body: RAPIER.RigidBody
  mesh: THREE.Mesh
  s: number
  lat: number
  amp: number
  speed: number
  phase: number
}

export interface Coin { pos: THREE.Vector3; home: THREE.Vector3; taken: boolean; value: number; pulled: boolean }

/** Rocks, logs and coins of one world. */
export class Obstacles {
  logs: MovingLog[] = []
  crocs: Croc[] = []
  swings: Swing[] = []
  whirls: THREE.Mesh[] = []
  icicles: Icicle[] = []
  private foam: THREE.InstancedMesh | null = null
  private foamAt: { p: THREE.Vector3; r: number }[] = []
  geysers: Geyser[] = []
  fireballs: Fireball[] = []
  /** Fireball impact points of the last update (consumed by the game). */
  fireImpacts: THREE.Vector3[] = []
  private whirlMat: THREE.ShaderMaterial
  coins: Coin[] = []
  coinMesh: THREE.InstancedMesh
  group = new THREE.Group()
  private tmpM = new THREE.Matrix4()
  private tmpQ = new THREE.Quaternion()

  constructor(private river: River, phys: Physics, scene: THREE.Scene) {
    const spec = river.spec
    let r = rng(5)
    const rockMats = new Map<number, THREE.MeshLambertMaterial>()
    const rockMatFor = (w: WorldSpec) => {
      let m = rockMats.get(w.id)
      if (!m) { m = new THREE.MeshLambertMaterial({ color: w.rocks?.color ?? 0x8f8a84, flatShading: true, emissive: w.rocks ? 0x1a0a20 : 0x000000 }); rockMats.set(w.id, m) }
      return m
    }
    const logMat = new THREE.MeshLambertMaterial({ color: 0x7a4b25, flatShading: true })
    const fixed = phys.world.createRigidBody(RAPIER.RigidBodyDesc.fixed())
    const crocMat = new THREE.MeshLambertMaterial({ color: 0x4d7a2a, flatShading: true })
    const eyeMat = new THREE.MeshLambertMaterial({ color: 0xfff6a0, emissive: 0x333300 })
    const vineMat = new THREE.LineBasicMaterial({ color: 0x2f5d1e })
    const iceMat = new THREE.MeshLambertMaterial({ color: 0xcdefff, flatShading: true, emissive: 0x16323d })
    const snowMat = new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true })
    const rampMat = new THREE.MeshLambertMaterial({ color: 0xbfe9ff, transparent: true, opacity: 0.85, flatShading: true })
    const arches = new Set<number>()
    const lavaMat = new THREE.MeshBasicMaterial({ color: 0xff7a1a })
    const lavaGlow = new THREE.MeshBasicMaterial({ color: 0xffb02e, transparent: true, opacity: 0.6, depthWrite: false })
    this.whirlMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { uTime: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `uniform float uTime; varying vec2 vUv;
        void main(){
          vec2 p = vUv * 2.0 - 1.0; float r = length(p); if (r > 1.0) discard;
          float a = atan(p.y, p.x);
          float sp = sin(a * 3.0 + r * 14.0 - uTime * 5.0);
          float alpha = smoothstep(1.0, 0.6, r) * (0.35 + 0.45 * smoothstep(0.2, 0.9, sp));
          vec3 c = mix(vec3(0.08, 0.3, 0.32), vec3(0.9, 1.0, 1.0), smoothstep(0.3, 1.0, sp) * r);
          gl_FragColor = vec4(c, alpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    })
    const rockGeo = new THREE.DodecahedronGeometry(1, 0)
    spec.sections.forEach((sec, k) => {
      if (!river.sectionInView(k)) return
      r = rng((5) + k * 7919) // per section, so a rebuilt stretch looks the same
      const theme = WORLDS[(sec.theme ?? spec.id) - 1] ?? spec
      const s0 = river.sectionStarts[k]
      for (const o of sec.obstacles) {
        const s = s0 + o.at
        const sm = river.sample(s)
        if (o.type === 'rock') {
          const lat = o.lat * (sm.w / 2 - 1)
          const p = river.point(s, lat, 0)
          const mesh = new THREE.Mesh(rockGeo, rockMatFor(theme))
          mesh.scale.set(o.r * 1.1, o.r * 1.6, o.r)
          mesh.position.set(p.x, p.y + o.r * 0.35, p.z)
          mesh.rotation.set(r() * 3, r() * 3, r() * 3)
          mesh.castShadow = true
          this.group.add(mesh)
          const c = phys.world.createCollider(
            RAPIER.ColliderDesc.capsule(2.5, o.r).setTranslation(p.x, p.y - 1.5, p.z).setFriction(0.2).setRestitution(0.2),
            fixed,
          )
          phys.tag(c, { kind: 'obstacle', mult: theme.rocks?.damage })
        } else if (o.type === 'log') {
          const p = river.point(s, o.lat * (sm.w / 2), 0)
          const body = phys.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(p.x, p.y, p.z))
          const c = phys.world.createCollider(
            RAPIER.ColliderDesc.capsule(o.len / 2, 0.45).setRotation(quatZ90()).setFriction(0.2),
            body,
          )
          phys.tag(c, { kind: 'obstacle' })
          const g = new THREE.CylinderGeometry(0.45, 0.45, o.len + 0.9, 8)
          g.rotateZ(Math.PI / 2)
          const mesh = new THREE.Mesh(g, logMat)
          mesh.castShadow = true
          this.group.add(mesh)
          this.logs.push({ body, mesh, s, lat: o.lat, amp: o.amp, speed: o.speed, phase: r() * 6.28 })
        } else if (o.type === 'croc') {
          const p = river.point(s, o.lat * (sm.w / 2 - 1), -0.15)
          const body = phys.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(p.x, p.y, p.z))
          const collider = phys.world.createCollider(RAPIER.ColliderDesc.cuboid(1.7, 0.4, 0.45).setFriction(0.2), body)
          phys.tag(collider, { kind: 'obstacle', damage: CROC_DAMAGE })
          const mesh = new THREE.Group()
          const bm = new THREE.Mesh(crocBody, crocMat)
          bm.castShadow = true
          mesh.add(bm, new THREE.Mesh(crocEyes, eyeMat))
          mesh.scale.setScalar(1.25)
          this.group.add(mesh)
          this.crocs.push({ kind: 'croc', body, collider, mesh, s, lat: o.lat, amp: o.amp, speed: o.speed, phase: r() * 6.28, alive: true, dive: 0, yaw: 0 })
        } else if (o.type === 'swing') {
          const len = 7.2
          const body = phys.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased())
          const c = phys.world.createCollider(RAPIER.ColliderDesc.capsule(2.2, 0.5).setRotation(quatX90()).setFriction(0.2), body)
          phys.tag(c, { kind: 'obstacle', swing: true })
          const g = new THREE.CylinderGeometry(0.5, 0.5, 5.4, 8)
          g.rotateX(Math.PI / 2)
          const mesh = new THREE.Mesh(g, logMat)
          mesh.castShadow = true
          const rg = new THREE.BufferGeometry()
          rg.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(12), 3))
          const rope = new THREE.LineSegments(rg, vineMat)
          rope.frustumCulled = false
          // branch across the river holding the lianas
          const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.45, sm.w + 8, 7), logMat)
          beam.rotation.set(0, -sm.th, Math.PI / 2)
          beam.position.copy(river.point(s, 0, len + 0.8))
          this.group.add(mesh, rope, beam)
          this.swings.push({ body, mesh, rope, s, amp: o.amp, speed: o.speed, phase: r() * 6.28, len })
        } else if (o.type === 'whirl') {
          const m = new THREE.Mesh(new THREE.PlaneGeometry(o.r * 3, o.r * 3), this.whirlMat)
          m.rotation.x = -Math.PI / 2
          m.position.copy(river.point(s, o.lat * (sm.w / 2 - 1), 0.06))
          this.group.add(m)
          this.whirls.push(m)
        } else if (o.type === 'floe') {
          const p = river.point(s, o.lat * (sm.w / 2 - 1), 0.05)
          const body = phys.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(p.x, p.y, p.z))
          const collider = phys.world.createCollider(RAPIER.ColliderDesc.cylinder(0.4, o.r).setFriction(0.05), body)
          phys.tag(collider, { kind: 'obstacle' })
          const mesh = new THREE.Group()
          const slab = new THREE.Mesh(new THREE.CylinderGeometry(o.r, o.r * 0.85, 0.8, 6), iceMat)
          slab.rotation.y = r() * 3
          const snow = new THREE.Mesh(new THREE.CylinderGeometry(o.r * 0.8, o.r * 0.95, 0.15, 6), snowMat)
          snow.position.y = 0.45
          snow.rotation.y = slab.rotation.y + 0.3
          slab.castShadow = true
          mesh.add(slab, snow)
          this.group.add(mesh)
          this.crocs.push({ kind: 'floe', body, collider, mesh, s, lat: o.lat, amp: o.amp, speed: o.speed, phase: r() * 6.28, alive: true, dive: 0, yaw: r() * 6 })
        } else if (o.type === 'icicle') {
          const lat = o.lat * (sm.w / 2 - 1)
          const top = river.point(s, lat, 8.4)
          const water = river.levelAt(s)
          const body = phys.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(top.x, top.y, top.z))
          const c = phys.world.createCollider(RAPIER.ColliderDesc.cone(0.9, 0.4), body)
          phys.tag(c, { kind: 'obstacle', damage: ICICLE_DAMAGE })
          const g = new THREE.ConeGeometry(0.4, 1.8, 6)
          g.rotateX(Math.PI)
          const mesh = new THREE.Mesh(g, iceMat)
          const marker = new THREE.Mesh(new THREE.RingGeometry(0.7, 1.0, 20), new THREE.MeshBasicMaterial({ color: 0xff4040, transparent: true, opacity: 0, depthWrite: false }))
          marker.rotation.x = -Math.PI / 2
          marker.position.set(top.x, water + 0.08, top.z)
          this.group.add(mesh, marker)
          this.icicles.push({ body, mesh, marker, top, water, period: o.period, offset: o.offset })
          // one ice arch per position
          if (!arches.has(Math.round(s))) {
            arches.add(Math.round(s))
            const arch = new THREE.Mesh(new THREE.BoxGeometry(sm.w + 8, 1.2, 1.6), iceMat)
            arch.position.copy(river.point(s, 0, 9.6))
            arch.rotation.y = -sm.th
            this.group.add(arch)
            for (const side of [-1, 1]) {
              const pillar = new THREE.Mesh(new THREE.BoxGeometry(1.6, 10, 1.6), iceMat)
              pillar.position.copy(river.point(s, side * (sm.w / 2 + 3.2), 4.6))
              pillar.rotation.y = -sm.th
              this.group.add(pillar)
            }
          }
        } else if (o.type === 'ramp') {
          // long, shallow slab: starts 1.4 m under water (below any hull) and ends
          // 1 m above it, so boats slide up instead of hitting its edge
          const len = 10, angle = 0.24, thick = 0.6
          const width = Math.max(o.width, 6.5)
          const lat = Math.max(-(sm.w / 2 - width / 2 - 0.5), Math.min(sm.w / 2 - width / 2 - 0.5, o.lat * (sm.w / 2 - 1)))
          const p = river.point(s, lat, -0.2 - thick / 2 / Math.cos(angle))
          const qy = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -sm.th)
          const q = qy.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), angle))
          const c = phys.world.createCollider(
            RAPIER.ColliderDesc.cuboid(width / 2, thick / 2, len / 2).setTranslation(p.x, p.y, p.z).setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }).setFriction(0),
            fixed,
          )
          phys.tag(c, { kind: 'ramp' })
          const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, thick, len), rampMat)
          mesh.position.copy(p)
          mesh.quaternion.copy(q)
          mesh.receiveShadow = true
          this.group.add(mesh)
        } else if (o.type === 'geyser') {
          const pos = river.point(s, o.lat * (sm.w / 2 - 1), 0)
          const cg = new THREE.CylinderGeometry(0.5, o.r * 0.7, 1, 8, 1, true)
          cg.translate(0, 0.5, 0)
          const column = new THREE.Mesh(cg, lavaMat)
          column.position.copy(pos)
          const pool = new THREE.Mesh(new THREE.CircleGeometry(o.r, 16), lavaGlow.clone())
          pool.rotation.x = -Math.PI / 2
          pool.position.copy(pos).add(new THREE.Vector3(0, 0.07, 0))
          this.group.add(column, pool)
          this.geysers.push({ pos, r: o.r, period: o.period, offset: o.offset, column, pool, erupting: false })
        } else if (o.type === 'fireball') {
          const target = river.point(s, o.lat * (sm.w / 2 - 1), 0)
          const side = o.lat >= 0 ? 1 : -1
          const launch = river.point(s - 8, side * (sm.w / 2 + 9), 7)
          const ball = new THREE.Mesh(new THREE.IcosahedronGeometry(0.6, 0), lavaMat)
          const ring = new THREE.Mesh(new THREE.RingGeometry(1.2, 1.6, 20), new THREE.MeshBasicMaterial({ color: 0xff3020, transparent: true, opacity: 0, depthWrite: false }))
          ring.rotation.x = -Math.PI / 2
          ring.position.copy(target).add(new THREE.Vector3(0, 0.08, 0))
          this.group.add(ball, ring)
          this.fireballs.push({ launch, target, period: o.period, offset: o.offset, ball, ring, landed: false })
        } else if (o.type === 'snag') {
          const lat = o.side * (sm.w / 2 - o.len / 2 + 0.5)
          const p = river.point(s, lat, 0.1)
          const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -sm.th + o.side * 0.35)
          const c = phys.world.createCollider(
            RAPIER.ColliderDesc.capsule(o.len / 2, 0.5)
              .setTranslation(p.x, p.y, p.z)
              .setRotation(mul(q, quatZ90())),
            fixed,
          )
          phys.tag(c, { kind: 'obstacle' })
          const g = new THREE.CylinderGeometry(0.5, 0.5, o.len + 1, 8)
          g.rotateZ(Math.PI / 2)
          const mesh = new THREE.Mesh(g, logMat)
          mesh.position.copy(p)
          mesh.quaternion.copy(q)
          this.group.add(mesh)
        }
      }
      for (const t of sec.coins) {
        for (let i = 0; i < t.n; i++) {
          const f = t.n > 1 ? i / (t.n - 1) : 0
          const s = s0 + t.at + f * t.len
          const sm = river.sample(s)
          const lat = (t.lat0 + (t.lat1 - t.lat0) * f) * (sm.w / 2 - 1.2)
          const p = river.point(s, lat, 1.1)
          this.coins.push({ pos: p, home: p.clone(), taken: false, value: 1 + (k >= 6 ? 2 : k >= 3 ? 1 : 0), pulled: false })
        }
      }
    })
    // foam rings around static rocks and snags
    const foamAt: { p: THREE.Vector3; r: number }[] = []
    spec.sections.forEach((sec, k) => {
      if (!river.sectionInView(k)) return
      for (const o of sec.obstacles) {
        const s = river.sectionStarts[k] + o.at
        const sm = river.sample(s)
        if (o.type === 'rock') foamAt.push({ p: river.point(s, o.lat * (sm.w / 2 - 1), 0.04), r: o.r })
      }
    })
    if (foamAt.length) {
      const fg = new THREE.RingGeometry(1.0, 1.45, 18)
      fg.rotateX(-Math.PI / 2)
      this.foam = new THREE.InstancedMesh(fg, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.7, depthWrite: false }), foamAt.length)
      this.foamAt = foamAt
      this.foam.frustumCulled = false
      this.group.add(this.foam)
    }
    const cg = new THREE.CylinderGeometry(0.42, 0.42, 0.12, 14)
    cg.rotateX(Math.PI / 2)
    this.coinMesh = new THREE.InstancedMesh(cg, new THREE.MeshLambertMaterial({ color: 0xffc928, emissive: 0x6b4a00 }), this.coins.length)
    this.coinMesh.frustumCulled = false
    this.group.add(this.coinMesh)
    scene.add(this.group)
    this.resetCoins()
    this.update(0)
  }

  resetCoins() {
    for (const c of this.coins) { c.taken = false; c.pulled = false; c.pos.copy(c.home) }
    for (const c of this.crocs) { c.alive = true; c.dive = 0; c.collider.setEnabled(true); c.mesh.visible = true }
  }

  /** Coins remain where they are but may be pulled by a magnet. */
  update(t: number) {
    for (const l of this.logs) {
      const sm = this.river.sample(l.s)
      const lat = (l.lat + Math.sin(t * l.speed + l.phase) * l.amp) * (sm.w / 2 - 1)
      const p = this.river.point(l.s, lat, Math.sin(t * 2 + l.phase) * 0.08)
      const yaw = -sm.th + Math.sin(t * 0.7 + l.phase) * 0.25
      this.tmpQ.setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw)
      l.body.setNextKinematicTranslation({ x: p.x, y: p.y, z: p.z })
      l.body.setNextKinematicRotation(mul(this.tmpQ, quatZ90()))
      l.mesh.position.copy(p)
      l.mesh.quaternion.copy(this.tmpQ)
    }
    const up = new THREE.Vector3(0, 1, 0)
    for (const gy of this.geysers) {
      const ph = (((t + gy.offset) % gy.period) + gy.period) % gy.period / gy.period
      const pm = gy.pool.material as THREE.MeshBasicMaterial
      let h = 0
      if (ph > 0.55 && ph < 0.65) { pm.opacity = 0.6 + Math.sin(t * 40) * 0.3; h = 0.3 }
      else if (ph >= 0.65 && ph < 0.95) { const k = (ph - 0.65) / 0.3; h = Math.sin(k * Math.PI) * 6 + 0.5; pm.opacity = 0.9 }
      else pm.opacity = 0.35 + Math.sin(t * 3 + gy.offset) * 0.1
      gy.erupting = ph >= 0.65 && ph < 0.95
      gy.column.visible = h > 0.05
      gy.column.scale.set(1 + Math.sin(t * 20) * 0.08, Math.max(0.01, h), 1 + Math.cos(t * 17) * 0.08)
    }
    this.fireImpacts.length = 0
    for (const fb of this.fireballs) {
      const ph = (((t + fb.offset) % fb.period) + fb.period) % fb.period / fb.period
      const rm = fb.ring.material as THREE.MeshBasicMaterial
      if (ph < 0.4) {
        fb.ball.visible = false
        rm.opacity = ph / 0.4 * 0.5
        fb.landed = false
      } else if (ph < 0.8) {
        const k = (ph - 0.4) / 0.4
        fb.ball.visible = true
        fb.ball.position.lerpVectors(fb.launch, fb.target, k)
        fb.ball.position.y += Math.sin(k * Math.PI) * 6
        fb.ball.rotation.x += 0.2
        rm.opacity = 0.5 + Math.sin(t * 30) * 0.3
      } else {
        if (!fb.landed) { fb.landed = true; this.fireImpacts.push(fb.target.clone()) }
        fb.ball.visible = false
        rm.opacity = Math.max(0, 0.8 - (ph - 0.8) * 4)
      }
    }
    for (const ic of this.icicles) {
      const ph = (((t + ic.offset) % ic.period) + ic.period) % ic.period / ic.period
      const p = ic.top.clone()
      let visible = true
      if (ph < 0.55) {
        // hanging; shakes before it drops
        if (ph > 0.38) p.x += Math.sin(t * 60) * 0.05
        ;(ic.marker.material as THREE.MeshBasicMaterial).opacity = Math.max(0, (ph - 0.2) / 0.35) * 0.8
      } else if (ph < 0.75) {
        const k = (ph - 0.55) / 0.2
        p.y = ic.top.y - (ic.top.y - ic.water + 1) * k * k
        ;(ic.marker.material as THREE.MeshBasicMaterial).opacity = 0.8
      } else {
        visible = false
        p.y = ic.water - 30
        ;(ic.marker.material as THREE.MeshBasicMaterial).opacity = 0
      }
      ic.mesh.visible = visible
      ic.mesh.position.copy(p)
      ic.body.setNextKinematicTranslation({ x: p.x, y: p.y, z: p.z })
    }
    for (const c of this.crocs) {
      const sm = this.river.sample(c.s)
      if (c.kind === 'floe') {
        const lat = (c.lat + Math.sin(t * c.speed + c.phase) * c.amp) * (sm.w / 2 - 1.5)
        const p = this.river.point(c.s, lat, 0.05 + Math.sin(t * 1.7 + c.phase) * 0.05 - c.dive * 1.5)
        c.yaw += 0.003
        if (!c.alive && c.dive < 1) c.dive = Math.min(1, c.dive + 0.03)
        if (c.dive >= 1) c.mesh.visible = false
        this.tmpQ.setFromAxisAngle(up, c.yaw)
        c.body.setNextKinematicTranslation({ x: p.x, y: p.y, z: p.z })
        c.body.setNextKinematicRotation({ x: this.tmpQ.x, y: this.tmpQ.y, z: this.tmpQ.z, w: this.tmpQ.w })
        c.mesh.position.copy(p)
        c.mesh.quaternion.copy(this.tmpQ)
        c.mesh.scale.setScalar(1 - c.dive * 0.6)
        continue
      }
      const f = Math.sin(t * c.speed + c.phase)
      const lat = (c.lat + f * c.amp) * (sm.w / 2 - 1.5)
      const vel = Math.cos(t * c.speed + c.phase)
      const p = this.river.point(c.s, Math.max(-sm.w / 2 + 2, Math.min(sm.w / 2 - 2, lat)), 0.08 - c.dive * 2)
      // face the direction it swims (across the river), snapping when it turns
      const target = -sm.th + (vel >= 0 ? 0 : Math.PI)
      let d = target - c.yaw
      while (d > Math.PI) d -= Math.PI * 2
      while (d < -Math.PI) d += Math.PI * 2
      c.yaw += d * 0.08
      this.tmpQ.setFromAxisAngle(up, c.yaw)
      if (!c.alive && c.dive < 1) c.dive = Math.min(1, c.dive + 0.02)
      if (c.dive >= 1) c.mesh.visible = false
      c.body.setNextKinematicTranslation({ x: p.x, y: p.y, z: p.z })
      c.body.setNextKinematicRotation({ x: this.tmpQ.x, y: this.tmpQ.y, z: this.tmpQ.z, w: this.tmpQ.w })
      c.mesh.position.copy(p).add(new THREE.Vector3(0, Math.sin(t * 3 + c.phase) * 0.05, 0))
      c.mesh.quaternion.copy(this.tmpQ)
    }
    for (const w of this.swings) {
      const sm = this.river.sample(w.s)
      const a = Math.sin(t * w.speed + w.phase) * w.amp
      const pivot = this.river.point(w.s, 0, w.len + 0.8)
      const right = new THREE.Vector3(Math.cos(sm.th), 0, Math.sin(sm.th))
      const tan = this.river.tangent(w.s)
      const p = pivot.clone().addScaledVector(right, Math.sin(a) * w.len).add(new THREE.Vector3(0, -Math.cos(a) * w.len, 0))
      // log lies along the flow, tilted with the swing
      const q = new THREE.Quaternion().setFromAxisAngle(up, -sm.th).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), a))
      w.mesh.position.copy(p)
      w.mesh.quaternion.copy(q)
      const qc = q.clone().multiply(new THREE.Quaternion(quatX90().x, quatX90().y, quatX90().z, quatX90().w))
      w.body.setNextKinematicTranslation({ x: p.x, y: p.y, z: p.z })
      w.body.setNextKinematicRotation({ x: qc.x, y: qc.y, z: qc.z, w: qc.w })
      const arr = w.rope.geometry.getAttribute('position') as THREE.BufferAttribute
      const e1 = p.clone().addScaledVector(tan, 2), e2 = p.clone().addScaledVector(tan, -2)
      const p1 = pivot.clone().addScaledVector(tan, 2), p2 = pivot.clone().addScaledVector(tan, -2)
      arr.setXYZ(0, p1.x, p1.y, p1.z); arr.setXYZ(1, e1.x, e1.y, e1.z)
      arr.setXYZ(2, p2.x, p2.y, p2.z); arr.setXYZ(3, e2.x, e2.y, e2.z)
      arr.needsUpdate = true
    }
    this.whirlMat.uniforms.uTime.value = t
    if (this.foam) {
      const one = new THREE.Quaternion(), sc = new THREE.Vector3()
      this.foamAt.forEach((f, i) => {
        sc.setScalar(f.r * (1.05 + Math.sin(t * 3 + i) * 0.08))
        this.foam!.setMatrixAt(i, this.tmpM.compose(f.p, one, sc))
      })
      this.foam.instanceMatrix.needsUpdate = true
    }
    const s = new THREE.Vector3()
    this.tmpQ.setFromAxisAngle(new THREE.Vector3(0, 1, 0), t * 3)
    this.coins.forEach((c, i) => {
      s.setScalar(c.taken ? 0 : 1)
      this.tmpM.compose(c.pos, this.tmpQ, s)
      this.coinMesh.setMatrixAt(i, this.tmpM)
    })
    this.coinMesh.instanceMatrix.needsUpdate = true
  }
}

function quatX90() {
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2)
  return { x: q.x, y: q.y, z: q.z, w: q.w }
}

function quatZ90() {
  // capsule axis is Y; rotate to lie along X
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2)
  return { x: q.x, y: q.y, z: q.z, w: q.w }
}

function mul(a: THREE.Quaternion, b: { x: number; y: number; z: number; w: number }) {
  const q = a.clone().multiply(new THREE.Quaternion(b.x, b.y, b.z, b.w))
  return { x: q.x, y: q.y, z: q.z, w: q.w }
}
