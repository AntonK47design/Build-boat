import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { RAPIER, type Physics } from '../sim/physics'
import type { River } from './river'
import { WORLDS } from './level'
import { rng } from '../render/textures'

export interface BoostPad { s: number; lat: number; used: boolean }
export interface SlalomGate { s: number; lat: number; gap: number; passed: boolean; missed: boolean; group: number }

/** Geometry with a flat vertex colour (for merged, single-draw-call props). */
function col(g: THREE.BufferGeometry, color: number) {
  g = g.index ? g.toNonIndexed() : g
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k)
  const c = new THREE.Color(color)
  const n = g.getAttribute('position').count
  const a = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3))
  return g
}

const at = (g: THREE.BufferGeometry, x: number, y: number, z: number) => g.translate(x, y, z)

/** One landmark model per world, local origin on the ground. */
function landmark(world: number, r: () => number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = []
  if (world === 1) {
    // fisher hut on stilts
    for (const [x, z] of [[-1.3, -1.1], [1.3, -1.1], [-1.3, 1.1], [1.3, 1.1]]) parts.push(col(at(new THREE.CylinderGeometry(0.12, 0.12, 2.4, 5), x, 1.2, z), 0x7a5230))
    parts.push(col(at(new THREE.BoxGeometry(3.4, 0.25, 3), 0, 2.4, 0), 0xa8763e))
    parts.push(col(at(new THREE.BoxGeometry(2.6, 1.8, 2.2), 0, 3.4, 0), 0xf4f1e6))
    parts.push(col(at(new THREE.ConeGeometry(2.3, 1.5, 4).rotateY(Math.PI / 4), 0, 5.05, 0), 0xe5533d))
    parts.push(col(at(new THREE.BoxGeometry(0.6, 1, 0.1), 0, 3.1, -1.12), 0x7a5230))
  } else if (world === 2) {
    // overgrown temple ruin
    for (const x of [-1.6, 1.6]) parts.push(col(at(new THREE.BoxGeometry(0.9, 4 + r(), 0.9), x, 2, 0), 0x9c9a83))
    parts.push(col(at(new THREE.BoxGeometry(4.4, 0.8, 1.2), 0, 4.4, 0).rotateZ((r() - 0.5) * 0.15), 0x8c8a74))
    parts.push(col(at(new THREE.BoxGeometry(5, 0.6, 3), 0, 0.3, 0), 0x7f7d68))
    parts.push(col(at(new THREE.IcosahedronGeometry(0.9, 0).scale(1.4, 0.6, 1), 1.2, 4.9, 0.2), 0x3f8f3a))
    parts.push(col(at(new THREE.SphereGeometry(0.35, 6, 5), -1.6, 4.3, -0.5), 0x3f8f3a))
  } else if (world === 3) {
    // igloo
    parts.push(col(new THREE.SphereGeometry(2, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), 0xf4fbff))
    parts.push(col(at(new THREE.CylinderGeometry(0.8, 0.8, 1.6, 8, 1, false, 0, Math.PI).rotateX(Math.PI / 2).rotateY(Math.PI / 2), 0, 0.4, -1.8), 0xe4f1fa))
    parts.push(col(at(new THREE.BoxGeometry(0.9, 0.9, 0.1), 0, 0.45, -2.62), 0x2f4f6a))
    parts.push(col(at(new THREE.ConeGeometry(0.15, 0.6, 4), 1.6, 0.3, 1.2), 0xff6a1a))
  } else {
    // obsidian spires with glowing cracks
    for (let i = 0; i < 3; i++) {
      const h = 4 + r() * 4
      parts.push(col(at(new THREE.ConeGeometry(0.7 + r() * 0.4, h, 5), (i - 1) * 1.4, h / 2, (r() - 0.5) * 1.5), 0x2b2233))
      parts.push(col(at(new THREE.BoxGeometry(0.12, h * 0.5, 0.12), (i - 1) * 1.4 + 0.3, h * 0.35, -0.5), 0xff7a1a))
    }
  }
  return mergeGeometries(parts)
}

/** Islands, buoy slaloms, bridges, canyon walls and bank landmarks. */
export class Features {
  group = new THREE.Group()
  gates: SlalomGate[] = []
  pads: BoostPad[] = []
  private padMesh: THREE.InstancedMesh | null = null
  private padMat = new THREE.MeshBasicMaterial({ color: 0xffd34d, transparent: true, opacity: 0.9, depthWrite: false })
  private buoys: THREE.InstancedMesh | null = null
  private buoyPos: THREE.Vector3[] = []
  private mat = new THREE.Matrix4()

