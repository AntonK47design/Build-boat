import { BLOCKS, BLOCK_ORDER, MAX_DECK_ANIMALS, type BlockId } from '../config/data'

/** [x, y, z, typeIndex, rotation(0..3), colorId] */
export type BlockEntry = [number, number, number, number, number, number]
export interface Blueprint { v: 1; blocks: BlockEntry[] }

export const typeOf = (e: BlockEntry): BlockId => BLOCK_ORDER[e[3]]
export const typeIndex = (id: BlockId) => BLOCK_ORDER.indexOf(id)
export const key = (x: number, y: number, z: number) => `${x},${y},${z}`

export function emptyBlueprint(): Blueprint {
  return { v: 1, blocks: [] }
}

export function cloneBp(bp: Blueprint): Blueprint {
  return { v: 1, blocks: bp.blocks.map((b) => [...b] as BlockEntry) }
}

export function countByType(bp: Blueprint): Partial<Record<BlockId, number>> {
  const c: Partial<Record<BlockId, number>> = {}
  for (const b of bp.blocks) {
    const t = typeOf(b)
    c[t] = (c[t] ?? 0) + 1
  }
  return c
}

export interface BoatStats {
  blocks: number
  buoyancy: number
  weight: number
  seats: number
  cages: number
  rudders: number
  motors: number
  rockets: number
  balloons: number
  magnets: number
  deckSpots: number
}

export function stats(bp: Blueprint): BoatStats {
  const s: BoatStats = { blocks: 0, buoyancy: 0, weight: 0, seats: 0, cages: 0, rudders: 0, motors: 0, rockets: 0, balloons: 0, magnets: 0, deckSpots: 0 }
  const occ = new Set(bp.blocks.map((b) => key(b[0], b[1], b[2])))
  for (const b of bp.blocks) {
    const d = BLOCKS[typeOf(b)]
    s.blocks++
    s.buoyancy += d.buoyancy
    s.weight += d.weight
    if (d.id === 'seat') s.seats++
    if (d.id === 'cage') s.cages++
    if (d.id === 'rudder') s.rudders++
    if (d.id === 'motor') s.motors++
    if (d.id === 'rocket') s.rockets++
    if (d.id === 'balloon') s.balloons++
    if (d.id === 'magnet') s.magnets++
    if (d.kind === 'material' && !occ.has(key(b[0], b[1] + 1, b[2]))) s.deckSpots++
  }
  s.deckSpots = Math.min(s.deckSpots, MAX_DECK_ANIMALS)
  return s
}

/** Free-standing deck positions: top faces of material blocks, centre first. */
export function deckCells(bp: Blueprint, dims: [number, number, number]): BlockEntry[] {
  const occ = new Set(bp.blocks.map((b) => key(b[0], b[1], b[2])))
  const cx = (dims[0] - 1) / 2, cz = (dims[1] - 1) / 2
  return bp.blocks
    .filter((b) => BLOCKS[typeOf(b)].kind === 'material' && !occ.has(key(b[0], b[1] + 1, b[2])))
    .sort((a, b) => (Math.abs(a[0] - cx) + Math.abs(a[2] - cz)) - (Math.abs(b[0] - cx) + Math.abs(b[2] - cz)))
}

/** Shift all blocks, e.g. when the build plate grows. */
/** Copy of a design moved to the middle of a plate (templates are drawn at x = 0). */
export function centerOn(bp: Blueprint, dims: [number, number, number]): Blueprint {
  const out = cloneBp(bp)
  if (!out.blocks.length) return out
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9
  for (const b of out.blocks) { x0 = Math.min(x0, b[0]); x1 = Math.max(x1, b[0]); z0 = Math.min(z0, b[2]); z1 = Math.max(z1, b[2]) }
  shift(out, Math.floor((dims[0] - (x1 - x0 + 1)) / 2) - x0, Math.floor((dims[1] - (z1 - z0 + 1)) / 2) - z0)
  return out
}

export function shift(bp: Blueprint, dx: number, dz: number) {
  for (const b of bp.blocks) { b[0] += dx; b[2] += dz }
}

const W = typeIndex('wood'), P = typeIndex('plank'), S = typeIndex('seat'), R = typeIndex('rudder'), ST = typeIndex('stone')

function raft(): Blueprint {
  const blocks: BlockEntry[] = []
  for (let x = 0; x < 5; x++) for (let z = 1; z < 5; z++) blocks.push([x, 0, z, W, 0, 0])
  blocks.push([1, 1, 2, S, 0, 0], [3, 1, 2, S, 0, 0], [2, 1, 4, R, 0, 0])
  return { v: 1, blocks }
}

