import { MIN_GAP, RIVER_WIDEN } from '../config/data'
// Hand-built world layouts. Identical for every player.
// Each section is assembled from the building blocks of the GDD
// (curve, narrow, waterfall, rapids, obstacle alley).

export type ObstacleSpec =
  | { type: 'rock'; at: number; lat: number; r: number }
  | { type: 'log'; at: number; lat: number; len: number; amp: number; speed: number }
  | { type: 'snag'; at: number; side: -1 | 1; len: number } // log stuck in the bank
  | { type: 'croc'; at: number; lat: number; amp: number; speed: number } // rams the boat
  | { type: 'swing'; at: number; amp: number; speed: number } // log swinging on lianas
  | { type: 'whirl'; at: number; lat: number; r: number } // whirlpool pulls the boat in
  | { type: 'floe'; at: number; lat: number; r: number; amp: number; speed: number } // ice floe, cannon can break it
  | { type: 'icicle'; at: number; lat: number; period: number; offset: number } // falls from an ice arch
  | { type: 'ramp'; at: number; lat: number; width: number } // slippery ice ramp, launches the boat
  | { type: 'geyser'; at: number; lat: number; r: number; period: number; offset: number } // lava spatter, sets wood on fire
  | { type: 'fireball'; at: number; lat: number; period: number; offset: number } // lobbed from the bank, lands on a warning ring

export interface CoinTrail { at: number; len: number; lat0: number; lat1: number; n: number }

export interface SectionSpec {
  length: number
  width: number
  current: number
  curves?: { at: number; len: number; angle: number }[]
  narrows?: { at: number; len: number; width: number }[]
  rapids?: { at: number; len: number }[]
  waterfall?: { at: number; drop: number }
  obstacles: ObstacleSpec[]
  coins: CoinTrail[]
  features?: FeatureSpec[]
  /** World whose look this section uses (mixed endless rivers). */
  theme?: number
}

/** Set pieces that give each section its own character. */
export type FeatureSpec =
  | { type: 'island'; at: number; len: number; width: number } // river splits into two lanes
  | { type: 'slalom'; at: number; n: number; spacing: number; amp: number; gap: number } // buoy gates, bonus gold
  | { type: 'bridge'; at: number }
  | { type: 'canyon'; at: number; len: number } // tall cliff walls
  | { type: 'boost'; at: number; lat: number } // speed pad on the water

const island = (at: number, len = 20, width = 4.5): FeatureSpec => ({ type: 'island', at, len, width })
const slalom = (at: number, n = 4, spacing = 9, amp = 0.4, gap = 6.5): FeatureSpec => ({ type: 'slalom', at, n, spacing, amp, gap })
const bridge = (at: number): FeatureSpec => ({ type: 'bridge', at })
const canyon = (at: number, len: number): FeatureSpec => ({ type: 'canyon', at, len })

/** Per world: features by section index (0-based). */
const FEATURE_PLAN: Record<number, Record<number, FeatureSpec[]>> = {
  1: { 0: [slalom(28, 4)], 1: [island(24, 20)], 2: [bridge(8)], 5: [slalom(32, 3)], 6: [island(44, 18)], 7: [canyon(15, 30)], 8: [bridge(62)], 9: [canyon(8, 22), bridge(40)] },
  2: { 0: [slalom(30, 3)], 1: [bridge(8)], 3: [island(10, 20)], 5: [slalom(34, 3, 8)], 6: [island(26, 18)], 7: [canyon(15, 30)], 9: [canyon(6, 20), bridge(32)] },
  3: { 0: [slalom(26, 4)], 2: [bridge(36)], 3: [island(6, 20)], 5: [slalom(36, 3, 8)], 6: [island(28, 18)], 7: [canyon(15, 30)], 9: [canyon(6, 20)] },
  4: { 0: [slalom(26, 3)], 2: [island(28, 20)], 4: [bridge(22)], 5: [slalom(24, 3, 8)], 7: [canyon(15, 30)], 8: [island(56, 16)], 9: [canyon(6, 20), bridge(48)] },
}

