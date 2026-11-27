import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { BLOCKS, BLOCK_ORDER, COLORS, type AnimalId, type BlockId } from '../config/data'
import { makeTextures } from './textures'
import { typeOf, type Blueprint, type BlockEntry } from '../build/blueprint'

let tex: ReturnType<typeof makeTextures>

/** Paint a geometry with a single vertex colour and make sure it has uv+normal. */
function paint(g: THREE.BufferGeometry, color: number) {
  g = g.index ? g.toNonIndexed() : g
  if (!g.getAttribute('uv')) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.getAttribute('position').count * 2), 2))
  g.computeVertexNormals()
  const c = new THREE.Color(color)
  const n = g.getAttribute('position').count
  const arr = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3))
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) g.deleteAttribute(k)
  return g
}

const WHITE = 0xffffff
const GREY = 0x5b6270
const DARK = 0x2a2e36

function box(w: number, h: number, d: number, x = 0, y = 0, z = 0, col = WHITE, r = 0.06) {
  const g = r > 0 ? new RoundedBoxGeometry(w, h, d, 2, r) : new THREE.BoxGeometry(w, h, d)
  g.translate(x, y, z)
  return paint(g, col)
}

function cyl(rt: number, rb: number, h: number, seg: number, col: number, f: (g: THREE.BufferGeometry) => void) {
  const g = new THREE.CylinderGeometry(rt, rb, h, seg)
  f(g)
  return paint(g, col)
}

