import * as THREE from 'three'
import { RAPIER, type Physics } from '../sim/physics'
import type { River } from './river'
import { rng } from '../render/textures'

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
  coins: Coin[] = []
  coinMesh: THREE.InstancedMesh
  group = new THREE.Group()
  private tmpM = new THREE.Matrix4()
  private tmpQ = new THREE.Quaternion()

  constructor(private river: River, phys: Physics, scene: THREE.Scene) {
    const spec = river.spec
    const r = rng(5)
    const rockMat = new THREE.MeshLambertMaterial({ color: 0x8f8a84, flatShading: true })
    const logMat = new THREE.MeshLambertMaterial({ color: 0x7a4b25, flatShading: true })
    const fixed = phys.world.createRigidBody(RAPIER.RigidBodyDesc.fixed())
    const rockGeo = new THREE.DodecahedronGeometry(1, 0)
    spec.sections.forEach((sec, k) => {
      const s0 = river.sectionStarts[k]
      for (const o of sec.obstacles) {
        const s = s0 + o.at
        const sm = river.sample(s)
        if (o.type === 'rock') {
          const lat = o.lat * (sm.w / 2 - 1)
          const p = river.point(s, lat, 0)
          const mesh = new THREE.Mesh(rockGeo, rockMat)
          mesh.scale.set(o.r * 1.1, o.r * 1.6, o.r)
          mesh.position.set(p.x, p.y + o.r * 0.35, p.z)
          mesh.rotation.set(r() * 3, r() * 3, r() * 3)
          mesh.castShadow = true
          this.group.add(mesh)
          const c = phys.world.createCollider(
            RAPIER.ColliderDesc.capsule(2.5, o.r).setTranslation(p.x, p.y - 1.5, p.z).setFriction(0.2).setRestitution(0.2),
            fixed,
          )
          phys.tag(c, { kind: 'obstacle' })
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

function quatZ90() {
  // capsule axis is Y; rotate to lie along X
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2)
  return { x: q.x, y: q.y, z: q.z, w: q.w }
}

function mul(a: THREE.Quaternion, b: { x: number; y: number; z: number; w: number }) {
  const q = a.clone().multiply(new THREE.Quaternion(b.x, b.y, b.z, b.w))
  return { x: q.x, y: q.y, z: q.z, w: q.w }
}