  constructor(river: River, phys: Physics, scene: THREE.Scene) {
    const spec = river.spec
    let r = rng(31 + spec.id)
    const vc = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true })
    const fixed = phys.world.createRigidBody(RAPIER.RigidBodyDesc.fixed())
    const up = new THREE.Vector3(0, 1, 0)
    let gateGroup = 0
    spec.sections.forEach((sec, k) => {
      if (!river.sectionInView(k)) return
      r = rng((31 + spec.id) + k * 7919) // per section, so a rebuilt stretch looks the same
      const theme = WORLDS[(sec.theme ?? spec.id) - 1] ?? spec
      const tp = theme.palette
      const s0 = river.sectionStarts[k]
      for (const f of sec.features ?? []) {
        if (f.type === 'island') {
          const s = s0 + f.at + f.len / 2
          const sm = river.sample(s)
          const p = river.point(s, 0, 0)
          const q = new THREE.Quaternion().setFromAxisAngle(up, -sm.th)
          const qc = q.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2))
          const c = phys.world.createCollider(
            RAPIER.ColliderDesc.capsule(Math.max(0.5, f.len / 2 - f.width / 2), f.width / 2).setTranslation(p.x, p.y - 0.5, p.z).setRotation({ x: qc.x, y: qc.y, z: qc.z, w: qc.w }).setFriction(0.3),
            fixed,
          )
          phys.tag(c, { kind: 'bank' })
          const parts = [
            col(new THREE.SphereGeometry(1, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(f.width / 2 + 0.6, 0.9, f.len / 2 + 0.6), tp.sand),
            col(at(new THREE.SphereGeometry(1, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2).scale(f.width / 2 - 0.4, 1.4, f.len / 2 - 1.5), 0, 0.2, 0), tp.grass),
          ]
          for (let i = 0; i < 3; i++) {
            const z = (i - 1) * f.len * 0.28, h = 1.6 + r()
            parts.push(col(at(new THREE.CylinderGeometry(0.15, 0.22, h, 5), 0, 1.2 + h / 2, z), 0x8a5a33))
            parts.push(col(at(theme.trees === 'pine' ? new THREE.ConeGeometry(0.9, 2.4, 6) : new THREE.IcosahedronGeometry(1, 0), 0, 1.4 + h + 0.6, z), tp.tree))
          }
          const m = new THREE.Mesh(mergeGeometries(parts), vc)
          m.position.copy(p).add(new THREE.Vector3(0, -0.2, 0))
          m.quaternion.copy(q)
          m.castShadow = true
          this.group.add(m)
        } else if (f.type === 'slalom') {
          for (let i = 0; i < f.n; i++) {
            const s = s0 + f.at + i * f.spacing
            const sm = river.sample(s)
            const lat = (i % 2 ? -1 : 1) * f.amp * (sm.w / 2 - 1)
            this.gates.push({ s, lat, gap: f.gap, passed: false, missed: false, group: gateGroup })
            for (const side of [-1, 1]) this.buoyPos.push(river.point(s, lat + side * f.gap / 2, 0))
          }
          gateGroup++
        } else if (f.type === 'bridge') {
          const s = s0 + f.at
          const sm = river.sample(s)
          const span = sm.w + 8
          const parts: THREE.BufferGeometry[] = [col(at(new THREE.BoxGeometry(span, 0.35, 2.6), 0, 0, 0), 0xa8763e)]
          for (const z of [-1.2, 1.2]) {
            parts.push(col(at(new THREE.BoxGeometry(span, 0.12, 0.12), 0, 1, z), 0x7a5230))
            for (let x = -span / 2; x <= span / 2; x += 2) parts.push(col(at(new THREE.BoxGeometry(0.12, 1, 0.12), x, 0.5, z), 0x7a5230))
          }
          for (const x of [-span / 2 + 1, span / 2 - 1]) parts.push(col(at(new THREE.BoxGeometry(1.2, 8, 1.2), x, -4, 0), 0x6b6560))
          const m = new THREE.Mesh(mergeGeometries(parts), vc)
          m.position.copy(river.point(s, 0, 6.5))
          m.rotation.y = -sm.th
          m.castShadow = true
          this.group.add(m)
        } else if (f.type === 'boost') {
          const s = s0 + f.at
          const sm = river.sample(s)
          this.pads.push({ s, lat: f.lat * (sm.w / 2 - 1.5), used: false })
        } else if (f.type === 'canyon') {
          const parts: THREE.BufferGeometry[] = []
          const rockCol = theme.rocks?.color ?? (theme.id === 3 ? 0xd7e6ef : 0x8f8378)
          for (let d = 0; d < f.len; d += 3) {
            const s = s0 + f.at + d
            const sm = river.sample(s)
            for (const side of [-1, 1]) {
              const h = 7 + r() * 5
              const g = new THREE.BoxGeometry(3 + r() * 2, h, 3.6)
              g.rotateY(-sm.th + (r() - 0.5) * 0.3)
              const p = river.point(s, side * (sm.w / 2 + 2.2 + r()), h / 2 - 1)
              g.translate(p.x, p.y, p.z)
              parts.push(col(g, new THREE.Color(rockCol).offsetHSL(0, 0, (r() - 0.5) * 0.08).getHex()))
            }
          }
          const m = new THREE.Mesh(mergeGeometries(parts), vc)
          m.castShadow = true
          m.frustumCulled = false
          this.group.add(m)
        }
      }
      // one landmark per section, alternating banks, next to the gate
      const s = s0 + 4
      const sm = river.sample(s)
      const side = k % 2 ? 1 : -1
      const m = new THREE.Mesh(landmark(theme.id, r), vc)
      m.position.copy(river.point(s, side * (sm.w / 2 + 6.5), 1.5))
      m.rotation.y = -sm.th + (side > 0 ? -Math.PI / 2 : Math.PI / 2)
      m.castShadow = true
      this.group.add(m)
    })
    if (this.pads.length) {
      // three chevrons pointing downstream
      const parts: THREE.BufferGeometry[] = []
      for (let i = 0; i < 3; i++) {
        const sh = new THREE.Shape()
        sh.moveTo(-1.3, 0); sh.lineTo(0, -1.1); sh.lineTo(1.3, 0); sh.lineTo(1.3, 0.55); sh.lineTo(0, -0.5); sh.lineTo(-1.3, 0.55); sh.closePath()
        const g = new THREE.ShapeGeometry(sh)
        g.rotateX(-Math.PI / 2)
        g.rotateY(Math.PI)
        g.translate(0, 0, -i * 1.3 + 1.3)
        parts.push(g)
      }
      const g = mergeGeometries(parts)
      this.padMesh = new THREE.InstancedMesh(g, this.padMat, this.pads.length)
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1)
      this.pads.forEach((p, i) => {
        const sm = river.sample(p.s)
        q.setFromAxisAngle(up, -sm.th)
        this.padMesh!.setMatrixAt(i, m.compose(river.point(p.s, p.lat, 0.1), q, one))
      })
      this.padMesh.frustumCulled = false
      this.group.add(this.padMesh)
    }
    if (this.buoyPos.length) {
      const g = mergeGeometries([
        col(new THREE.CylinderGeometry(0.35, 0.45, 0.9, 10), 0xe5533d),
        col(at(new THREE.CylinderGeometry(0.36, 0.36, 0.22, 10), 0, 0.2, 0), 0xffffff),
        col(at(new THREE.ConeGeometry(0.25, 0.5, 8), 0, 0.7, 0), 0xffd34d),
      ])
      this.buoys = new THREE.InstancedMesh(g, vc, this.buoyPos.length)
      this.buoys.frustumCulled = false
      this.group.add(this.buoys)
    }
    scene.add(this.group)
    this.update(0)
  }

  reset() {
    for (const g of this.gates) { g.passed = false; g.missed = false }
    for (const p of this.pads) p.used = false
  }

  update(t: number) {
    this.padMat.color.setHSL(0.13 - Math.abs(Math.sin(t * 4)) * 0.05, 1, 0.55 + Math.sin(t * 8) * 0.1)
    if (!this.buoys) return
    const q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3()
    this.buoyPos.forEach((b, i) => {
      p.copy(b)
      p.y += Math.sin(t * 2.4 + i) * 0.08
      q.setFromEuler(new THREE.Euler(Math.sin(t * 1.7 + i) * 0.12, 0, Math.cos(t * 1.3 + i) * 0.12))
      this.buoys!.setMatrixAt(i, this.mat.compose(p, q, one))
    })
    this.buoys.instanceMatrix.needsUpdate = true
  }
}
