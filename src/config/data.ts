// All balancing values from the GDD. Kept in one place so they can later be
// overridden by Remote Config without touching game code.

export type BlockId =
  | 'wood' | 'plank' | 'foam' | 'stone' | 'rubber'
  | 'seat' | 'rudder' | 'motor' | 'rocket' | 'balloon' | 'magnet'
  | 'metal' | 'cannon' | 'ice' | 'gold' | 'shield' | 'obsidian' | 'cage'

export type UnlockReq =
  | { kind: 'start' }
  | { kind: 'section'; world: number; section: number }
  | { kind: 'harbor'; world: number }

export interface BlockDef {
  id: BlockId
  kind: 'material' | 'part'
  hp: number
  weight: number // G
  buoyancy: number // A (max upward force units when fully submerged)
  height: number // 1 = full cell, 0.5 = half
  price: number // per piece
  unlockPrice: number // one-off unlock (parts only, 0 = free)
  maxPerBoat: number // parts only, Infinity for materials
  unlock: UnlockReq
  rotatable: boolean
  color: number // default tint
}

const start: UnlockReq = { kind: 'start' }

export const BLOCKS: Record<BlockId, BlockDef> = {
  wood:   { id: 'wood',   kind: 'material', hp: 30, weight: 4, buoyancy: 10, height: 1,   price: 5,  unlockPrice: 0, maxPerBoat: Infinity, unlock: start, rotatable: false, color: 0xc98a4b },
  plank:  { id: 'plank',  kind: 'material', hp: 15, weight: 2, buoyancy: 5,  height: 0.5, price: 3,  unlockPrice: 0, maxPerBoat: Infinity, unlock: start, rotatable: false, color: 0xe0a86a },
  foam:   { id: 'foam',   kind: 'material', hp: 10, weight: 1, buoyancy: 10, height: 1,   price: 8,  unlockPrice: 0, maxPerBoat: Infinity, unlock: { kind: 'section', world: 1, section: 3 }, rotatable: false, color: 0xf4f1e6 },
  stone:  { id: 'stone',  kind: 'material', hp: 80, weight: 9, buoyancy: 10, height: 1,   price: 10, unlockPrice: 0, maxPerBoat: Infinity, unlock: { kind: 'section', world: 1, section: 5 }, rotatable: false, color: 0x9aa3ad },
  rubber: { id: 'rubber', kind: 'material', hp: 40, weight: 3, buoyancy: 10, height: 1,   price: 20, unlockPrice: 0, maxPerBoat: Infinity, unlock: { kind: 'harbor', world: 1 }, rotatable: false, color: 0x3d4450 },
  // Function parts: the GDD gives no A value, these are balancing assumptions.
  seat:    { id: 'seat',    kind: 'part', hp: 30, weight: 3, buoyancy: 8, height: 1, price: 20, unlockPrice: 0,   maxPerBoat: 8, unlock: start, rotatable: true,  color: 0x2f7fd8 },
  rudder:  { id: 'rudder',  kind: 'part', hp: 30, weight: 2, buoyancy: 6, height: 1, price: 25, unlockPrice: 0,   maxPerBoat: 2, unlock: start, rotatable: true,  color: 0x8a5a2b },
  motor:   { id: 'motor',   kind: 'part', hp: 50, weight: 6, buoyancy: 6, height: 1, price: 40, unlockPrice: 150, maxPerBoat: 4, unlock: { kind: 'section', world: 1, section: 4 }, rotatable: true, color: 0xe5533d },
  rocket:  { id: 'rocket',  kind: 'part', hp: 30, weight: 3, buoyancy: 4, height: 1, price: 35, unlockPrice: 250, maxPerBoat: 4, unlock: { kind: 'section', world: 1, section: 7 }, rotatable: true, color: 0xf2b134 },
  balloon: { id: 'balloon', kind: 'part', hp: 10, weight: 1, buoyancy: 4, height: 1, price: 30, unlockPrice: 300, maxPerBoat: 6, unlock: { kind: 'harbor', world: 1 }, rotatable: false, color: 0xff6fa8 },
  metal:   { id: 'metal',   kind: 'material', hp: 120, weight: 7, buoyancy: 10, height: 1, price: 25, unlockPrice: 0, maxPerBoat: Infinity, unlock: { kind: 'harbor', world: 1 }, rotatable: false, color: 0xa9b4c2 },
  cannon:  { id: 'cannon',  kind: 'part', hp: 60, weight: 8, buoyancy: 6, height: 1, price: 50, unlockPrice: 800, maxPerBoat: 4, unlock: { kind: 'harbor', world: 1 }, rotatable: true, color: 0x3d4450 },
  ice:     { id: 'ice',     kind: 'material', hp: 50, weight: 3, buoyancy: 10, height: 1, price: 15, unlockPrice: 0, maxPerBoat: Infinity, unlock: { kind: 'harbor', world: 2 }, rotatable: false, color: 0xbfeaff },
  gold:    { id: 'gold',    kind: 'material', hp: 60, weight: 10, buoyancy: 10, height: 1, price: 200, unlockPrice: 0, maxPerBoat: Infinity, unlock: { kind: 'harbor', world: 3 }, rotatable: false, color: 0xffc928 },
  obsidian: { id: 'obsidian', kind: 'material', hp: 150, weight: 8, buoyancy: 10, height: 1, price: 40, unlockPrice: 0, maxPerBoat: Infinity, unlock: { kind: 'harbor', world: 3 }, rotatable: false, color: 0x3a2f45 },
  cage:    { id: 'cage',    kind: 'part', hp: 80, weight: 6, buoyancy: 6, height: 1, price: 60, unlockPrice: 2500, maxPerBoat: 2, unlock: { kind: 'harbor', world: 3 }, rotatable: false, color: 0xc0c6cf },
  shield:  { id: 'shield',  kind: 'part', hp: 40, weight: 5, buoyancy: 6, height: 1, price: 60, unlockPrice: 1200, maxPerBoat: 2, unlock: { kind: 'harbor', world: 2 }, rotatable: false, color: 0x47b6e6 },
  magnet:  { id: 'magnet',  kind: 'part', hp: 40, weight: 4, buoyancy: 5, height: 1, price: 60, unlockPrice: 350, maxPerBoat: 2, unlock: { kind: 'section', world: 1, section: 9 }, rotatable: false, color: 0xd23b3b },
}