/** Geometry per block type, cell centred at origin, forward = -Z. */
function blockGeometry(id: BlockId): THREE.BufferGeometry {
  switch (id) {
    case 'wood': return box(0.98, 0.98, 0.98, 0, 0, 0, WHITE, 0.08)
    case 'plank': return box(0.98, 0.48, 0.98, 0, -0.25, 0, WHITE, 0.06)
    case 'foam': return box(0.98, 0.98, 0.98, 0, 0, 0, WHITE, 0.2)
    case 'stone': return box(0.98, 0.98, 0.98, 0, 0, 0, WHITE, 0.12)
    case 'rubber': return box(0.98, 0.98, 0.98, 0, 0, 0, WHITE, 0.24)
    case 'seat': return mergeGeometries([
      box(0.9, 0.3, 0.9, 0, -0.35, 0, 0xd9d9d9),
      box(0.8, 0.22, 0.8, 0, -0.1, 0, WHITE, 0.08),
      box(0.8, 0.38, 0.16, 0, 0.1, 0.34, WHITE, 0.06),
      box(0.12, 0.3, 0.6, -0.38, 0.06, 0.02, WHITE, 0.04),
      box(0.12, 0.3, 0.6, 0.38, 0.06, 0.02, WHITE, 0.04),
    ])
    case 'rudder': return mergeGeometries([
      box(0.5, 0.3, 0.5, 0, -0.35, 0, 0xd9d9d9),
      cyl(0.07, 0.07, 1.7, 6, WHITE, (g) => { g.rotateX(-0.9); g.translate(0, -0.2, 0.35) }),
      box(0.08, 0.6, 0.45, 0, -0.9, 0.95, WHITE, 0.03),
      box(0.12, 0.12, 0.3, 0, 0.45, -0.3, DARK, 0.03),
    ])
    case 'motor': return mergeGeometries([
      box(0.86, 0.7, 0.86, 0, -0.1, 0, WHITE, 0.12),
      box(0.6, 0.2, 0.6, 0, 0.32, 0, DARK, 0.06),
      cyl(0.08, 0.08, 0.9, 6, GREY, (g) => g.translate(0, -0.7, 0.45)),
      cyl(0.12, 0.12, 0.3, 8, GREY, (g) => { g.rotateX(Math.PI / 2); g.translate(0, -1.05, 0.5) }),
      box(0.7, 0.1, 0.12, 0, -1.05, 0.62, GREY, 0.02),
      box(0.1, 0.7, 0.12, 0, -1.05, 0.62, GREY, 0.02),
    ])
    case 'rocket': return mergeGeometries([
      box(0.9, 0.24, 0.9, 0, -0.38, 0, 0xd9d9d9),
      cyl(0.3, 0.3, 0.8, 10, WHITE, (g) => { g.rotateX(Math.PI / 2); g.translate(0, 0.05, 0.05) }),
      cyl(0, 0.3, 0.35, 10, 0xe5533d, (g) => { g.rotateX(-Math.PI / 2); g.translate(0, 0.05, -0.52) }),
      cyl(0.22, 0.32, 0.18, 10, DARK, (g) => { g.rotateX(Math.PI / 2); g.translate(0, 0.05, 0.53) }),
      box(0.06, 0.3, 0.25, 0.3, 0.15, 0.3, 0xe5533d, 0.02),
      box(0.06, 0.3, 0.25, -0.3, 0.15, 0.3, 0xe5533d, 0.02),
    ])
    case 'balloon': return mergeGeometries([
      box(0.6, 0.3, 0.6, 0, -0.35, 0, 0xd9d9d9),
      cyl(0.02, 0.02, 1.2, 4, 0xeeeeee, (g) => g.translate(0, 0.4, 0)),
      paint(new THREE.SphereGeometry(0.55, 12, 9).scale(1, 1.15, 1).translate(0, 1.45, 0), WHITE),
      cyl(0, 0.1, 0.15, 6, WHITE, (g) => g.translate(0, 0.85, 0)),
    ])
    case 'magnet': return mergeGeometries([
      box(0.9, 0.3, 0.9, 0, -0.35, 0, 0xd9d9d9),
      paint(new THREE.TorusGeometry(0.3, 0.13, 6, 12, Math.PI).rotateZ(Math.PI).translate(0, 0.15, 0), WHITE),
      box(0.26, 0.2, 0.26, -0.3, 0.2, 0, 0xeeeeee, 0.03),
      box(0.26, 0.2, 0.26, 0.3, 0.2, 0, 0xeeeeee, 0.03),
    ])
    case 'metal': return box(0.98, 0.98, 0.98, 0, 0, 0, WHITE, 0.05)
    case 'obsidian': return mergeGeometries([
      box(0.98, 0.98, 0.98, 0, 0, 0, WHITE, 0.04),
      box(0.3, 0.05, 0.3, 0.2, 0.49, -0.15, 0x8a5cd6, 0.01),
    ])
    case 'cage': {
      const parts = [box(0.95, 0.12, 0.95, 0, -0.44, 0, 0x8a8f98), box(0.95, 0.08, 0.95, 0, 0.46, 0, 0x8a8f98)]
      for (let k = 0; k < 4; k++) for (const [x, z] of [[-0.44, -0.44 + k * 0.29], [0.44, -0.44 + k * 0.29], [-0.44 + k * 0.29, -0.44], [-0.44 + k * 0.29, 0.44]] as const) {
        parts.push(cyl(0.025, 0.025, 0.9, 4, WHITE, (g) => g.translate(x, 0, z)))
      }
      return mergeGeometries(parts)
    }
    case 'ice': return box(0.98, 0.98, 0.98, 0, 0, 0, WHITE, 0.16)
    case 'gold': return mergeGeometries([
      box(0.98, 0.98, 0.98, 0, 0, 0, WHITE, 0.1),
      box(0.5, 0.06, 0.5, 0, 0.5, 0, 0xfff3b0, 0.02),
    ])
    case 'shield': return mergeGeometries([
      box(0.9, 0.3, 0.9, 0, -0.35, 0, 0xd9d9d9),
      paint(new THREE.SphereGeometry(0.42, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, -0.2, 0), WHITE),
      cyl(0.06, 0.06, 0.5, 6, 0xeeeeee, (g) => g.translate(0, 0.35, 0)),
      paint(new THREE.SphereGeometry(0.1, 8, 6).translate(0, 0.62, 0), 0xfff6a0),
    ])
    case 'cannon': return mergeGeometries([
      box(0.9, 0.3, 0.9, 0, -0.35, 0, 0x8a5a2b),
      cyl(0.17, 0.24, 1.1, 10, WHITE, (g) => { g.rotateX(Math.PI / 2 - 0.15); g.translate(0, 0.12, -0.15) }),
      cyl(0.22, 0.22, 0.12, 10, DARK, (g) => { g.rotateX(Math.PI / 2); g.translate(0, 0.2, -0.7) }),
      paint(new THREE.SphereGeometry(0.22, 10, 8).translate(0, 0.1, 0.42), WHITE),
      cyl(0.26, 0.26, 0.1, 12, 0x6b4423, (g) => { g.rotateZ(Math.PI / 2); g.translate(-0.4, -0.1, 0.05) }),
      cyl(0.26, 0.26, 0.1, 12, 0x6b4423, (g) => { g.rotateZ(Math.PI / 2); g.translate(0.4, -0.1, 0.05) }),
    ])
  }
}