/** Attach features, widen the river around islands and clear their lanes. */
function applyFeatures(spec: WorldSpec) {
  const plan = FEATURE_PLAN[spec.id] ?? {}
  spec.sections.forEach((sec, k) => {
    sec.features = [...(plan[k] ?? [])]
    // two speed pads per section, clear of set pieces and waterfalls
    for (const [fr, lat] of [[0.3, k % 2 ? 0.35 : -0.35], [0.68, k % 2 ? -0.3 : 0.3]] as const) {
      let at = sec.length * fr
      for (let tries = 0; tries < 8; tries++) {
        const busy = sec.features.some((f) => (f.type === 'island' && at > f.at - 6 && at < f.at + f.len + 6) || (f.type === 'slalom' && at > f.at - 4 && at < f.at + f.n * f.spacing + 2))
        const fall = sec.waterfall && Math.abs(sec.waterfall.at - at) < 9
        if (!busy && !fall) break
        at = (at + 7) % (sec.length - 6) + 3
      }
      sec.features.push({ type: 'boost', at, lat })
    }
    for (const f of sec.features) {
      if (f.type === 'slalom') sec.obstacles = sec.obstacles.filter((o) => o.at < f.at - 3 || o.at > f.at + f.n * f.spacing + 1)
      if (f.type !== 'island') continue
      sec.narrows = [...(sec.narrows ?? []), { at: f.at - 8, len: f.len + 16, width: sec.width + f.width + 3 }]
      sec.obstacles = sec.obstacles.filter((o) => o.at < f.at - 3 || o.at > f.at + f.len + 3)
      sec.coins.push({ at: f.at + 2, len: f.len - 4, lat0: -0.62, lat1: -0.62, n: 6 })
    }
  })
}

/** River positions (within a section) where no random filler may go. */
function featureBusy(sec: SectionSpec, at: number) {
  return (sec.features ?? []).some((f) =>
    f.type === 'island' ? at > f.at - 10 && at < f.at + f.len + 10
      : f.type === 'slalom' ? at > f.at - 4 && at < f.at + f.n * f.spacing + 2
        : false)
}

export interface WorldSpec {
  id: number
  palette: { water: number; deep: number; grass: number; sand: number; sky: number; fog: number; tree: number }
  trees?: 'round' | 'jungle' | 'pine' | 'dead'
  /** Rock colour and damage multiplier (obsidian rocks are sharp). */
  rocks?: { color: number; damage: number }
  /** Ice melts, blocks can burn. */
  heat?: boolean
  dockLength: number
  harborLength: number
  /** Endless river: no harbor pier or lighthouse at the far end. */
  noHarbor?: boolean
  sections: SectionSpec[]
}

const rock = (at: number, lat: number, r = 1.4): ObstacleSpec => ({ type: 'rock', at, lat, r })
const log = (at: number, lat: number, amp = 0.35, speed = 0.6, len = 5): ObstacleSpec => ({ type: 'log', at, lat, len, amp, speed })
const snag = (at: number, side: -1 | 1, len = 6): ObstacleSpec => ({ type: 'snag', at, side, len })
const croc = (at: number, lat = 0, amp = 0.6, speed = 0.7): ObstacleSpec => ({ type: 'croc', at, lat, amp, speed })
const swing = (at: number, amp = 0.75, speed = 1.1): ObstacleSpec => ({ type: 'swing', at, amp, speed })
const whirl = (at: number, lat: number, r = 3.6): ObstacleSpec => ({ type: 'whirl', at, lat, r })
const floe = (at: number, lat = 0, r = 1.9, amp = 0.35, speed = 0.4): ObstacleSpec => ({ type: 'floe', at, lat, r, amp, speed })
const icicle = (at: number, lat: number, period = 2.6, offset = 0): ObstacleSpec => ({ type: 'icicle', at, lat, period, offset })
const ramp = (at: number, lat: number, width = 5): ObstacleSpec => ({ type: 'ramp', at, lat, width })
const geyser = (at: number, lat: number, period = 3.2, offset = 0, r = 1.8): ObstacleSpec => ({ type: 'geyser', at, lat, r, period, offset })
const fireball = (at: number, lat: number, period = 3, offset = 0): ObstacleSpec => ({ type: 'fireball', at, lat, period, offset })
const coins = (at: number, len: number, lat0: number, lat1: number, n = 6): CoinTrail => ({ at, len, lat0, lat1, n })

