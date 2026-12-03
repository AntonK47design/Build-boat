import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { densify, WORLDS, type WorldSpec } from './level'
import { RAPIER, type Physics } from '../sim/physics'
import { numberPlate, rng } from '../render/textures'

const DOCK_WIDTH = 30
/** Global pace of the river (1 = values in level.ts). */
export const SPEED_SCALE = 2.55 // was 2.2: livelier rides
const HARBOR_WIDTH = 40

export interface RiverSample { x: number; z: number; th: number; w: number; lvl: number; cur: number; rapid: number }

/**
 * River centre-line sampled every metre. `s` is the distance downstream;
 * section 1 starts at s = 0, the dock lies at negative s.
 */
export class River {
  readonly sMin: number
  readonly sMax: number
  readonly sectionStarts: number[] = []
  readonly harborStart: number
  readonly finishS: number
  readonly waterfalls: { s: number; drop: number }[] = []
  readonly samples: RiverSample[] = []
  readonly dockS = -14
  /** River stretches split by an island (no pull to the middle there). */
  readonly islands: { s0: number; s1: number; s: number; len: number; width: number }[] = []
  readonly whirlpools: { s: number; lat: number; r: number; x: number; z: number; y: number }[] = []
  /** Stretch that gets meshes, colliders and obstacles (endless rivers build only around the boat). */
  readonly vMin: number
  readonly vMax: number

  constructor(public spec: WorldSpec, view?: { s0: number; s1: number }) {
    densify(spec)
    this.sMin = -spec.dockLength
    let acc = 0
    for (const sec of spec.sections) {
      this.sectionStarts.push(acc)
      acc += sec.length
    }
    this.harborStart = acc
    this.finishS = acc + 10
    this.sMax = acc + spec.harborLength
    this.vMin = Math.max(this.sMin, view?.s0 ?? this.sMin)
    this.vMax = Math.min(this.sMax, view?.s1 ?? this.sMax)
    const n = Math.round(this.sMax - this.sMin) + 1
    // raw per-metre targets
    const wT: number[] = []
    const curT: number[] = []
    const rapid: number[] = []
    const dTh: number[] = []
    const drops: number[] = []
    for (let i = 0; i < n; i++) {
      const s = this.sMin + i
      let w = DOCK_WIDTH, cur = 0, rp = 0, dth = 0, drop = 0
      if (s >= 0 && s < this.harborStart) {
        const k = this.sectionAt(s)
        const sec = spec.sections[k]
        const ls = s - this.sectionStarts[k]
        w = sec.width
        cur = sec.current * SPEED_SCALE
        for (const nr of sec.narrows ?? []) if (ls >= nr.at && ls < nr.at + nr.len) w = nr.width
        for (const rp2 of sec.rapids ?? []) if (ls >= rp2.at && ls < rp2.at + rp2.len) { rp = 1; cur *= 1.45 }
        for (const c of sec.curves ?? []) if (ls >= c.at && ls < c.at + c.len) dth = (c.angle * Math.PI / 180) / c.len
        if (sec.waterfall && Math.round(sec.waterfall.at) === Math.round(ls)) {
          drop = sec.waterfall.drop
          this.waterfalls.push({ s, drop })
        }
      } else if (s >= this.harborStart) {
        w = HARBOR_WIDTH
        cur = Math.max(0.4, 2.5 - (s - this.harborStart) * 0.12)
      } else {
        cur = s < -24 ? 0 : Math.min(1, (s + 24) / 20) * spec.sections[0].current * SPEED_SCALE
      }
      wT.push(w)
      curT.push(cur)
      rapid.push(rp)
      dTh.push(dth)
      drops.push(drop)
    }
    // smooth width & current
    const smooth = (arr: number[], r: number) => arr.map((_, i) => {
      let sum = 0, c = 0
      for (let j = i - r; j <= i + r; j++) if (j >= 0 && j < arr.length) { sum += arr[j]; c++ }
      return sum / c
    })
    const wS = smooth(wT, 7)
    const cS = smooth(curT, 4)
    const rS = smooth(rapid, 3)
    let x = 0, z = -this.sMin, th = 0, lvl = 0
    // integrate so that s=0 sits at z = 0 roughly
    for (let i = 0; i < n; i++) {
      lvl -= drops[i]
      this.samples.push({ x, z, th, w: wS[i], lvl, cur: cS[i], rapid: rS[i] })
      th += dTh[i]
      x += Math.sin(th)
      z -= Math.cos(th)
    }
    // shift so that s = 0 is the origin
    const o = this.samples[Math.round(-this.sMin)]
    for (const sm of this.samples) { sm.x -= o.x; sm.z -= o.z }
    spec.sections.forEach((sec, k) => {
      for (const f of sec.features ?? []) {
        if (f.type !== 'island') continue
        const s = this.sectionStarts[k] + f.at + f.len / 2
        this.islands.push({ s0: s - f.len / 2 - 6, s1: s + f.len / 2 + 6, s, len: f.len, width: f.width })
      }
      for (const ob of sec.obstacles) {
        if (ob.type !== 'whirl') continue
        const s = this.sectionStarts[k] + ob.at
        const lat = ob.lat * (this.sample(s).w / 2 - 1)
        const p = this.point(s, lat)
        this.whirlpools.push({ s, lat, r: ob.r, x: p.x, z: p.z, y: p.y })
      }
    })
  }