const geoCache = new Map<BlockId, THREE.BufferGeometry>()
const matCache = new Map<BlockId, THREE.MeshLambertMaterial>()

export function initModels() {
  tex = makeTextures()
}

export function blockGeo(id: BlockId) {
  let g = geoCache.get(id)
  if (!g) { g = blockGeometry(id); geoCache.set(id, g) }
  return g
}

export function blockMat(id: BlockId) {
  let m = matCache.get(id)
  if (!m) {
    const map = id === 'wood' || id === 'plank' ? tex.wood : id === 'stone' ? tex.stone : id === 'foam' ? tex.foam : id === 'rubber' ? tex.rubber : id === 'metal' ? tex.metal : id === 'obsidian' ? tex.stone : tex.plain
    m = new THREE.MeshLambertMaterial({ map, vertexColors: true })
    matCache.set(id, m)
  }
  return m
}

export function blockColor(e: BlockEntry, out = new THREE.Color()) {
  const c = COLORS[e[5]] ?? -1
  return out.set(c < 0 ? BLOCKS[typeOf(e)].color : c)
}

export const cellToLocal = (e: BlockEntry | [number, number, number], dims: [number, number, number], out = new THREE.Vector3()) =>
  out.set(e[0] - (dims[0] - 1) / 2, e[1] + 0.5, e[2] - (dims[1] - 1) / 2)

/** Boat made of instanced meshes, one InstancedMesh per block type. */
export class BoatVisual {
  group = new THREE.Group()
  private meshes = new Map<BlockId, THREE.InstancedMesh>()
  private slot: { id: BlockId; i: number }[] = []
  private glow: THREE.Mesh[] = []

  constructor(public bp: Blueprint, public dims: [number, number, number], opts: { glowSeats?: boolean } = {}) {
    const byType = new Map<BlockId, number>()
    for (const b of bp.blocks) byType.set(typeOf(b), (byType.get(typeOf(b)) ?? 0) + 1)
    for (const id of BLOCK_ORDER) {
      const n = byType.get(id)
      if (!n) continue
      const m = new THREE.InstancedMesh(blockGeo(id), blockMat(id), n)
      m.castShadow = true
      m.receiveShadow = true
      m.count = 0
      this.meshes.set(id, m)
      this.group.add(m)
    }
    const mat = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1)
    const col = new THREE.Color()
    const up = new THREE.Vector3(0, 1, 0)
    for (const b of bp.blocks) {
      const id = typeOf(b)
      const m = this.meshes.get(id)!
      const i = m.count++
      cellToLocal(b, dims, p)
      q.setFromAxisAngle(up, -b[4] * Math.PI / 2)
      mat.compose(p, q, one)
      m.setMatrixAt(i, mat)
      m.setColorAt(i, blockColor(b, col))
      this.slot.push({ id, i })
      if (opts.glowSeats && id === 'seat') {
        const gm = new THREE.Mesh(new THREE.RingGeometry(0.35, 0.48, 20), new THREE.MeshBasicMaterial({ color: 0x7ff0ff, transparent: true, opacity: 0.8, depthWrite: false }))
        gm.rotation.x = -Math.PI / 2
        gm.position.copy(p).add(new THREE.Vector3(0, 0.52, 0))
        this.glow.push(gm)
        this.group.add(gm)
      }
    }
    for (const m of this.meshes.values()) {
      m.instanceMatrix.needsUpdate = true
      if (m.instanceColor) m.instanceColor.needsUpdate = true
      m.computeBoundingSphere()
    }
  }

  hideBlock(index: number) {
    const s = this.slot[index]
    const m = this.meshes.get(s.id)!
    const mat = new THREE.Matrix4()
    m.getMatrixAt(s.i, mat)
    mat.scale(new THREE.Vector3(0, 0, 0))
    m.setMatrixAt(s.i, mat)
    m.instanceMatrix.needsUpdate = true
  }

  /** Brief red flash on a damaged block. */
  tint(index: number, color: THREE.Color) {
    const s = this.slot[index]
    const m = this.meshes.get(s.id)!
    m.setColorAt(s.i, color)
    m.instanceColor!.needsUpdate = true
  }

  pulse(t: number) {
    for (const g of this.glow) (g.material as THREE.MeshBasicMaterial).opacity = 0.45 + Math.sin(t * 4) * 0.35
  }

  dispose() {
    for (const m of this.meshes.values()) m.dispose()
    for (const g of this.glow) g.geometry.dispose()
  }
}