export const WORLD1: WorldSpec = {
  id: 1,
  palette: { water: 0x3fc1d9, deep: 0x1f7fae, grass: 0x7cc95a, sand: 0xf0d79a, sky: 0x9fdcf5, fog: 0xc4ebf7, tree: 0x3f9e4d },
  dockLength: 45,
  harborLength: 60,
  sections: [
    // 1-3: one new hazard each, lots of room
    {
      length: 60, width: 18, current: 4.5,
      curves: [{ at: 25, len: 25, angle: 18 }],
      obstacles: [rock(20, -0.4), rock(38, 0.45, 1.6), rock(52, -0.1, 1.2)],
      coins: [coins(10, 14, 0, 0, 5), coins(42, 12, 0.7, 0.7, 4)],
    },
    {
      length: 65, width: 18, current: 4.8,
      curves: [{ at: 10, len: 30, angle: -26 }],
      obstacles: [log(18, 0, 0.5, 0.5), rock(34, 0.5), log(48, 0.1, 0.45, 0.7), rock(58, -0.55)],
      coins: [coins(24, 10, -0.6, -0.6, 4), coins(50, 12, 0.6, -0.2, 5)],
    },
    {
      length: 65, width: 16, current: 5.1,
      rapids: [{ at: 15, len: 25 }],
      obstacles: [rock(22, 0.35, 1.2), rock(30, -0.4, 1.2), rock(52, 0.1, 1.5), snag(60, 1)],
      coins: [coins(15, 22, 0, 0, 7), coins(54, 8, -0.6, -0.6, 3)],
    },
    // 4-7: combined hazards, current increases
    {
      length: 70, width: 16, current: 5.4,
      curves: [{ at: 5, len: 20, angle: 22 }],
      waterfall: { at: 48, drop: 2 },
      obstacles: [rock(18, -0.45), log(32, 0, 0.5, 0.8), rock(42, 0.5, 1.2), rock(62, -0.3)],
      coins: [coins(36, 10, 0.2, 0.2, 4), coins(50, 10, -0.5, 0.3, 4)],
    },
    {
      length: 70, width: 15, current: 5.7,
      curves: [{ at: 15, len: 30, angle: 30 }],
      obstacles: [rock(12, 0.2), log(22, -0.2, 0.4, 0.9), rock(30, -0.55), rock(36, 0.5), snag(46, -1, 7), log(58, 0.1, 0.5, 0.8), rock(66, 0.45)],
      coins: [coins(28, 12, 0, 0, 5), coins(60, 8, 0.75, 0.75, 3)],
    },
    {
      length: 70, width: 14, current: 6.0,
      rapids: [{ at: 5, len: 22 }],
      waterfall: { at: 52, drop: 2.5 },
      obstacles: [rock(10, -0.3, 1.1), rock(18, 0.35, 1.1), log(34, 0, 0.5, 1.0), rock(44, -0.4), rock(62, 0.4)],
      coins: [coins(6, 20, -0.2, 0.3, 7), coins(54, 10, 0, 0, 4)],
    },
    {
      length: 75, width: 14, current: 6.3,
      curves: [{ at: 20, len: 35, angle: -36 }],
      obstacles: [rock(10, -0.5, 1.1), rock(10, 0.5, 1.1), rock(24, 0, 1.3), rock(36, -0.45), rock(36, 0.45), log(50, 0, 0.5, 1.0), rock(62, 0.2), snag(70, 1)],
      coins: [coins(8, 6, 0, 0, 3), coins(30, 14, -0.7, 0.7, 6), coins(60, 10, -0.5, -0.5, 4)],
    },
    // 8-10: narrow passages, hazards back to back, big waterfall before the harbor
    {
      length: 75, width: 13, current: 6.7,
      narrows: [{ at: 15, len: 30, width: 9 }],
      obstacles: [rock(8, 0.4), log(22, 0, 0.3, 1.1, 4), rock(34, -0.4, 1.0), log(44, 0, 0.3, 1.2, 4), rock(56, 0.45), rock(64, -0.35), snag(72, -1)],
      coins: [coins(15, 30, 0, 0, 9), coins(58, 10, 0.1, -0.6, 4)],
    },
    {
      length: 75, width: 13, current: 7.0,
      rapids: [{ at: 8, len: 25 }],
      waterfall: { at: 45, drop: 3 },
      curves: [{ at: 50, len: 20, angle: 25 }],
      obstacles: [rock(12, 0.3, 1.1), rock(20, -0.4, 1.1), rock(28, 0.15, 1.2), log(38, 0, 0.45, 1.2), rock(58, -0.45), rock(64, 0.4), log(70, 0, 0.5, 1.3)],
      coins: [coins(8, 24, 0.6, -0.6, 8), coins(48, 8, 0, 0, 3)],
    },
    {
      length: 80, width: 12, current: 7.4,
      narrows: [{ at: 8, len: 22, width: 9 }],
      waterfall: { at: 66, drop: 5 },
      obstacles: [rock(10, -0.35, 1.0), log(20, 0, 0.3, 1.3, 4), rock(32, 0.4), rock(40, -0.45), log(48, 0, 0.5, 1.3), rock(56, 0.3, 1.1), rock(60, -0.4, 1.1)],
      coins: [coins(8, 22, 0, 0, 8), coins(52, 12, -0.3, 0.3, 5), coins(68, 10, 0, 0, 4)],
    },
  ],
}

