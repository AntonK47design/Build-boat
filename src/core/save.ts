import { BLOCKS, BLOCK_ORDER, OLD_SHIPYARD_SIZES, SHIPYARD_SIZES, V2_SHIPYARD_SIZES, OLD_BUDGET_COST, type AnimalId, type BlockId, type UnlockReq } from '../config/data'
import { TEMPLATES, decode, encode, shift, centerOn, type Blueprint } from '../build/blueprint'
import { platform } from '../platform/bridge'

export interface Settings {
  music: boolean
  sfx: boolean
  vibration: boolean
  language: string | null // null = from platform
  graphics: 'low' | 'medium' | 'high' | 'auto'
}

export interface SaveData {
  v: 1
  gold: number
  inventory: Partial<Record<BlockId, number>>
  unlockedParts: BlockId[]
  animals: AnimalId[]
  upgrades: { shipyard: number; budget: number; hull: number; magnetRange: number; chestLuck: number }
  boat: Blueprint
  slots: (Blueprint | null)[]
  bestSection: Record<number, number> // world -> best section reached
  harborReached: number[]
  world: number
  achievements: string[]
  endlessBest: Record<number, number>
  dimsV2?: boolean
  dimsV3?: boolean
  specialColors: number[]
  chestsOpened: Record<number, number>
  rides: number
  sessions?: number
  worldHintSeen?: number
  tutorial: number // 0..4 (4 = done)
  /** Captain's stone gift after the first wreck was handed out (stone usable from then on). */
  giftStone?: boolean
  /** Auto-switched into this world after its predecessor's harbor: dock points at the world changer. */
  worldSwitchHint?: number
  /** The stranded penguin at the start of world 1 has been rescued once: it does not come back. */
  penguinRescued?: boolean
  rescued: number
  bestTime: Record<number, number>
  crateReadyAt: number
  lastPassengers: Partial<Record<AnimalId, number>>
  settings: Settings
}

export function defaultSave(): SaveData {
  return {
    v: 1,
    gold: 0,
    inventory: { wood: 22, plank: 10, seat: 2, rudder: 1 },
    unlockedParts: ['seat', 'rudder'],
    animals: ['penguin'],
    upgrades: { shipyard: 0, budget: 0, hull: 0, magnetRange: 0, chestLuck: 0 },
    boat: centerOn(TEMPLATES[0].make(), SHIPYARD_SIZES[0]),
    slots: [null, null, null],
    bestSection: {},
    harborReached: [],
    world: 1,
    achievements: [],
    endlessBest: {},
    dimsV2: true,
    dimsV3: true,
    specialColors: [],
    chestsOpened: {},
    rides: 0,
    tutorial: 0,
    rescued: 0,
    bestTime: {},
    crateReadyAt: 0,
    lastPassengers: { penguin: 2 },
    settings: { music: true, sfx: true, vibration: true, language: null, graphics: 'auto' },
  }
}

const KEY = 'raft_rescue_save'

export async function loadSave(): Promise<SaveData> {
  const d = defaultSave()
  // test link: ?newplayer starts as a brand-new player and overwrites the stored save
  if (new URLSearchParams(location.search).has('newplayer')) { persist(d); return d }
  const raw = (await platform.load([KEY]))[KEY]
  if (!raw) return d
  try {
    const o = typeof raw === 'string' ? JSON.parse(raw) : raw
    if (!o || o.v !== 1) return d
    const merged: SaveData = { ...d, ...o, upgrades: { ...d.upgrades, ...o.upgrades }, settings: { ...d.settings, ...o.settings } }
    merged.boat = decode(o.boat) ?? d.boat
    merged.slots = (o.slots ?? [null, null, null]).map((s: unknown) => (s ? decode(s) : null))
    merged.dimsV2 = !!o.dimsV2
    merged.dimsV3 = !!o.dimsV3
    // the block budget is gone: refund what was spent on it
    for (let l = 0; l < (merged.upgrades.budget ?? 0); l++) merged.gold += OLD_BUDGET_COST(l)
    merged.upgrades.budget = 0
    return merged
  } catch {
    return d
  }
}

let pending: Promise<void> | null = null
export function persist(s: SaveData) {
  const data = { ...s, boat: JSON.parse(encode(s.boat)) }
  pending = (pending ?? Promise.resolve()).then(() => platform.save({ [KEY]: JSON.stringify(data) }))
}

export const plateDims = (s: SaveData) => SHIPYARD_SIZES[s.upgrades.shipyard]
/** No block budget any more: the build plate and gold are the only limits. */
export const blockBudget = (_s: SaveData) => Infinity

export function isUnlockMet(s: SaveData, u: UnlockReq) {
  if (u.kind === 'start') return true
  if (u.kind === 'harbor') return s.harborReached.includes(u.world)
  return (s.bestSection[u.world] ?? 0) >= u.section
}

/** Material is buyable / part can be unlocked. */
export function isAvailable(s: SaveData, id: BlockId) {
  if (id === 'stone' && s.giftStone) return true
  return isUnlockMet(s, BLOCKS[id].unlock)
}

export function canUse(s: SaveData, id: BlockId) {
  const d = BLOCKS[id]
  if (!isAvailable(s, id)) return false
  return d.kind === 'material' || s.unlockedParts.includes(id)
}

export const owned = (s: SaveData, id: BlockId) => s.inventory[id] ?? 0

/** Old saves had wider build plates: re-centre boats and drop blocks outside. */
export function migrateDims(s: SaveData) {
  migrateV2(s)
  if (s.dimsV3) return
  s.dimsV3 = true
  // v3: bigger plates, centre the boats on them
  const lvl = s.upgrades.shipyard
  const [ow, ol] = V2_SHIPYARD_SIZES[lvl]
  const [nw, nl] = SHIPYARD_SIZES[lvl]
  shift(s.boat, Math.floor((nw - ow) / 2), Math.floor((nl - ol) / 2))
  for (const sl of s.slots) if (sl) shift(sl, Math.floor((nw - ow) / 2), Math.floor((nl - ol) / 2))
}

function migrateV2(s: SaveData) {
  if (s.dimsV2) return
  s.dimsV2 = true
  const lvl = s.upgrades.shipyard
  const [ow, ol] = OLD_SHIPYARD_SIZES[lvl]
  const [nw, nl, nh] = V2_SHIPYARD_SIZES[lvl]
  const fix = (bp: Blueprint) => {
    shift(bp, -Math.floor((ow - nw) / 2), -Math.floor((ol - nl) / 2))
    bp.blocks = bp.blocks.filter((b) => b[0] >= 0 && b[0] < nw && b[2] >= 0 && b[2] < nl && b[1] < nh)
  }
  fix(s.boat)
  for (const sl of s.slots) if (sl) fix(sl)
}

export function ensureInventoryCovers(s: SaveData) {
  // never let the saved boat exceed inventory (e.g. after data edits)
  const counts: Partial<Record<BlockId, number>> = {}
  s.boat.blocks = s.boat.blocks.filter((b) => {
    const id = BLOCK_ORDER[b[3]]
    if (!id) return false
    counts[id] = (counts[id] ?? 0) + 1
    return counts[id]! <= owned(s, id)
  })
}