function catamaran(): Blueprint {
  const blocks: BlockEntry[] = []
  for (const x of [0, 4]) for (let z = 0; z < 6; z++) blocks.push([x, 0, z, W, 0, 7])
  for (let x = 1; x < 4; x++) for (let z = 2; z < 5; z++) blocks.push([x, 1, z, P, 0, 0])
  blocks.push([0, 1, 3, S, 0, 0], [4, 1, 3, S, 0, 0], [2, 1, 5, R, 0, 0])
  return { v: 1, blocks }
}

function armored(): Blueprint {
  const blocks: BlockEntry[] = []
  for (let x = 0; x < 5; x++) for (let z = 1; z < 5; z++) blocks.push([x, 0, z, W, 0, 0])
  for (let x = 0; x < 5; x++) blocks.push([x, 0, 0, ST, 0, 0])
  blocks.push([1, 1, 3, S, 0, 0], [3, 1, 3, S, 0, 0], [2, 1, 4, R, 0, 0])
  return { v: 1, blocks }
}

const MO = typeIndex('motor'), ME = typeIndex('metal'), CA = typeIndex('cannon'), OB = typeIndex('obsidian'), SH = typeIndex('shield'), RU = typeIndex('rubber')

function longboat(): Blueprint {
  const blocks: BlockEntry[] = []
  for (let x = 0; x < 5; x++) for (let z = 0; z < 7; z++) blocks.push([x, 0, z, W, 0, x === 0 || x === 4 ? 1 : 0])
  blocks.push([1, 1, 2, S, 0, 0], [3, 1, 2, S, 0, 0], [2, 1, 4, S, 0, 0], [0, 1, 6, R, 0, 0], [4, 1, 6, R, 0, 0])
  return { v: 1, blocks }
}

function motorboat(): Blueprint {
  const blocks: BlockEntry[] = []
  for (let x = 0; x < 5; x++) for (let z = 0; z < 6; z++) blocks.push([x, 0, z, z === 0 ? RU : W, 0, z === 0 ? 0 : 7])
  blocks.push([1, 1, 2, S, 0, 0], [3, 1, 2, S, 0, 0], [2, 1, 4, R, 0, 0], [1, 1, 5, MO, 0, 0], [3, 1, 5, MO, 0, 0])
  return { v: 1, blocks }
}

function ironclad(): Blueprint {
  const blocks: BlockEntry[] = []
  for (let x = 0; x < 5; x++) for (let z = 0; z < 6; z++) blocks.push([x, 0, z, z < 2 ? ME : W, 0, 0])
  blocks.push([2, 1, 0, CA, 0, 0], [1, 1, 3, S, 0, 0], [3, 1, 3, S, 0, 0], [0, 1, 5, R, 0, 0], [4, 1, 5, R, 0, 0])
  return { v: 1, blocks }
}

function fortress(): Blueprint {
  const blocks: BlockEntry[] = []
  for (let x = 0; x < 5; x++) for (let z = 0; z < 6; z++) blocks.push([x, 0, z, W, 0, 11])
  for (let x = 0; x < 5; x++) blocks.push([x, 1, 0, OB, 0, 0])
  blocks.push([1, 1, 3, S, 0, 0], [3, 1, 3, S, 0, 0], [2, 1, 2, SH, 0, 0], [2, 1, 5, R, 0, 0])
  return { v: 1, blocks }
}

export type TemplateId = 'raft' | 'catamaran' | 'armored' | 'longboat' | 'motorboat' | 'ironclad' | 'fortress'
export const TEMPLATES: { id: TemplateId; make: () => Blueprint }[] = [
  { id: 'raft', make: raft },
  { id: 'catamaran', make: catamaran },
  { id: 'armored', make: armored },
  { id: 'longboat', make: longboat },
  { id: 'motorboat', make: motorboat },
  { id: 'ironclad', make: ironclad },
  { id: 'fortress', make: fortress },
]

export function encode(bp: Blueprint) {
  return JSON.stringify(bp)
}

export function decode(s: unknown): Blueprint | null {
  try {
    const o = typeof s === 'string' ? JSON.parse(s) : s
    if (o && o.v === 1 && Array.isArray(o.blocks)) return o as Blueprint
  } catch { /* ignore */ }
  return null
}
