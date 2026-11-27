import { BLOCKS, BLOCK_ORDER, CHEST_FIRST, CHEST_REPEAT, SHIPYARD_SIZES, UPGRADES, WORLD_FACTOR, rareChance, type AnimalId, type BlockId, type UpgradeDef } from '../config/data'
import { shift } from '../build/blueprint'
import { isAvailable, type SaveData } from '../core/save'
import { platform } from '../platform/bridge'

export function buyBlock(s: SaveData, id: BlockId, n = 1): boolean {
  const d = BLOCKS[id]
  const price = d.price * n
  if (s.gold < price || !isAvailable(s, id)) return false
  if (d.kind === 'part' && !s.unlockedParts.includes(id)) return false
  s.gold -= price
  s.inventory[id] = (s.inventory[id] ?? 0) + n
  platform.track('item_bought', { type: d.kind, id, price })
  return true
}

export function unlockPart(s: SaveData, id: BlockId): boolean {
  const d = BLOCKS[id]
  if (d.kind !== 'part' || s.unlockedParts.includes(id) || !isAvailable(s, id) || s.gold < d.unlockPrice) return false
  s.gold -= d.unlockPrice
  s.unlockedParts.push(id)
  s.inventory[id] = (s.inventory[id] ?? 0) + 1 // first piece comes with the unlock
  platform.track('item_bought', { type: 'unlock', id, price: d.unlockPrice })
  return true
}

export function upgradeCost(s: SaveData, u: UpgradeDef) {
  const lvl = s.upgrades[u.id]
  return lvl >= u.levels ? null : u.cost(lvl)
}

export function buyUpgrade(s: SaveData, id: UpgradeDef['id']): boolean {
  const u = UPGRADES.find((x) => x.id === id)!
  const cost = upgradeCost(s, u)
  if (cost === null || s.gold < cost) return false
  s.gold -= cost
  const before = s.upgrades[id]
  s.upgrades[id]++
  if (id === 'shipyard') {
    // keep the boat centred on the larger plate
    const [w0, l0] = SHIPYARD_SIZES[before]
    const [w1, l1] = SHIPYARD_SIZES[before + 1]
    shift(s.boat, Math.floor((w1 - w0) / 2), Math.floor((l1 - l0) / 2))
    for (const slot of s.slots) if (slot) shift(slot, Math.floor((w1 - w0) / 2), Math.floor((l1 - l0) / 2))
  }
  platform.track('item_bought', { type: 'upgrade', id, price: cost })
  return true
}

export interface Find { gold: number; blocks: Partial<Record<BlockId, number>>; animal?: AnimalId; parts: BlockId[] }

/** Random pack of available materials. */
export function blockPack(s: SaveData, n: number): Partial<Record<BlockId, number>> {
  const mats = BLOCK_ORDER.filter((id) => BLOCKS[id].kind === 'material' && isAvailable(s, id))
  const out: Partial<Record<BlockId, number>> = {}
  for (let i = 0; i < n; i++) {
    const id = mats[Math.floor(Math.random() * mats.length)]
    out[id] = (out[id] ?? 0) + 1
  }
  return out
}

export function applyFind(s: SaveData, f: Find) {
  s.gold += f.gold
  for (const [id, n] of Object.entries(f.blocks)) s.inventory[id as BlockId] = (s.inventory[id as BlockId] ?? 0) + (n ?? 0)
  if (f.animal && !s.animals.includes(f.animal)) s.animals.push(f.animal)
  for (const p of f.parts) if (!s.unlockedParts.includes(p)) { s.unlockedParts.push(p); s.inventory[p] = (s.inventory[p] ?? 0) + 1 }
}

/** Harbor chest: first opening gives the cat, later ones a block pack. */
export function harborChest(s: SaveData, world: number): Find {
  const opened = s.chestsOpened[world] ?? 0
  s.chestsOpened[world] = opened + 1
  const wf = WORLD_FACTOR[world - 1] ?? 1
  if (opened === 0) {
    if (world === 1) return { gold: CHEST_FIRST, blocks: { rubber: 3 }, animal: 'cat', parts: [] }
    if (world === 2) return { gold: Math.round(CHEST_FIRST * wf), blocks: { metal: 4 }, animal: 'frog', parts: [] }
    if (world === 3) return { gold: Math.round(CHEST_FIRST * wf), blocks: { ice: 6 }, animal: 'turtle', parts: [] }
    if (world === 4) return { gold: Math.round(CHEST_FIRST * wf), blocks: { obsidian: 6 }, parts: [] }
    return { gold: Math.round(CHEST_FIRST * wf), blocks: blockPack(s, 10), parts: [] }
  }
  if (Math.random() < rareChance(s.upgrades.chestLuck)) {
    if (!s.animals.includes('hamster')) return { gold: Math.round(CHEST_REPEAT * wf), blocks: {}, animal: 'hamster', parts: [] }
  }
  const r = Math.random()
  if (r < 0.2) {
    const lockedParts = BLOCK_ORDER.filter((id) => BLOCKS[id].kind === 'part' && isAvailable(s, id) && !s.unlockedParts.includes(id))
    if (lockedParts.length) return { gold: Math.round(CHEST_REPEAT * wf), blocks: {}, parts: [lockedParts[0]] }
  }
  return { gold: Math.round(CHEST_REPEAT * wf), blocks: blockPack(s, 8), parts: [] }
}