  /** Does section k overlap the built stretch? */
  sectionInView(k: number) {
    const s0 = this.sectionStarts[k], s1 = s0 + this.spec.sections[k].length
    return s1 >= this.vMin && s0 <= this.vMax
  }

  /**
   * Random scatter that stays put when the built stretch moves: the river is cut
   * into fixed 40 m bins, each with its own seed; only bins in view are visited.
   */
  scatter(seed: number, perMetre: number, fn: (r: () => number, s0: number, s1: number) => void) {
    const BIN = 40
    const b0 = Math.floor((this.vMin - this.sMin) / BIN), b1 = Math.ceil((this.vMax - this.sMin) / BIN)
    let carry = 0
    for (let b = b0; b < b1; b++) {
      const r = rng(seed * 7919 + b * 104729)
      const s0 = this.sMin + b * BIN
      const s1 = Math.min(s0 + BIN, this.sMax)
      carry += (s1 - s0) * perMetre
      const n = Math.floor(carry + r() * 0.999)
      carry = 0
      for (let i = 0; i < n; i++) fn(r, s0, s1)
    }
  }

  sectionAt(s: number): number {
    for (let k = this.sectionStarts.length - 1; k >= 0; k--) if (s >= this.sectionStarts[k]) return k
    return -1
  }

  sample(s: number): RiverSample {
    const f = Math.min(Math.max(s - this.sMin, 0), this.samples.length - 1.001)
    const i = Math.floor(f)
    const t = f - i
    const a = this.samples[i], b = this.samples[i + 1]
    return {
      x: a.x + (b.x - a.x) * t,
      z: a.z + (b.z - a.z) * t,
      th: a.th + (b.th - a.th) * t,
      w: a.w + (b.w - a.w) * t,
      lvl: t < 0.5 ? a.lvl : b.lvl, // waterfalls are hard steps
      cur: a.cur + (b.cur - a.cur) * t,
      rapid: a.rapid + (b.rapid - a.rapid) * t,
    }
  }

  levelAt(s: number) {
    const i = Math.round(Math.min(Math.max(s - this.sMin, 0), this.samples.length - 1))
    return this.samples[i].lvl
  }

  /** World point for river coordinate (s, lateral offset). */
  point(s: number, lat: number, yOff = 0, out = new THREE.Vector3()) {
    const sm = this.sample(s)
    return out.set(sm.x + Math.cos(sm.th) * lat, sm.lvl + yOff, sm.z + Math.sin(sm.th) * lat)
  }

  tangent(s: number, out = new THREE.Vector3()) {
    const th = this.sample(s).th
    return out.set(Math.sin(th), 0, -Math.cos(th))
  }

  /** Project a world xz position onto the river; returns s and lateral. */
  project(x: number, z: number, guess: number): { s: number; lat: number } {
    let s = guess
    for (let it = 0; it < 3; it++) {
      const sm = this.sample(s)
      const dx = x - sm.x, dz = z - sm.z
      const d = dx * Math.sin(sm.th) - dz * Math.cos(sm.th)
      s = Math.min(Math.max(s + d, this.sMin), this.sMax)
    }
    const sm = this.sample(s)
    const lat = (x - sm.x) * Math.cos(sm.th) + (z - sm.z) * Math.sin(sm.th)
    return { s, lat }
  }