// ------------------------------------------------------------------ animals
const animalGeo = new Map<AnimalId, THREE.BufferGeometry>()

function sphere(r: number, x: number, y: number, z: number, col: number, sx = 1, sy = 1, sz = 1) {
  return paint(new THREE.SphereGeometry(r, 10, 8).scale(sx, sy, sz).translate(x, y, z), col)
}

function animalGeometry(id: AnimalId) {
  if (id === 'hamster') {
    return mergeGeometries([
      sphere(0.27, 0, 0.25, 0.02, 0xe8a24a, 1, 0.95, 1.1),
      sphere(0.17, 0, 0.22, -0.12, 0xfff1dc, 1.1, 1, 0.8),
      sphere(0.07, -0.18, 0.47, 0.02, 0xd8902e),
      sphere(0.07, 0.18, 0.47, 0.02, 0xd8902e),
      sphere(0.05, -0.1, 0.33, -0.23, 0x111111),
      sphere(0.05, 0.1, 0.33, -0.23, 0x111111),
      sphere(0.03, 0, 0.27, -0.27, 0xff8fa3),
      sphere(0.09, -0.16, 0.2, -0.2, 0xffd0a0, 1, 0.8, 0.6),
      sphere(0.09, 0.16, 0.2, -0.2, 0xffd0a0, 1, 0.8, 0.6),
      paint(new THREE.TorusGeometry(0.12, 0.03, 5, 10).translate(0, 0.52, 0.05), 0xffd700),
    ])
  }
  if (id === 'turtle') {
    return mergeGeometries([
      sphere(0.34, 0, 0.26, 0.04, 0x4f8a4a, 1.1, 0.6, 1.2),
      sphere(0.3, 0, 0.12, 0.04, 0xd9c27a, 1.15, 0.3, 1.25),
      sphere(0.15, 0, 0.3, -0.4, 0x8fbf6a),
      sphere(0.05, -0.07, 0.36, -0.52, 0xffffff),
      sphere(0.05, 0.07, 0.36, -0.52, 0xffffff),
      sphere(0.025, -0.07, 0.36, -0.56, 0x111111),
      sphere(0.025, 0.07, 0.36, -0.56, 0x111111),
      sphere(0.09, -0.28, 0.08, -0.2, 0x8fbf6a, 1, 0.5, 1.4),
      sphere(0.09, 0.28, 0.08, -0.2, 0x8fbf6a, 1, 0.5, 1.4),
      sphere(0.09, -0.28, 0.08, 0.3, 0x8fbf6a, 1, 0.5, 1.4),
      sphere(0.09, 0.28, 0.08, 0.3, 0x8fbf6a, 1, 0.5, 1.4),
    ])
  }
  if (id === 'chicks') {
    const parts: THREE.BufferGeometry[] = []
    for (const [x, z] of [[-0.18, 0.08], [0.18, 0.08], [0, -0.16]] as const) {
      parts.push(
        sphere(0.14, x, 0.16, z, 0xffd84a),
        sphere(0.1, x, 0.33, z - 0.04, 0xffd84a),
        sphere(0.025, x - 0.04, 0.36, z - 0.13, 0x111111),
        sphere(0.025, x + 0.04, 0.36, z - 0.13, 0x111111),
        paint(new THREE.ConeGeometry(0.03, 0.07, 5).rotateX(-Math.PI / 2).translate(x, 0.32, z - 0.15), 0xf2a33a),
      )
    }
    return mergeGeometries(parts)
  }
  if (id === 'frog') {
    return mergeGeometries([
      sphere(0.3, 0, 0.2, 0.02, 0x6cc551, 1.1, 0.7, 1.1),
      sphere(0.2, 0, 0.17, -0.06, 0xd8f0a8, 1.1, 0.6, 1.1),
      sphere(0.11, -0.15, 0.42, -0.12, 0x6cc551),
      sphere(0.11, 0.15, 0.42, -0.12, 0x6cc551),
      sphere(0.08, -0.15, 0.46, -0.17, 0xffffff),
      sphere(0.08, 0.15, 0.46, -0.17, 0xffffff),
      sphere(0.04, -0.15, 0.47, -0.24, 0x111111),
      sphere(0.04, 0.15, 0.47, -0.24, 0x111111),
      sphere(0.1, -0.28, 0.06, 0.12, 0x5aa840, 1, 0.5, 1.6),
      sphere(0.1, 0.28, 0.06, 0.12, 0x5aa840, 1, 0.5, 1.6),
      sphere(0.05, 0, 0.25, -0.31, 0xe5533d, 2.2, 0.5, 0.5),
    ])
  }
  if (id === 'penguin') {
    return mergeGeometries([
      sphere(0.3, 0, 0.32, 0, 0x2b2f3a, 1, 1.25, 1),
      sphere(0.24, 0, 0.28, -0.1, 0xffffff, 1, 1.15, 0.8),
      sphere(0.06, -0.1, 0.55, -0.24, 0xffffff, 1, 1.2, 1),
      sphere(0.06, 0.1, 0.55, -0.24, 0xffffff, 1, 1.2, 1),
      sphere(0.03, -0.1, 0.55, -0.29, 0x111111),
      sphere(0.03, 0.1, 0.55, -0.29, 0x111111),
      paint(new THREE.ConeGeometry(0.06, 0.16, 6).rotateX(-Math.PI / 2).translate(0, 0.46, -0.3), 0xf2a33a),
      sphere(0.09, -0.12, 0.03, -0.12, 0xf2a33a, 1, 0.4, 1.5),
      sphere(0.09, 0.12, 0.03, -0.12, 0xf2a33a, 1, 0.4, 1.5),
      sphere(0.08, -0.3, 0.32, 0, 0x2b2f3a, 0.5, 1.6, 1),
      sphere(0.08, 0.3, 0.32, 0, 0x2b2f3a, 0.5, 1.6, 1),
    ])
  }
  return mergeGeometries([
    sphere(0.26, 0, 0.24, 0.05, 0xf0a04b, 1, 0.9, 1.2),
    sphere(0.22, 0, 0.52, -0.12, 0xf0a04b),
    paint(new THREE.ConeGeometry(0.08, 0.16, 4).translate(-0.12, 0.74, -0.1), 0xf0a04b),
    paint(new THREE.ConeGeometry(0.08, 0.16, 4).translate(0.12, 0.74, -0.1), 0xf0a04b),
    sphere(0.07, -0.08, 0.56, -0.3, 0xffffff),
    sphere(0.07, 0.08, 0.56, -0.3, 0xffffff),
    sphere(0.035, -0.08, 0.56, -0.36, 0x1d3b1d),
    sphere(0.035, 0.08, 0.56, -0.36, 0x1d3b1d),
    sphere(0.03, 0, 0.48, -0.33, 0xff8fa3),
    sphere(0.12, 0, 0.2, -0.16, 0xfff1dc, 1, 1, 0.6),
    paint(new THREE.CylinderGeometry(0.04, 0.05, 0.5, 5).rotateX(0.9).translate(0, 0.4, 0.38), 0xf0a04b),
  ])
}

export function makeAnimal(id: AnimalId): THREE.Mesh {
  let g = animalGeo.get(id)
  if (!g) { g = animalGeometry(id); animalGeo.set(id, g) }
  const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true }))
  m.scale.setScalar(1.25)
  m.castShadow = true
  return m
}