export const WORLD2: WorldSpec = {
  id: 2,
  palette: { water: 0x45c2a6, deep: 0x22806c, grass: 0x4c9e3a, sand: 0xc9a66b, sky: 0xb7e3c6, fog: 0xc9e8cf, tree: 0x2e7d32 },
  trees: 'jungle',
  dockLength: 45,
  harborLength: 60,
  sections: [
    {
      length: 65, width: 18, current: 4.8,
      curves: [{ at: 20, len: 25, angle: -20 }],
      obstacles: [croc(22, 0, 0.6, 0.6), rock(40, 0.5), croc(52, -0.2, 0.5, 0.8)],
      coins: [coins(8, 12, 0, 0, 5), coins(42, 10, -0.6, -0.6, 4)],
    },
    {
      length: 65, width: 17, current: 5.0,
      obstacles: [swing(18, 0.7, 1.0), rock(30, -0.5), swing(44, 0.8, 1.2), croc(58, 0.2)],
      coins: [coins(12, 14, 0.6, -0.6, 6), coins(48, 8, 0, 0, 3)],
    },
    {
      length: 70, width: 18, current: 5.2,
      curves: [{ at: 35, len: 25, angle: 25 }],
      obstacles: [whirl(22, -0.45), rock(30, 0.4), whirl(48, 0.45), croc(60, -0.3)],
      coins: [coins(16, 12, 0.55, 0.55, 5), coins(44, 10, -0.55, -0.55, 4)],
    },
    {
      length: 70, width: 16, current: 5.4,
      waterfall: { at: 44, drop: 4 },
      obstacles: [croc(14, 0), swing(28, 0.8, 1.2), rock(36, -0.5), croc(58, 0.3, 0.5, 0.9)],
      coins: [coins(30, 10, 0, 0, 4), coins(46, 8, 0, 0, 3)],
    },
    {
      length: 70, width: 16, current: 5.6,
      curves: [{ at: 10, len: 30, angle: -30 }],
      obstacles: [whirl(14, 0.4), croc(26, -0.2), swing(38, 0.8, 1.3), rock(48, 0.45), whirl(58, -0.45), croc(66, 0.2)],
      coins: [coins(20, 14, -0.5, 0.5, 6), coins(60, 6, 0.6, 0.6, 3)],
    },
    {
      length: 75, width: 15, current: 5.8,
      rapids: [{ at: 6, len: 24 }],
      waterfall: { at: 50, drop: 3.5 },
      obstacles: [croc(12, 0.3, 0.4, 1.0), rock(20, -0.4, 1.1), croc(30, -0.2, 0.5, 1.0), swing(42, 0.8, 1.3), rock(62, 0.4), whirl(68, -0.4)],
      coins: [coins(8, 20, 0, 0, 7), coins(52, 10, 0, 0, 4)],
    },
    {
      length: 75, width: 15, current: 6.0,
      curves: [{ at: 15, len: 40, angle: 40 }],
      obstacles: [swing(12, 0.8, 1.3), whirl(24, 0.45), croc(34, -0.3), swing(46, 0.85, 1.4), rock(56, 0.3), croc(66, 0, 0.6, 1.1)],
      coins: [coins(18, 14, -0.6, 0.2, 6), coins(58, 10, -0.6, -0.6, 4)],
    },
    {
      length: 75, width: 13, current: 6.3,
      narrows: [{ at: 15, len: 30, width: 10 }],
      obstacles: [croc(8, 0.2), swing(20, 0.6, 1.4), swing(36, 0.6, 1.5), croc(52, -0.2, 0.5, 1.1), whirl(62, 0.35, 3.2), rock(70, -0.4)],
      coins: [coins(15, 30, 0, 0, 9), coins(60, 8, -0.5, -0.5, 3)],
    },
    {
      length: 80, width: 14, current: 6.6,
      rapids: [{ at: 8, len: 24 }],
      waterfall: { at: 46, drop: 4 },
      obstacles: [croc(12, -0.3, 0.5, 1.2), rock(20, 0.4, 1.1), croc(30, 0.2, 0.5, 1.2), swing(38, 0.85, 1.5), whirl(58, -0.4, 3.2), croc(68, 0.3), swing(74, 0.8, 1.5)],
      coins: [coins(8, 22, 0.6, -0.6, 8), coins(50, 8, 0, 0, 3)],
    },
    {
      length: 80, width: 13, current: 7.0,
      narrows: [{ at: 6, len: 20, width: 10 }],
      waterfall: { at: 70, drop: 6 },
      obstacles: [swing(10, 0.6, 1.5), croc(22, 0, 0.5, 1.3), whirl(34, 0.4, 3.2), croc(44, -0.2, 0.6, 1.3), swing(54, 0.85, 1.6), rock(62, 0.4, 1.1), croc(66, -0.3)],
      coins: [coins(8, 18, 0, 0, 7), coins(40, 12, -0.4, 0.4, 5), coins(72, 8, 0, 0, 3)],
    },
  ],
}