  // ------------------------------------------------------------ physics
  buildColliders(phys: Physics) {
    const body = phys.world.createRigidBody(RAPIER.RigidBodyDesc.fixed())
    const seg = 4
    const q = new THREE.Quaternion()
    const up = new THREE.Vector3(0, 1, 0)
    for (let s = this.sMin + seg / 2 + Math.floor((this.vMin - this.sMin) / seg) * seg; s < this.vMax; s += seg) {
      const sm = this.sample(s)
      q.setFromAxisAngle(up, -sm.th)
      const rot = { x: q.x, y: q.y, z: q.z, w: q.w }
      for (const side of [-1, 1]) {
        const p = this.point(s, side * (sm.w / 2 + 2.5), 0.5)
        const c = phys.world.createCollider(
          RAPIER.ColliderDesc.cuboid(2.5, 4, seg / 2 + 0.3).setTranslation(p.x, p.y, p.z).setRotation(rot).setFriction(0.3),
          body,
        )
        phys.tag(c, { kind: 'bank' })
      }
      const pb = this.point(s, 0, -4.5)
      const cb = phys.world.createCollider(
        RAPIER.ColliderDesc.cuboid(sm.w / 2 + 1, 0.5, seg / 2 + 0.3).setTranslation(pb.x, pb.y, pb.z).setRotation(rot),
        body,
      )
      phys.tag(cb, { kind: 'bed' })
    }
  }

  // ------------------------------------------------------------ themes
  /** World whose look the river has at s (sections can carry their own theme). */
  themeAt(s: number): WorldSpec {
    const n = this.spec.sections.length
    const k = s < 0 ? 0 : Math.min(n - 1, Math.max(0, this.sectionAt(s)))
    const id = this.spec.sections[k]?.theme ?? this.spec.id
    return WORLDS[id - 1] ?? this.spec
  }

  get mixed() {
    return this.spec.sections.some((sec) => sec.theme !== undefined && sec.theme !== this.spec.id)
  }

  /** Two themes and a 0..1 blend, so colours fade over 24 m at a change. */
  themeBlend(s: number): { a: WorldSpec; b: WorldSpec; t: number } {
    const a = this.themeAt(s - 12), b = this.themeAt(s + 12)
    if (a === b) return { a, b, t: 0 }
    let edge = s
    for (const st of this.sectionStarts) if (st > s - 12 && st <= s + 12) { edge = st; break }
    return { a, b, t: Math.min(1, Math.max(0, (s - (edge - 12)) / 24)) }
  }

  palColor(s: number, key: keyof WorldSpec['palette'], out = new THREE.Color()) {
    const { a, b, t } = this.themeBlend(s)
    return out.set(a.palette[key]).lerp(new THREE.Color(b.palette[key]), t)
  }