/** Index order is stored in blueprints: only ever append. */
export const BLOCK_ORDER: BlockId[] = ['wood', 'plank', 'foam', 'stone', 'rubber', 'seat', 'rudder', 'motor', 'rocket', 'balloon', 'magnet', 'metal', 'cannon', 'ice', 'gold', 'shield', 'obsidian', 'cage']
/** Order shown in shop and block bar. */
export const BLOCK_DISPLAY: BlockId[] = ['wood', 'plank', 'foam', 'stone', 'rubber', 'metal', 'ice', 'gold', 'obsidian', 'seat', 'rudder', 'motor', 'rocket', 'balloon', 'magnet', 'cannon', 'shield', 'cage']

/** Extra upward force per balloon (independent of water). */
export const BALLOON_LIFT = 6
/** Rocket charges per rocket part per ride. */
export const ROCKET_CHARGES = 3
export const MOTOR_THRUST = 110 // force units per motor
export const ROCKET_FORCE = 22 // acceleration (m/s²) for the whole boat while boosting
export const ROCKET_DURATION = 1.1
export const CANNON_RANGE = 24
export const CANNON_COOLDOWN = 1.4
/** Extra fixed damage when a crocodile rams a block. */
export const CROC_DAMAGE = 18
export const ICICLE_DAMAGE = 25
/** Damage absorbed per shield in each section. */
export const SHIELD_POOL = 50
/** +1 % gold per gold block, capped. */
export const GOLD_BLOCK_BONUS = 0.01
export const GOLD_BLOCK_MAX = 0.1
/** Volcano: fire & heat */
export const FIREPROOF: BlockId[] = ['obsidian']
export const HEAT_RESISTANT: BlockId[] = ['obsidian', 'metal', 'stone', 'cannon', 'cage']
export const FLAMMABLE: BlockId[] = ['wood', 'plank', 'foam', 'seat', 'rudder', 'balloon', 'rubber']
export const BURN_DPS = 6
export const BURN_TIME = 4
export const GEYSER_DPS = 10
export const FIREBALL_DAMAGE = 30
export const ICE_MELT_DPS = 3
export const CAGE_SLOTS = 3