export const WORLD3: WorldSpec = {
  id: 3,
  palette: { water: 0x7fd3ee, deep: 0x2f8fc4, grass: 0xeef5fa, sand: 0xc4dcea, sky: 0xd4ecfa, fog: 0xe4f3fb, tree: 0x2f6b4f },
  trees: 'pine',
  dockLength: 45,
  harborLength: 60,
  sections: [
    {
      length: 65, width: 18, current: 5.0,
      obstacles: [floe(20, -0.3), floe(36, 0.4, 2.2), rock(50, -0.4), floe(58, 0.1, 1.7, 0.5, 0.5)],
      coins: [coins(10, 12, 0, 0, 5), coins(40, 10, -0.6, -0.6, 4)],
    },
    {
      length: 65, width: 17, current: 5.2,
      curves: [{ at: 15, len: 30, angle: 24 }],
      obstacles: [icicle(18, -0.3, 2.4, 0), icicle(18, 0.3, 2.4, 1.2), floe(32, 0), icicle(48, 0, 2.2, 0.5), icicle(48, -0.55, 2.2, 1.6), icicle(48, 0.55, 2.2, 1.6)],
      coins: [coins(20, 10, 0.6, 0.6, 4), coins(52, 10, 0, 0, 4)],
    },
    {
      length: 70, width: 18, current: 5.4,
      obstacles: [ramp(22, -0.45), floe(30, 0.4), ramp(46, 0.45), floe(56, -0.3, 2), rock(64, 0.2)],
      coins: [coins(20, 6, -0.45, -0.45, 3), coins(44, 6, 0.45, 0.45, 3)],
    },
    {
      length: 70, width: 16, current: 5.6,
      waterfall: { at: 46, drop: 3.5 },
      obstacles: [floe(14, 0.2, 2), icicle(26, -0.4, 2.2, 0.3), icicle(26, 0.2, 2.2, 1.4), floe(36, -0.3), rock(58, 0.4), floe(64, -0.2, 1.7)],
      coins: [coins(28, 10, 0, 0, 4), coins(48, 8, 0, 0, 3)],
    },
    {
      length: 70, width: 16, current: 5.8,
      curves: [{ at: 10, len: 30, angle: -32 }],
      obstacles: [ramp(14, 0), floe(26, -0.4, 2), floe(26, 0.45, 1.6), icicle(40, -0.3, 2, 0), icicle(40, 0.3, 2, 1), ramp(54, -0.4), floe(64, 0.3, 2.1)],
      coins: [coins(12, 6, 0, 0, 3), coins(52, 6, -0.4, -0.4, 3)],
    },
    {
      length: 75, width: 15, current: 6.0,
      rapids: [{ at: 6, len: 24 }],
      waterfall: { at: 52, drop: 4 },
      obstacles: [floe(10, 0.3, 1.8, 0.4, 0.6), floe(20, -0.3, 1.8, 0.4, 0.6), icicle(34, 0, 1.9, 0), icicle(34, -0.5, 1.9, 0.9), icicle(34, 0.5, 1.9, 0.9), floe(62, 0.2, 2), rock(68, -0.4)],
      coins: [coins(8, 20, 0, 0, 7), coins(54, 10, 0, 0, 4)],
    },
    {
      length: 75, width: 15, current: 6.2,
      curves: [{ at: 20, len: 35, angle: 38 }],
      obstacles: [ramp(12, 0.35), icicle(24, -0.35, 1.8, 0.4), floe(34, 0.3, 2.1), ramp(44, -0.35), icicle(56, 0.3, 1.8, 0), icicle(56, -0.3, 1.8, 0.9), floe(68, 0, 2)],
      coins: [coins(10, 6, 0.35, 0.35, 3), coins(42, 6, -0.35, -0.35, 3), coins(60, 10, 0, 0, 4)],
    },
    {
      length: 75, width: 13, current: 6.5,
      narrows: [{ at: 15, len: 30, width: 10 }],
      obstacles: [floe(8, 0.3), icicle(20, 0, 1.7, 0), icicle(28, -0.4, 1.7, 0.8), icicle(36, 0.4, 1.7, 0.4), floe(52, -0.2, 1.8, 0.5, 0.7), ramp(62, 0.3, 4.5), rock(70, -0.4)],
      coins: [coins(15, 30, 0, 0, 9), coins(60, 6, 0.3, 0.3, 3)],
    },
    {
      length: 80, width: 14, current: 6.8,
      rapids: [{ at: 8, len: 24 }],
      waterfall: { at: 46, drop: 4.5 },
      obstacles: [floe(12, -0.3, 1.8, 0.5, 0.7), floe(22, 0.3, 1.8, 0.5, 0.7), icicle(34, 0, 1.6, 0), icicle(34, 0.55, 1.6, 0.8), ramp(58, -0.35, 4.5), floe(66, 0.35, 2), icicle(74, -0.2, 1.6, 0.5)],
      coins: [coins(8, 22, 0.5, -0.5, 8), coins(56, 6, -0.35, -0.35, 3)],
    },
    {
      length: 80, width: 13, current: 7.2,
      narrows: [{ at: 6, len: 20, width: 10 }],
      waterfall: { at: 70, drop: 6 },
      obstacles: [icicle(10, -0.3, 1.5, 0), icicle(10, 0.3, 1.5, 0.75), floe(22, 0, 1.8, 0.5, 0.8), ramp(34, 0.35, 4.5), floe(44, -0.3, 2), icicle(54, 0, 1.5, 0.3), floe(62, 0.3, 1.8)],
      coins: [coins(8, 16, 0, 0, 6), coins(32, 6, 0.35, 0.35, 3), coins(72, 8, 0, 0, 3)],
    },
  ],
}