  // ------------------------------------------------------------ visuals
  buildMeshes(scene: THREE.Scene): { water: THREE.ShaderMaterial; falls: THREE.ShaderMaterial; group: THREE.Group } {
    const group = new THREE.Group()
    const pal = this.spec.palette
    const water = makeWaterMaterial(pal.water, pal.deep)
    // water strips, split at waterfalls
    const breaks = [this.vMin, ...this.waterfalls.map((w) => w.s).filter((s) => s > this.vMin && s < this.vMax), this.vMax]
    for (let b = 0; b < breaks.length - 1; b++) {
      const g = this.waterStrip(breaks[b], breaks[b + 1] - (b < breaks.length - 2 ? 0.5 : 0))
      const m = new THREE.Mesh(g, water)
      m.frustumCulled = false
      group.add(m)
    }
    const falls = makeFallMaterial()
    for (const wf of this.waterfalls) {
      if (wf.s < this.vMin || wf.s > this.vMax) continue
      const sm = this.sample(wf.s - 0.5)
      const top = sm.lvl
      const bottom = top - wf.drop
      const geo = new THREE.PlaneGeometry(sm.w + 2, wf.drop + 0.6, 1, 1)
      const m = new THREE.Mesh(geo, falls)
      const p = this.point(wf.s - 0.2, 0, 0)
      m.position.set(p.x, (top + bottom) / 2 - 0.1, p.z)
      m.rotation.y = -sm.th
      group.add(m)
      // foam pool
      const fg = new THREE.CircleGeometry(1, 20)
      fg.scale(sm.w / 2 + 1, 2.2, 1)
      const foam = new THREE.Mesh(fg, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.75, depthWrite: false }))
      const pf = this.point(wf.s + 1.2, 0, -wf.drop + 0.05)
      foam.position.copy(pf)
      foam.rotation.set(-Math.PI / 2, 0, sm.th)
      foam.userData.pulse = true
      group.add(foam)
    }
    group.add(this.terrain(-1), this.terrain(1))
    if (this.spec.heat || this.spec.sections.some((sec) => sec.theme && WORLDS[sec.theme - 1]?.heat)) group.add(this.lavaPools())
    group.add(this.trees(), this.vegetation())
    group.add(this.gates())
    group.add(this.dockProps())
    scene.add(group)
    return { water, falls, group }
  }

  private waterStrip(s0: number, s1: number) {
    const cols = 8
    const pos: number[] = [], uv: number[] = [], spd: number[] = [], idx: number[] = [], sh: number[] = [], dp: number[] = []
    let rows = 0
    const cs = new THREE.Color(), cd = new THREE.Color()
    for (let s = s0; s <= s1 + 0.001; s += 1) {
      const sm = this.sample(s)
      const lvl = this.levelAt(Math.min(s, s1 - 0.01))
      this.palColor(s, 'water', cs)
      this.palColor(s, 'deep', cd)
      for (let c = 0; c <= cols; c++) {
        const u = c / cols
        const lat = (u - 0.5) * (sm.w + 3)
        pos.push(sm.x + Math.cos(sm.th) * lat, lvl, sm.z + Math.sin(sm.th) * lat)
        uv.push(u, s)
        spd.push(sm.cur)
        sh.push(cs.r, cs.g, cs.b)
        dp.push(cd.r, cd.g, cd.b)
      }
      rows++
    }
    for (let r = 0; r < rows - 1; r++) for (let c = 0; c < cols; c++) {
      const a = r * (cols + 1) + c, b = a + 1, d = a + cols + 1, e = d + 1
      idx.push(a, b, d, b, e, d)
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
    g.setAttribute('aSpeed', new THREE.Float32BufferAttribute(spd, 1))
    g.setAttribute('aShallow', new THREE.Float32BufferAttribute(sh, 3))
    g.setAttribute('aDeep', new THREE.Float32BufferAttribute(dp, 3))
    g.setIndex(idx)
    return g
  }

  private terrain(side: -1 | 1) {
    const pal = this.spec.palette
    const hash = (a: number, b: number) => { const x = Math.sin(a * 127.1 + b * 311.7 + side * 74.7) * 43758.5453; return x - Math.floor(x) }
    const offs = (w: number) => [0, w / 2 - 2, w / 2 + 0.4, w / 2 + 2, w / 2 + 5, w / 2 + 12, w / 2 + 24, w / 2 + 45]
    const hts = [-4, -3.4, -0.15, 0.9, 1.8, 3.6, 7, 12]
    const pos: number[] = [], col: number[] = [], idx: number[] = []
    void pal
    const cSand = new THREE.Color(), cGrass = new THREE.Color(), cDeep = new THREE.Color(), cHigh = new THREE.Color()
    const step = 2
    let rows = 0
    const K = 8
    const noise: number[][] = []
    const t0 = this.vMin <= this.sMin ? this.sMin - 20 : this.sMin + Math.floor((this.vMin - this.sMin) / step) * step
    const t1 = this.vMax >= this.sMax ? this.sMax + 20 : this.vMax
    for (let s = t0; s <= t1; s += step) {
      const sm = this.sample(s)
      const o = offs(sm.w)
      const nrow: number[] = []
      this.palColor(s, 'sand', cSand)
      this.palColor(s, 'grass', cGrass)
      cDeep.copy(cSand).multiplyScalar(0.7)
      cHigh.copy(cGrass).multiplyScalar(0.78)
      for (let c = 0; c < K; c++) {
        const lat = side * o[c]
        const n = c >= 4 ? (hash(Math.round(s / step), c) - 0.5) * (c - 3) * 1.4 : 0
        nrow.push(n)
        const h = sm.lvl + hts[c] + n
        pos.push(sm.x + Math.cos(sm.th) * lat, h, sm.z + Math.sin(sm.th) * lat)
        const cc = hts[c] < -1 ? cDeep : hts[c] < 1 ? cSand : c >= 6 ? cHigh : cGrass
        col.push(cc.r, cc.g, cc.b)
      }
      noise.push(nrow)
      rows++
    }
    for (let rr = 0; rr < rows - 1; rr++) for (let c = 0; c < K - 1; c++) {
      const a = rr * K + c, b = a + 1, d = a + K, e = d + 1
      if (side > 0) idx.push(a, b, d, b, e, d)
      else idx.push(a, d, b, b, d, e)
    }
    let g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
    g.setIndex(idx)
    g = g.toNonIndexed()
    g.computeVertexNormals()
    const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }))
    m.receiveShadow = true
    m.frustumCulled = false
    return m
  }

  /** Glowing lava pools on the banks (no collision). */
  private lavaPools() {
    const g = new THREE.CircleGeometry(1, 10)
    g.rotateX(-Math.PI / 2)
    const mats: THREE.Matrix4[] = []
    const q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3()
    this.scatter(77, 0.09, (r, s0, s1) => {
      const s = s0 + r() * (s1 - s0)
      const side = r() < 0.5 ? -1 : 1, rd = r(), k = 0.8 + r() * 1.8, kk = 1 + r()
      if (!this.themeAt(s).heat) return
      const sm = this.sample(s)
      const d = sm.w / 2 + 6 + rd * 6
      this.point(s, side * d, 1.8 + (d - sm.w / 2 - 5) / 7 * 1.8 + 0.12, p)
      sc.set(k * kk, 1, k)
      mats.push(new THREE.Matrix4().compose(p, q, sc))
    })
    const m = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial({ color: 0xff6a1a }), Math.max(1, mats.length))
    mats.forEach((x, i) => m.setMatrixAt(i, x))
    m.count = mats.length
    m.frustumCulled = false
    return m
  }

  /** Height of the bank at a distance d from the river edge (matches terrain()). */
  private bankHeight(d: number) {
    const o = [0.4, 2, 5, 12, 24], h = [-0.15, 0.9, 1.8, 3.6, 7]
    if (d <= o[0]) return h[0]
    for (let i = 1; i < o.length; i++) if (d <= o[i]) return h[i - 1] + (h[i] - h[i - 1]) * (d - o[i - 1]) / (o[i] - o[i - 1])
    return h[h.length - 1]
  }

  /** Bushes and flowers / crystals along the banks. */
  private vegetation() {
    const g = new THREE.Group()
    const bushG = new THREE.IcosahedronGeometry(0.8, 0)
    bushG.scale(1, 0.7, 1)
    const flowerG = this.spec.id === 3 || this.spec.id === 4 ? new THREE.OctahedronGeometry(0.35, 0) : new THREE.SphereGeometry(0.16, 6, 4)
    const FLOWERS: Record<number, number[]> = { 1: [0xff6fa8, 0xffd34d, 0xffffff, 0x8b5cd6], 2: [0xe5533d, 0xff9a3c, 0xffd34d], 3: [0xbfe9ff, 0xffffff, 0x9fd8ff], 4: [0xff7a1a, 0xffb02e, 0xff4a1a] }
    const bushM: THREE.Matrix4[] = [], bushC: THREE.Color[] = [], flM: THREE.Matrix4[] = [], flC: THREE.Color[] = []
    const q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0)
    const place = (r: () => number, s0: number, s1: number, dMin: number, dMax: number) => {
      const s = s0 + r() * (s1 - s0)
      const sm = this.sample(s)
      const side = r() < 0.5 ? -1 : 1
      const d = dMin + r() * (dMax - dMin)
      this.point(s, side * (sm.w / 2 + d), this.bankHeight(d), p)
      return s
    }
    this.scatter(1234 + this.spec.id, 1 / 2.2, (r, s0, s1) => {
      const s = place(r, s0, s1, 1.6, 16)
      const k = 0.6 + r() * 0.9
      q.setFromAxisAngle(up, r() * 6)
      sc.set(k, k * (0.7 + r() * 0.5), k)
      bushM.push(new THREE.Matrix4().compose(p, q, sc))
      bushC.push(this.palColor(s, 'tree').offsetHSL((r() - 0.5) * 0.05, 0.05, 0.05 + r() * 0.12))
    })
    this.scatter(4321 + this.spec.id, 2 / 2.2, (r, s0, s1) => {
      const s = place(r, s0, s1, 1.2, 9)
      p.y += 0.12
      sc.setScalar(0.7 + r() * 0.8)
      q.setFromAxisAngle(up, r() * 6)
      flM.push(new THREE.Matrix4().compose(p, q, sc))
      const fc = FLOWERS[this.themeAt(s).id] ?? [0xffffff]
      flC.push(new THREE.Color(fc[Math.floor(r() * fc.length)]))
    })
    const inst = (geo: THREE.BufferGeometry, mat: THREE.Material, ms: THREE.Matrix4[], cs: THREE.Color[]) => {
      const m = new THREE.InstancedMesh(geo, mat, Math.max(1, ms.length))
      ms.forEach((x, i) => { m.setMatrixAt(i, x); m.setColorAt(i, cs[i]) })
      m.count = ms.length
      m.frustumCulled = false
      return m
    }
    g.add(
      inst(bushG, new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true }), bushM, bushC),
      inst(flowerG, new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: this.spec.id === 4 ? 0x552200 : 0x000000 }), flM, flC),
    )
    return g
  }

  private trees() {
    const styles = new Map<string, WorldSpec>()
    for (const sec of this.spec.sections) { const w = WORLDS[(sec.theme ?? this.spec.id) - 1] ?? this.spec; styles.set(w.trees ?? 'round', w) }
    if (!styles.size) styles.set(this.spec.trees ?? 'round', this.spec)
    const g = new THREE.Group()
    for (const [style] of styles) g.add(this.treesOfStyle(style, styles.size > 1))
    return g
  }

  private treesOfStyle(style: string, filter: boolean) {
    const jungle = style === 'jungle'
    const trunkG = new THREE.CylinderGeometry(0.25, 0.35, jungle ? 4 : 1.6, 6)
    trunkG.translate(0, jungle ? 2 : 0.8, 0)
    const pine = style === 'pine'
    const dead = style === 'dead'
    const crownG = pine ? new THREE.ConeGeometry(1.3, 3.8, 6) : dead ? new THREE.ConeGeometry(0.35, 2.2, 4) : new THREE.IcosahedronGeometry(1.5, 0)
    if (jungle) crownG.scale(1.7, 0.75, 1.7)
    crownG.translate(0, jungle ? 4.6 : pine ? 3.1 : 2.6, 0)
    const rockG = new THREE.DodecahedronGeometry(1, 0)
    const treeM: THREE.Matrix4[] = [], crownC: THREE.Color[] = [], rockM: THREE.Matrix4[] = []
    const q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0)
    this.scatter(99 + style.length, 1 / (jungle ? 3 : 4.5), (r, s0, s1) => {
      const s = s0 + r() * (s1 - s0)
      const side = r() < 0.5 ? -1 : 1, rd = r(), k = 0.7 + r() * 0.8, k2 = 0.8 + r() * 0.5, yaw = r() * 6.28
      const hue = (r() - 0.5) * 0.06, lum = (r() - 0.5) * 0.12
      const sr = s0 + r() * (s1 - s0), sideR = r() < 0.5 ? -1 : 1, dr = r(), kr = 0.4 + r() * 0.7
      q.setFromAxisAngle(up, yaw)
      if (!filter || (this.themeAt(s).trees ?? 'round') === style) {
        const sm = this.sample(s)
        const d = sm.w / 2 + 5 + rd * 26
        const h = sm.lvl + (d - sm.w / 2 < 12 ? 1.8 + (d - sm.w / 2 - 5) / 7 * 1.8 : 3.6 + (d - sm.w / 2 - 12) / 12 * 3.4)
        this.point(s, side * d, 0, p)
        p.y = h - 0.2
        sc.set(k, k * k2, k)
        treeM.push(new THREE.Matrix4().compose(p, q, sc))
        crownC.push(this.palColor(s, 'tree').offsetHSL(hue, 0, lum))
      }
      // decorative rocks closer to the water
      if (!filter || (this.themeAt(sr).trees ?? 'round') === style) {
        const sm2 = this.sample(sr)
        this.point(sr, sideR * (sm2.w / 2 + 1.5 + dr * 3), 0.3, p)
        sc.set(kr * 1.3, kr, kr)
        rockM.push(new THREE.Matrix4().compose(p, q, sc))
      }
    })
    const inst = (geo: THREE.BufferGeometry, mat: THREE.Material, ms: THREE.Matrix4[], cs?: THREE.Color[]) => {
      const m = new THREE.InstancedMesh(geo, mat, Math.max(1, ms.length))
      ms.forEach((x, i) => { m.setMatrixAt(i, x); if (cs) m.setColorAt(i, cs[i]) })
      m.count = ms.length
      m.frustumCulled = false
      return m
    }
    const trunks = inst(trunkG, new THREE.MeshLambertMaterial({ color: 0x8a5a33, flatShading: true }), treeM)
    const crowns = inst(crownG, new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true }), treeM, crownC)
    const rocks = inst(rockG, new THREE.MeshLambertMaterial({ color: 0xb8b0a4, flatShading: true }), rockM)
    crowns.castShadow = true
    const g = new THREE.Group()
    g.add(trunks, crowns, rocks)
    return g
  }

  private gates() {
    const g = new THREE.Group()
    const post = new THREE.CylinderGeometry(0.22, 0.28, 5, 8)
    for (let k = 0; k < this.sectionStarts.length; k++) {
      if (!this.sectionInView(k)) continue
      const s = this.sectionStarts[k] + 0.01
      const sm = this.sample(s)
      const parts: THREE.BufferGeometry[] = []
      for (const side of [-1, 1]) {
        const pg = post.clone()
        const p = this.point(s, side * (sm.w / 2 + 0.6), 2.2)
        pg.translate(p.x, p.y, p.z)
        parts.push(pg)
      }
      const bar = new THREE.BoxGeometry(sm.w + 1.6, 0.35, 0.35)
      bar.rotateY(-sm.th)
      const pc = this.point(s, 0, 4.6)
      bar.translate(pc.x, pc.y, pc.z)
      parts.push(bar)
      const mesh = new THREE.Mesh(mergeGeometries(parts), new THREE.MeshLambertMaterial({ color: k % 2 ? 0xf2b134 : 0xe5533d }))
      g.add(mesh)
      const plate = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.2), new THREE.MeshBasicMaterial({ map: numberPlate(String(k + 1)), side: THREE.DoubleSide, transparent: true }))
      plate.position.copy(this.point(s, 0, 5.4))
      plate.rotation.y = -sm.th
      g.add(plate)
    }
    return g
  }

  private dockProps() {
    const g = new THREE.Group()
    const wood = new THREE.MeshLambertMaterial({ color: 0xa8763e, flatShading: true })
    // pier along the left bank next to the dock position
    const parts: THREE.BufferGeometry[] = []
    const ds = this.dockS
    const sm = this.sample(ds)
    const dock = ds - 12 >= this.vMin
    const harbor = this.harborStart + 30 <= this.vMax + 0.001 && !this.spec.noHarbor
    for (let i = -3; i <= 3 && dock; i++) {
      const b = new THREE.BoxGeometry(3, 0.25, 1.8)
      b.rotateY(-sm.th)
      const p = this.point(ds + i * 2, -(sm.w / 2 - 4), 0.7)
      b.translate(p.x, p.y, p.z)
      parts.push(b)
      for (const sd of [-1.3, 1.3]) {
        const pl = new THREE.CylinderGeometry(0.15, 0.15, 3, 6)
        const pp = this.point(ds + i * 2, -(sm.w / 2 - 4) + sd, -0.6)
        pl.translate(pp.x, pp.y, pp.z)
        parts.push(pl)
      }
    }
    // harbor pier and lighthouse
    const hs = this.harborStart + 22
    const hm = this.sample(hs)
    for (let i = -4; i <= 4 && harbor; i++) {
      const b = new THREE.BoxGeometry(4, 0.3, 1.9)
      b.rotateY(-hm.th)
      const p = this.point(hs + i * 2, 6, 0.6)
      b.translate(p.x, p.y, p.z)
      parts.push(b)
    }
    if (parts.length) g.add(new THREE.Mesh(mergeGeometries(parts), wood))
    if (harbor) {
    const tower = new THREE.CylinderGeometry(1.1, 1.6, 9, 10)
    const lh = new THREE.Mesh(tower, new THREE.MeshLambertMaterial({ color: 0xffffff }))
    lh.position.copy(this.point(this.harborStart + 8, hm.w / 2 + 3, 5.5))
    g.add(lh)
    const cap = new THREE.Mesh(new THREE.ConeGeometry(1.5, 2, 10), new THREE.MeshLambertMaterial({ color: 0xe5533d }))
    cap.position.copy(lh.position).add(new THREE.Vector3(0, 5.5, 0))
    g.add(cap)
    for (let i = 0; i < 3; i++) {
      const stripe = new THREE.Mesh(new THREE.CylinderGeometry(1.25 + i * 0.12, 1.32 + i * 0.12, 0.9, 10), new THREE.MeshLambertMaterial({ color: 0xe5533d }))
      stripe.position.copy(lh.position).add(new THREE.Vector3(0, -3 + i * 2.6, 0))
      g.add(stripe)
    }
    }
    // dock hut
    const hut = new THREE.Mesh(new THREE.BoxGeometry(4, 3, 4), new THREE.MeshLambertMaterial({ color: 0xf4f1e6, flatShading: true }))
    hut.position.copy(this.point(ds - 6, -(sm.w / 2 + 5), 3.3))
    hut.rotation.y = -sm.th
    const roof = new THREE.Mesh(new THREE.ConeGeometry(3.4, 2, 4), new THREE.MeshLambertMaterial({ color: 0x2f7fd8, flatShading: true }))
    roof.position.copy(hut.position).add(new THREE.Vector3(0, 2.5, 0))
    roof.rotation.y = -sm.th + Math.PI / 4
    if (dock) g.add(hut, roof)
    return g
  }
}