// 12 free colours; index 0 = "material default"
export const COLORS: number[] = [
  -1, 0xe5533d, 0xf2b134, 0xf7e05e, 0x6cc551, 0x2fa38a,
  0x47b6e6, 0x2f6fd8, 0x8b5cd6, 0xff6fa8, 0xf4f1e6, 0x4a4f5a,
  // special colours (rewards)
  0xffd700,
]
/** Colour ids 12+ must be earned. */
export const FIRST_SPECIAL_COLOR = 12

// ---------------------------------------------------------------- Passengers
export type AnimalId = 'penguin' | 'cat' | 'frog' | 'turtle' | 'chicks' | 'hamster'
export interface AnimalDef {
  id: AnimalId
  arrivalBonus: number
  weight: number
  tiltLimitDeg: number
  unlock: UnlockReq
  color: number
}
export const ANIMALS: Record<AnimalId, AnimalDef> = {
  penguin: { id: 'penguin', arrivalBonus: 15, weight: 2, tiltLimitDeg: 35, unlock: start, color: 0x2b2f3a },
  frog:    { id: 'frog',    arrivalBonus: 20, weight: 2, tiltLimitDeg: 35, unlock: { kind: 'harbor', world: 2 }, color: 0x6cc551 },
  turtle:  { id: 'turtle',  arrivalBonus: 25, weight: 4, tiltLimitDeg: 60, unlock: { kind: 'harbor', world: 3 }, color: 0x4f8a4a },
  hamster: { id: 'hamster', arrivalBonus: 60, weight: 2, tiltLimitDeg: 35, unlock: { kind: 'start' }, color: 0xe8a24a },
  chicks:  { id: 'chicks',  arrivalBonus: 30, weight: 2, tiltLimitDeg: 35, unlock: { kind: 'start' }, color: 0xffd84a },
  cat:     { id: 'cat',     arrivalBonus: 20, weight: 2, tiltLimitDeg: 45, unlock: { kind: 'harbor', world: 1 }, color: 0xf0a04b },
}
export const ANIMAL_ORDER: AnimalId[] = ['penguin', 'cat', 'frog', 'turtle', 'chicks', 'hamster']
export const DECK_BONUS = 1.5
export const MAX_DECK_ANIMALS = 4
export const HARD_HIT_SPEED = 6 // m/s – free-standing animals fall off

// ------------------------------------------------------------------ Economy
export const WORLD_FACTOR = [1, 1.6, 2.5, 4, 6]
/** Reaching this section opens the next world (the harbor still gives the chest). */
export const WORLD_UNLOCK_SECTION = 7
export const sectionGold = (n: number) => 5 + 3 * n
export const GOLD_PER_ANIMAL_CHECKPOINT = 2
export const CHEST_FIRST = 150
export const CHEST_REPEAT = 50
export const CAPTAIN_CRATE_COOLDOWN_MS = 5 * 60 * 1000