export const WORLD4: WorldSpec = {
  id: 4,
  palette: { water: 0x6fa0aa, deep: 0x2e5260, grass: 0x4a3d3a, sand: 0x6e5a50, sky: 0xe9a47c, fog: 0xd8957a, tree: 0x2a2224 },
  trees: 'dead',
  rocks: { color: 0x2b2233, damage: 1.5 },
  heat: true,
  dockLength: 45,
  harborLength: 60,
  sections: [
    {
      length: 65, width: 18, current: 5.0,
      obstacles: [geyser(20, -0.3, 3.4, 0), rock(32, 0.45), geyser(44, 0.35, 3.4, 1.7), rock(56, -0.4)],
      coins: [coins(10, 10, 0, 0, 4), coins(46, 10, -0.5, -0.5, 4)],
    },
    {
      length: 65, width: 17, current: 5.2,
      curves: [{ at: 15, len: 30, angle: -24 }],
      obstacles: [fireball(18, 0, 3, 0), fireball(30, -0.4, 3, 1), rock(40, 0.4), fireball(48, 0.35, 3, 2), geyser(58, 0, 3.2, 0.6)],
      coins: [coins(14, 10, 0.5, 0.5, 4), coins(50, 8, -0.5, -0.5, 3)],
    },
    {
      length: 70, width: 18, current: 5.4,
      obstacles: [rock(14, -0.3, 1.5), rock(14, 0.45, 1.3), geyser(26, 0, 3, 0), rock(36, -0.45), fireball(46, 0.3, 2.8, 0.5), geyser(56, -0.35, 3, 1.5), rock(64, 0.4)],
      coins: [coins(22, 8, 0.6, 0.6, 3), coins(48, 12, -0.3, 0.3, 5)],
    },
    {
      length: 70, width: 16, current: 5.6,
      waterfall: { at: 46, drop: 3.5 },
      obstacles: [geyser(12, 0.3, 3, 0), geyser(12, -0.35, 3, 1.5), fireball(26, 0, 2.6, 0.3), rock(36, 0.4), fireball(56, -0.3, 2.6, 1.1), geyser(64, 0.2, 2.8, 0)],
      coins: [coins(28, 10, 0, 0, 4), coins(48, 8, 0, 0, 3)],
    },
    {
      length: 70, width: 16, current: 5.8,
      curves: [{ at: 10, len: 30, angle: 30 }],
      obstacles: [fireball(12, -0.3, 2.5, 0), fireball(12, 0.3, 2.5, 1.25), geyser(26, 0, 2.8, 0.4), rock(34, -0.45), rock(34, 0.45), fireball(46, 0, 2.5, 0.6), geyser(58, -0.3, 2.8, 1.4), rock(66, 0.3)],
      coins: [coins(18, 6, 0, 0, 3), coins(50, 12, 0.5, -0.5, 5)],
    },
    {
      length: 75, width: 15, current: 6.0,
      rapids: [{ at: 6, len: 24 }],
      waterfall: { at: 52, drop: 4 },
      obstacles: [geyser(10, 0.35, 2.6, 0), geyser(18, -0.35, 2.6, 1.3), rock(26, 0.1, 1.2), fireball(36, -0.3, 2.4, 0.5), fireball(44, 0.3, 2.4, 1.7), geyser(64, 0, 2.6, 0.7)],
      coins: [coins(6, 20, 0, 0, 7), coins(54, 10, 0, 0, 4)],
    },
    {
      length: 75, width: 15, current: 6.2,
      curves: [{ at: 20, len: 35, angle: -36 }],
      obstacles: [rock(10, -0.4), rock(10, 0.4), fireball(20, 0, 2.3, 0), geyser(30, 0.35, 2.5, 0.5), geyser(30, -0.35, 2.5, 1.75), fireball(44, 0.3, 2.3, 1), rock(54, -0.3, 1.2), fireball(64, -0.2, 2.3, 0.4), geyser(70, 0.3, 2.5, 0)],
      coins: [coins(14, 10, 0, 0, 4), coins(46, 14, -0.5, 0.5, 6)],
    },
    {
      length: 75, width: 13, current: 6.5,
      narrows: [{ at: 15, len: 30, width: 10 }],
      obstacles: [geyser(10, 0, 2.4, 0), fireball(20, 0.3, 2.2, 0.4), fireball(30, -0.3, 2.2, 1.5), fireball(40, 0.2, 2.2, 0.9), geyser(54, -0.35, 2.4, 1), rock(62, 0.4), geyser(70, 0.1, 2.4, 0.2)],
      coins: [coins(15, 30, 0, 0, 9), coins(56, 8, 0.5, 0.5, 3)],
    },
    {
      length: 80, width: 14, current: 6.8,
      rapids: [{ at: 8, len: 24 }],
      waterfall: { at: 46, drop: 4.5 },
      obstacles: [fireball(10, -0.3, 2.1, 0), fireball(16, 0.3, 2.1, 1), geyser(26, 0, 2.3, 0.2), rock(34, -0.4, 1.2), geyser(58, 0.35, 2.3, 0.4), geyser(58, -0.35, 2.3, 1.5), fireball(70, 0, 2.1, 0.6)],
      coins: [coins(8, 20, 0.5, -0.5, 7), coins(50, 8, 0, 0, 3)],
    },
    {
      length: 80, width: 13, current: 7.2,
      narrows: [{ at: 6, len: 20, width: 10 }],
      waterfall: { at: 70, drop: 6 },
      obstacles: [geyser(8, 0.3, 2.2, 0), geyser(16, -0.3, 2.2, 1.1), fireball(26, 0, 2, 0.5), rock(34, 0.4, 1.2), fireball(42, -0.3, 2, 1.4), geyser(52, 0.2, 2.2, 0.3), fireball(60, 0.35, 2, 0.9), rock(64, -0.35)],
      coins: [coins(8, 16, 0, 0, 6), coins(40, 12, -0.4, 0.4, 5), coins(72, 8, 0, 0, 3)],
    },
  ],
}

