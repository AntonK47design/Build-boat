import * as THREE from 'three'
import { BLOCKS, type BlockId } from '../config/data'
import { BoatVisual, blockGeo, cellToLocal } from '../render/models'
import { cloneBp, countByType, key, typeIndex, typeOf, type Blueprint, type BlockEntry } from './blueprint'

export type Tool = 'place' | 'erase' | 'paint'
export type PlaceError = 'budget_full' | 'none_left' | 'part_limit' | 'blocked' | null

export interface EditorRules {
  dims: [number, number, number]
  budget: number
  owned: (id: BlockId) => number
  usable: (id: BlockId) => boolean
  /** Can n more pieces be bought right now? */
  canBuy?: (id: BlockId, n: number) => boolean
  /** Buy n pieces (spends gold, adds to inventory). */
  buy?: (id: BlockId, n: number) => boolean
}

/** Grid editor: blocks snap onto faces of existing blocks or the plate. */
export class Editor {
  group = new THREE.Group()
  bp: Blueprint
  tool: Tool = 'place'
  selected: BlockId = 'wood'
  rotation = 0
  color = 0
  mirror = false
  undoStack: Blueprint[] = []
  visual: BoatVisual | null = null
  onChange: (err?: PlaceError) => void = () => {}
  onPlaced: () => void = () => {}
  private pick: THREE.InstancedMesh | null = null
  private plate: THREE.Mesh
  private plateGroup = new THREE.Group()
  private ghost: THREE.Mesh
  private ray = new THREE.Raycaster()
  private time = 0