function makeWaterMaterial(shallow: number, deep: number) {
  return new THREE.ShaderMaterial({
    fog: true,
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        uTime: { value: 0 },
        uShallow: { value: new THREE.Color(shallow) },
        uDeep: { value: new THREE.Color(deep) },
        uFoam: { value: new THREE.Color(0xffffff) },
        uDetail: { value: 1 },
      },
    ]),
    vertexShader: /* glsl */ `
      attribute float aSpeed;
      attribute vec3 aShallow;
      attribute vec3 aDeep;
      varying vec3 vShallow;
      varying vec3 vDeep;
      varying vec2 vUv;
      varying float vSpeed;
      #include <fog_pars_vertex>
      uniform float uTime;
      void main() {
        vUv = uv;
        vSpeed = aSpeed;
        vShallow = aShallow;
        vDeep = aDeep;
        vec3 p = position;
        p.y += sin(uv.y * 0.9 + uTime * 2.0 + uv.x * 6.0) * 0.06 * (0.5 + aSpeed * 0.15);
        vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vShallow;
      varying vec3 vDeep;
      uniform vec3 uFoam;
      uniform float uDetail;
      varying vec2 vUv;
      varying float vSpeed;
      #include <fog_pars_fragment>
      void main() {
        float edge = abs(vUv.x - 0.5) * 2.0;
        vec3 col = mix(vDeep, vShallow, smoothstep(0.15, 0.95, edge));
        float y = vUv.y - uTime * vSpeed;
        float lanes = vUv.x * 9.0 + sin(vUv.y * 0.11) * 0.6;
        float lane = fract(lanes);
        float streak = smoothstep(0.0, 0.06, lane) * smoothstep(0.16, 0.08, lane);
        float dash = smoothstep(0.55, 0.8, fract(y * 0.08 + floor(lanes) * 0.37));
        col = mix(col, uFoam, streak * dash * 0.45 * clamp(vSpeed / 3.0, 0.0, 1.6) * uDetail);
        float wob = 0.03 * sin(y * 1.3 + vUv.x * 20.0);
        float foam = smoothstep(0.84, 0.95, edge + wob);
        col = mix(col, uFoam, foam * 0.85);
        // gentle swell shading and sun glints
        col *= 0.92 + 0.08 * sin(vUv.y * 0.35 + vUv.x * 5.0 + uTime * 0.6);
        vec2 cell = floor(vec2(vUv.x * 46.0, y * 1.1));
        float h = fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453);
        float tw = fract(h * 7.0 + uTime * 0.7);
        float spark = step(0.965, h) * smoothstep(0.0, 0.15, tw) * smoothstep(0.45, 0.15, tw) * uDetail * (1.0 - foam);
        col += vec3(1.0, 0.98, 0.9) * spark * 0.8;
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  })
}

function makeFallMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    side: THREE.DoubleSide,
    uniforms: { uTime: { value: 0 } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `
      uniform float uTime; varying vec2 vUv;
      void main(){
        float lane = floor(vUv.x * 28.0);
        float f = fract(vUv.y * 2.0 + uTime * (1.6 + fract(lane * 0.73)) + lane * 0.37);
        vec3 c = mix(vec3(0.35,0.78,0.92), vec3(1.0), smoothstep(0.55, 0.95, f));
        c = mix(c, vec3(1.0), smoothstep(0.25, 0.0, vUv.y));
        gl_FragColor = vec4(c, 0.92);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })
}