export const WORLDS: WorldSpec[] = [WORLD1, WORLD2, WORLD3, WORLD4]

/**
 * Adds a fixed, seeded set of extra rocks and logs so every section is busy.
 * Deterministic: identical for every player (leaderboards stay fair).
 * Difficulty grows with the section index; a passable gap is always left.
 */
/** Is there a gap of at least 6.5 m around river position `at`? (logs ignored: they move) */
function passable(obs: ObstacleSpec[], at: number, w: number) {
  const blocks: [number, number][] = []
  for (const o of obs) {
    if (Math.abs(o.at - at) > 5) continue
    if (o.type === 'rock') { const lat = o.lat * (w / 2 - 1); blocks.push([lat - o.r, lat + o.r]) }
    else if (o.type === 'whirl') { const lat = o.lat * (w / 2 - 1); blocks.push([lat - o.r * 1.3, lat + o.r * 1.3]) }
    else if (o.type === 'croc' || o.type === 'swing' || o.type === 'floe' || o.type === 'icicle' || o.type === 'ramp' || o.type === 'geyser' || o.type === 'fireball') return false
  }
  blocks.sort((a, b) => a[0] - b[0])
  let edge = -w / 2, best = 0
  for (const [a, b] of blocks) { best = Math.max(best, a - edge); edge = Math.max(edge, b) }
  best = Math.max(best, w / 2 - edge)
  return best >= MIN_GAP + 0.3
}

/** Conservative river width at a local position (narrows/islands, smoothed by ±7 m). */
function widthAt(sec: SectionSpec, at: number) {
  let w = sec.width
  for (const n of sec.narrows ?? []) if (at > n.at - 7 && at < n.at + n.len + 7) w = Math.min(w, n.width)
  return w
}

/** Remove static obstacles until a boat of 5 blocks always finds a 6.2 m gap. */
function ensurePassable(sec: SectionSpec) {
  const need = MIN_GAP
  for (let guard = 0; guard < 40; guard++) {
    let fixed = true
    for (let at = 0; at < sec.length && fixed; at += 0.5) {
      const w = widthAt(sec, at)
      const items: { o: ObstacleSpec; a: number; b: number }[] = []
      for (const o of sec.obstacles) {
        if (o.type === 'rock' || o.type === 'whirl') {
          const r = o.type === 'whirl' ? o.r * 1.2 : o.r
          if (Math.abs(o.at - at) > r) continue
          const lat = o.lat * (w / 2 - 1)
          items.push({ o, a: lat - r, b: lat + r })
        } else if (o.type === 'snag' && Math.abs(o.at - at) < 0.8) {
          const lat = o.side * (w / 2 - o.len / 2 + 0.5)
          items.push({ o, a: lat - o.len / 2 - 0.5, b: lat + o.len / 2 + 0.5 })
        }
      }
      for (const f of sec.features ?? []) if (f.type === 'island' && at > f.at && at < f.at + f.len) items.push({ o: null as unknown as ObstacleSpec, a: -f.width / 2, b: f.width / 2 })
      if (!items.length) continue
      items.sort((x, y) => x.a - y.a)
      let edge = -w / 2, best = 0
      for (const it of items) { best = Math.max(best, it.a - edge); edge = Math.max(edge, it.b) }
      best = Math.max(best, w / 2 - edge)
      if (best >= need) continue
      // drop the removable obstacle closest to the middle
      const removable = items.filter((it) => it.o).sort((x, y) => Math.abs((x.a + x.b) / 2) - Math.abs((y.a + y.b) / 2))
      if (!removable.length) continue
      sec.obstacles = sec.obstacles.filter((o) => o !== removable[0].o)
      fixed = false
    }
    if (fixed) return
  }
}