  constructor(bp: Blueprint, public rules: EditorRules) {
    this.bp = cloneBp(bp)
    this.plate = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ visible: false }))
    this.plate.rotation.x = -Math.PI / 2
    this.ghost = new THREE.Mesh(blockGeo('wood'), new THREE.MeshBasicMaterial({ color: 0x7ff0ff, transparent: true, opacity: 0.45, depthWrite: false }))
    this.ghost.visible = false
    this.group.add(this.plateGroup, this.ghost)
    this.buildPlate()
    this.refresh()
  }

  setRules(r: EditorRules) {
    this.rules = r
    this.buildPlate()
    this.refresh()
  }

  private buildPlate() {
    this.plateGroup.clear()
    const [W, L, H] = this.rules.dims
    const base = new THREE.Mesh(new THREE.BoxGeometry(W + 0.6, 0.3, L + 0.6), new THREE.MeshLambertMaterial({ color: 0x9c6b3a }))
    base.position.y = -0.16
    base.receiveShadow = true
    const pts: number[] = []
    for (let x = 0; x <= W; x++) pts.push(x - W / 2, 0.01, -L / 2, x - W / 2, 0.01, L / 2)
    for (let z = 0; z <= L; z++) pts.push(-W / 2, 0.01, z - L / 2, W / 2, 0.01, z - L / 2)
    const lg = new THREE.BufferGeometry()
    lg.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3))
    const lines = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55 }))
    // height frame
    const frame = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(W, H, L)),
      new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.18 }),
    )
    frame.position.y = H / 2
    // front arrow
    const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.4, 0.8, 3), new THREE.MeshBasicMaterial({ color: 0xffd34d }))
    arrow.rotation.x = -Math.PI / 2
    arrow.position.set(0, 0.05, -L / 2 - 0.9)
    this.plate.scale.set(W, L, 1)
    this.plateGroup.add(base, lines, frame, arrow, this.plate)
  }

  refresh(err?: PlaceError) {
    if (this.visual) { this.group.remove(this.visual.group); this.visual.dispose() }
    this.visual = new BoatVisual(this.bp, this.rules.dims, { glowSeats: true })
    this.group.add(this.visual.group)
    if (this.pick) { this.group.remove(this.pick); this.pick.dispose() }
    const n = Math.max(1, this.bp.blocks.length)
    this.pick = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ visible: false }), n)
    this.pick.count = this.bp.blocks.length
    const m = new THREE.Matrix4(), p = new THREE.Vector3()
    this.bp.blocks.forEach((b, i) => {
      cellToLocal(b, this.rules.dims, p)
      this.pick!.setMatrixAt(i, m.makeTranslation(p.x, p.y, p.z))
    })
    this.pick.instanceMatrix.needsUpdate = true
    this.pick.computeBoundingSphere()
    this.group.add(this.pick)
    this.onChange(err)
  }

  update(dt: number) {
    this.time += dt
    this.visual?.pulse(this.time)
  }

  // --------------------------------------------------------------- queries
  private occupied() {
    return new Map(this.bp.blocks.map((b, i) => [key(b[0], b[1], b[2]), i]))
  }

  canPlace(id: BlockId, extra = 1): PlaceError {
    if (this.bp.blocks.length + extra > this.rules.budget) return 'budget_full'
    const used = countByType(this.bp)[id] ?? 0
    const missing = used + extra - this.rules.owned(id)
    if (missing > 0 && !(this.rules.canBuy?.(id, missing) ?? false)) return 'none_left'
    const d = BLOCKS[id]
    if (d.kind === 'part' && used + extra > d.maxPerBoat) return 'part_limit'
    return null
  }

  private inBounds(x: number, y: number, z: number) {
    const [W, L, H] = this.rules.dims
    return x >= 0 && x < W && z >= 0 && z < L && y >= 0 && y < H
  }

  /** Which cell a screen ray targets. */
  target(ndc: THREE.Vector2, camera: THREE.Camera): { place?: [number, number, number]; block?: number } | null {
    this.ray.setFromCamera(ndc, camera)
    const hits = this.ray.intersectObjects([this.pick!, this.plate], false)
    for (const h of hits) {
      if (h.object === this.pick && h.instanceId !== undefined && h.instanceId < this.bp.blocks.length) {
        const b = this.bp.blocks[h.instanceId]
        const n = h.face!.normal
        const place: [number, number, number] = [b[0] + Math.round(n.x), b[1] + Math.round(n.y), b[2] + Math.round(n.z)]
        return { block: h.instanceId, place: this.inBounds(...place) ? place : undefined }
      }
      if (h.object === this.plate) {
        const lp = this.group.worldToLocal(h.point.clone())
        const [W, L] = this.rules.dims
        const x = Math.floor(lp.x + W / 2), z = Math.floor(lp.z + L / 2)
        if (this.inBounds(x, 0, z) && !this.occupied().has(key(x, 0, z))) return { place: [x, 0, z] }
      }
    }
    return null
  }

  hover(ndc: THREE.Vector2 | null, camera: THREE.Camera) {
    this.ghost.visible = false
    if (!ndc) return
    const t = this.target(ndc, camera)
    if (!t) return
    const mat = this.ghost.material as THREE.MeshBasicMaterial
    if (this.tool === 'place' && t.place && !this.occupied().has(key(...t.place))) {
      this.ghost.geometry = blockGeo(this.selected)
      cellToLocal(t.place, this.rules.dims, this.ghost.position)
      this.ghost.rotation.set(0, -this.rotation * Math.PI / 2, 0)
      mat.color.set(this.canPlace(this.selected) ? 0xff5a5a : 0x7ff0ff)
      this.ghost.visible = true
    } else if ((this.tool === 'erase' || this.tool === 'paint') && t.block !== undefined) {
      const b = this.bp.blocks[t.block]
      this.ghost.geometry = blockGeo(typeOf(b))
      cellToLocal(b, this.rules.dims, this.ghost.position)
      this.ghost.rotation.set(0, -b[4] * Math.PI / 2, 0)
      this.ghost.scale.setScalar(1.06)
      mat.color.set(this.tool === 'erase' ? 0xff5a5a : 0xffd34d)
      this.ghost.visible = true
      return
    }
    this.ghost.scale.setScalar(1)
  }

  // --------------------------------------------------------------- actions
  private snapshot() {
    this.undoStack.push(cloneBp(this.bp))
    if (this.undoStack.length > 60) this.undoStack.shift()
  }

  private mirrorCell(c: [number, number, number]): [number, number, number] {
    return [this.rules.dims[0] - 1 - c[0], c[1], c[2]]
  }

  private mirrorRot(r: number) {
    return r === 1 ? 3 : r === 3 ? 1 : r
  }

  tap(ndc: THREE.Vector2, camera: THREE.Camera, button: number) {
    const t = this.target(ndc, camera)
    if (!t) return
    if (button === 1 && t.block !== undefined) return this.rotateBlock(t.block)
    const tool: Tool = button === 2 ? 'erase' : this.tool
    if (tool === 'place' && t.place) this.place(t.place)
    else if (tool === 'erase' && t.block !== undefined) this.remove(t.block)
    else if (tool === 'paint' && t.block !== undefined) this.paint(t.block)
  }

  place(c: [number, number, number]) {
    const occ = this.occupied()
    if (occ.has(key(...c))) return
    const cells: [number, number, number, number][] = [[...c, this.rotation]]
    if (this.mirror) {
      const m = this.mirrorCell(c)
      if (key(...m) !== key(...c) && !occ.has(key(...m))) cells.push([...m, this.mirrorRot(this.rotation)])
    }
    const err = this.canPlace(this.selected, cells.length)
    if (err) {
      // try to place at least the primary block
      if (cells.length > 1 && !this.canPlace(this.selected, 1)) cells.length = 1
      else return this.onChange(err)
    }
    // placing more than you own buys the missing pieces
    const missing = (countByType(this.bp)[this.selected] ?? 0) + cells.length - this.rules.owned(this.selected)
    if (missing > 0 && !this.rules.buy?.(this.selected, missing)) return this.onChange('none_left')
    this.snapshot()
    const ti = typeIndex(this.selected)
    const rot = BLOCKS[this.selected].rotatable ? 1 : 0
    for (const cc of cells) this.bp.blocks.push([cc[0], cc[1], cc[2], ti, rot ? cc[3] : 0, this.color] as BlockEntry)
    this.refresh()
    this.onPlaced()
  }

  remove(i: number) {
    this.snapshot()
    const b = this.bp.blocks[i]
    const toRemove = new Set([i])
    if (this.mirror) {
      const m = this.mirrorCell([b[0], b[1], b[2]])
      const j = this.occupied().get(key(...m))
      if (j !== undefined && typeOf(this.bp.blocks[j]) === typeOf(b)) toRemove.add(j)
    }
    this.bp.blocks = this.bp.blocks.filter((_, k) => !toRemove.has(k))
    this.refresh()
  }

  paint(i: number) {
    this.snapshot()
    this.bp.blocks[i][5] = this.color
    if (this.mirror) {
      const b = this.bp.blocks[i]
      const j = this.occupied().get(key(...this.mirrorCell([b[0], b[1], b[2]])))
      if (j !== undefined) this.bp.blocks[j][5] = this.color
    }
    this.refresh()
  }

  rotateBlock(i: number) {
    const b = this.bp.blocks[i]
    if (!BLOCKS[typeOf(b)].rotatable) return
    this.snapshot()
    b[4] = (b[4] + 1) % 4
    this.refresh()
  }

  undo() {
    const prev = this.undoStack.pop()
    if (!prev) return
    this.bp = prev
    this.refresh()
  }

  load(bp: Blueprint) {
    this.snapshot()
    this.bp = cloneBp(bp)
    this.refresh()
  }

  clear() {
    this.snapshot()
    this.bp = { v: 1, blocks: [] }
    this.refresh()
  }

  /** Blueprint can be built with the current inventory & limits. */
  static fits(bp: Blueprint, rules: EditorRules): boolean {
    if (bp.blocks.length > rules.budget) return false
    const [W, L, H] = rules.dims
    for (const b of bp.blocks) if (b[0] < 0 || b[0] >= W || b[2] < 0 || b[2] >= L || b[1] < 0 || b[1] >= H) return false
    const c = countByType(bp)
    for (const id in c) {
      const bid = id as BlockId
      if (!rules.usable(bid) || c[bid]! > rules.owned(bid) || c[bid]! > BLOCKS[bid].maxPerBoat) return false
    }
    return true
  }
}