export interface UpgradeDef {
  id: 'shipyard' | 'budget' | 'hull' | 'magnetRange' | 'chestLuck'
  levels: number
  cost: (lvl: number) => number // cost to go from lvl -> lvl+1
}
/** The block-budget upgrade was removed (boats are only limited by gold and plate size); kept for refunds. */
export const OLD_BUDGET_COST = (l: number) => Math.round(100 * Math.pow(1.6, l + 1))
export const UPGRADES: UpgradeDef[] = [
  { id: 'shipyard', levels: 4, cost: (l) => [200, 600, 1500, 4000][l] },
  { id: 'hull', levels: 5, cost: (l) => [250, 500, 1000, 2000, 4000][l] },
  { id: 'magnetRange', levels: 3, cost: (l) => [300, 900, 2500][l] },
  { id: 'chestLuck', levels: 3, cost: (l) => [500, 1500, 4000][l] },
]
/** Build plate W x L x H per shipyard level (0..4). */
/** Playtest feedback: bigger plates. Max width 8 still fits every river gap (MIN_GAP). */
export const SHIPYARD_SIZES: [number, number, number][] = [
  [7, 9, 4], [7, 10, 4], [8, 12, 5], [8, 14, 5], [8, 16, 6],
]
/** Plate sizes of save version 2 (used to re-centre boats on the bigger plates). */
export const V2_SHIPYARD_SIZES: [number, number, number][] = [
  [5, 7, 3], [5, 8, 4], [6, 9, 4], [6, 11, 5], [7, 13, 6],
]
/** Sizes before the width cap (used to migrate old saves). */
export const OLD_SHIPYARD_SIZES: [number, number, number][] = [
  [5, 7, 3], [6, 8, 4], [7, 9, 4], [8, 11, 5], [9, 13, 6],
]
/** Every gap in the river is at least this wide (max boat width + margin). */
export const MIN_GAP = 10
/** All river widths in the level specs are scaled by this. */
export const RIVER_WIDEN = 1.3

// ------------------------------------------------- size vs. agility trade-off
const REF_MASS = 95 // starter raft with two penguins
/** Steering: rudders, boat mass (light = nimble) and motors. ~1 for the starter raft. */
export const agility = (mass: number, rudders: number, motors: number) =>
  (0.4 + 0.6 * Math.min(rudders, 2) / 2) / 0.7 * Math.min(1.3, Math.max(0.6, Math.sqrt(REF_MASS / Math.max(mass, 1)))) * (1 + 0.07 * Math.min(motors, 4))
/** How much rapids/whirlpools push the boat around (heavy = steady). */
export const steadiness = (mass: number) => Math.min(1.25, Math.max(0.4, Math.sqrt(REF_MASS / Math.max(mass, 1))))
/** Impact damage multiplier (heavy boats shrug off hits). */
export const sturdiness = (mass: number) => Math.min(1, Math.max(0.65, Math.pow(REF_MASS / Math.max(mass, 1), 0.3)))
export const hullMultiplier = (l: number) => 1 + 0.1 * l
export const magnetRange = (l: number) => [6, 7.5, 9, 10][l]
/** Chance of a rare find (hamster / part unlock) in a repeat chest. */
export const rareChance = (l: number) => 0.06 + 0.06 * l

// --------------------------------------------------------------- Physics
export const DAMAGE_MIN_SPEED = 3.4 // faster current: grazes stay harmless
export const DAMAGE_FACTOR = 8
export const SPLASH_MIN_SPEED = 5
export const SPLASH_FACTOR = 5
export const SINK_TIME = 3
export const STUCK_TIME = 8
export const STUCK_DIST = 1
export const MIN_BLOCKS = 3
// ------------------------------------------------------- first-ride onboarding
/** Impact damage on a new player's very first ride: the starter raft breaks after ~20 s, not ~50 s. */
export const FIRST_RIDE_DAMAGE = 2.5
/** Stone blocks the captain hands out after the first wreck (makes the first upgrade count). */
export const GIFT_STONE = 10
/** Seconds of slow-motion wreck before the result screen. */
export const WRECK_TIME = 1.3
export const MAX_DEBRIS = 30