const MOVERS = new Set<ObstacleSpec['type']>(['log', 'croc', 'swing', 'floe'])
const BLOCKERS = new Set<ObstacleSpec['type']>(['rock', 'whirl', 'snag', 'ramp'])

/**
 * One problem at a time: moving obstacles keep 12 m from each other and
 * 6 m from static ones; extra ones (later in the list) are dropped.
 */
/**
 * Moving obstacles must leave a full gap next to them as well: in narrow
 * stretches logs get shorter (or go), crocodiles and floes go if too big.
 */
function fitMovers(sec: SectionSpec) {
  sec.obstacles = sec.obstacles.filter((o) => {
    const w = widthAt(sec, o.at)
    // movers swing bank to bank, so at the ends of the swing one side is fully open
    const sweep = (half: number) => Math.min(0.95, Math.max(0, (w / 2 - half - 0.4) / (w / 2 - 1)))
    if (o.type === 'log') {
      const maxLen = w - MIN_GAP - 1.8
      if (maxLen < 2) return false
      o.len = Math.min(o.len, maxLen)
      o.lat = 0
      o.amp = Math.max(o.amp, sweep(o.len / 2 + 0.5))
      return true
    }
    if (o.type === 'croc') {
      if (w - 4.6 < MIN_GAP) return false
      o.lat = 0
      o.amp = Math.max(o.amp, Math.min(0.95, (w / 2 - 2.5) / (w / 2 - 1.5)))
      return true
    }
    if (o.type === 'floe') {
      const maxR = (w - MIN_GAP) / 2 - 0.2
      if (maxR < 1) return false
      o.r = Math.min(o.r, maxR)
      o.lat = 0
      o.amp = Math.max(o.amp, Math.min(0.95, (w / 2 - o.r - 0.4) / (w / 2 - 1.5)))
      return true
    }
    return true
  })
}

function spaceMovers(sec: SectionSpec) {
  const keep: ObstacleSpec[] = []
  for (const o of sec.obstacles) {
    if (MOVERS.has(o.type)) {
      const clash = keep.some((k) => (MOVERS.has(k.type) && Math.abs(k.at - o.at) < 12) || (BLOCKERS.has(k.type) && Math.abs(k.at - o.at) < 6))
      if (clash) continue
    } else if (BLOCKERS.has(o.type)) {
      if (keep.some((k) => MOVERS.has(k.type) && Math.abs(k.at - o.at) < 6)) continue
    }
    keep.push(o)
  }
  sec.obstacles = keep
}

export function densify(spec: WorldSpec) {
  if ((spec as { _dense?: boolean })._dense) return
  ;(spec as { _dense?: boolean })._dense = true
  // playtest feedback: the river felt cramped, widen every section and narrow
  for (const sec of spec.sections) {
    sec.width = Math.round(sec.width * RIVER_WIDEN * 10) / 10
    for (const n of sec.narrows ?? []) n.width = Math.round(n.width * RIVER_WIDEN * 10) / 10
  }
  applyFeatures(spec)
  let seed = 1234 + spec.id * 97
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296 }
  spec.sections.forEach((sec, k) => {
    const step = Math.max(6, 11 - k * 0.5) + (spec.id >= 2 ? 4 : 0) // denser further down
    const taken = sec.obstacles.map((o) => o.at)
    const fall = sec.waterfall?.at
    for (let at = 7; at < sec.length - 4; at += step * (0.8 + rnd() * 0.4)) {
      if (taken.some((t) => Math.abs(t - at) < 4.5)) continue
      if (featureBusy(sec, at)) continue
      if (fall !== undefined && Math.abs(fall - at) < 7) continue
      const w = (sec.narrows ?? []).find((n) => at >= n.at - 6 && at < n.at + n.len + 6)?.width ?? sec.width
      const r = rnd()
      const cand: ObstacleSpec[] = []
      if (r < 0.22 + k * 0.03) {
        cand.push(log(at, (rnd() - 0.5) * 0.4, 0.35 + rnd() * 0.2, 0.8 + k * 0.1 + rnd() * 0.4, 4))
      } else if (r < 0.55 && k >= 2 && w >= 15) {
        // rock pair with a gap
        const gap = (rnd() - 0.5) * 0.8
        cand.push(rock(at, Math.max(-0.85, gap - 0.55), 1 + rnd() * 0.4), rock(at, Math.min(0.85, gap + 0.55), 1 + rnd() * 0.4))
      } else {
        cand.push(rock(at, (rnd() - 0.5) * 1.6, 1 + rnd() * 0.5))
      }
      if (!passable(sec.obstacles.concat(cand), at, w)) continue
      sec.obstacles.push(...cand)
      taken.push(at)
    }
    for (const o of sec.obstacles) if (o.type === 'log') o.speed *= 1.5
    ensurePassable(sec)
    spaceMovers(sec)
    fitMovers(sec)
  })
}
