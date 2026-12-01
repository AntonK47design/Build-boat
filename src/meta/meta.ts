// Retention modules from the GDD: daily rewards, tasks and achievements,
// all through Bridge. A module that fails on a platform is hidden.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { platform } from '../platform/bridge'
import { persist, type SaveData } from '../core/save'
import type { BlockId } from '../config/data'

const B = (): any => (window as any).bridge

export interface DailyState { rewards: string[]; day: number; claimable: string | null }
export interface TaskInfo { id: string; type: string; progress: number; amount: number; completed: boolean; claimed: boolean; gold: number }
export interface AchInfo { id: string; unlocked: boolean }

export const ACHIEVEMENTS = ['first_ride', 'harbor_1', 'harbor_2', 'harbor_3', 'harbor_4', 'rescued_100', 'rescued_1000', 'rescued_10000', 'boat_100', 'harbor_no_block_loss', 'harbor_8_animals']

/** What a daily reward id grants. */
export function dailyReward(id: string): { gold?: number; blocks?: Partial<Record<BlockId, number>>; animal?: 'chicks'; color?: number } {
  switch (id) {
    case 'd1_gold50': return { gold: 50 }
    case 'd2_wood10': return { blocks: { wood: 10 } }
    case 'd3_gold100': return { gold: 100 }
    case 'd4_foam5_rocket1': return { blocks: { foam: 5, rocket: 1 } }
    case 'd5_chicks': return { animal: 'chicks' }
    case 'd6_gold200': return { gold: 200 }
    case 'd7_color_gold300': return { gold: 300, color: 12 }
  }
  return {}
}

class Meta {
  dailyOk = false
  tasksOk = false
  achOk = false
  daily: DailyState = { rewards: [], day: 0, claimable: null }
  tasks: TaskInfo[] = []
  unlocked = new Set<string>()

  async init(save: SaveData) {
    for (const a of save.achievements) this.unlocked.add(a)
    if (!platform.ready) return
    const b = B()
    try {
      await this.refreshDaily()
      this.dailyOk = this.daily.rewards.length > 0
    } catch (e) { console.warn('daily rewards unavailable', e) }
    try {
      await this.refreshTasks()
      this.tasksOk = this.tasks.length > 0
    } catch (e) { console.warn('tasks unavailable', e) }
    try {
      const list = await b.achievements.getAchievements()
      for (const a of list ?? []) if (a.unlocked) this.unlocked.add(a.id)
      this.achOk = true
    } catch (e) { console.warn('achievements unavailable', e) }
  }

  async refreshDaily() {
    const d = B().dailyRewards
    this.daily = { rewards: await d.getRewards(), day: await d.getCurrentDay(), claimable: await d.getCurrentReward() }
  }

  async refreshTasks() {
    const list = await B().tasks.getTasks()
    this.tasks = (list ?? []).map((t: any) => ({
      id: t.id, type: t.type,
      progress: t.targets?.[0]?.progress ?? 0, amount: t.targets?.[0]?.amount ?? 1,
      completed: !!t.completed, claimed: !!t.claimed,
      gold: (t.rewards ?? []).filter((r: any) => r.id === 'gold').reduce((s: number, r: any) => s + r.amount, 0),
    }))
  }

  get hasClaimable() {
    return (this.dailyOk && !!this.daily.claimable) || this.tasks.some((t) => t.completed && !t.claimed)
  }

  async claimDaily(save: SaveData): Promise<string | null> {
    if (!this.dailyOk || !this.daily.claimable) return null
    const id = this.daily.claimable
    const ok = await B().dailyRewards.claimCurrentReward().catch(() => false)
    if (!ok) return null
    const r = dailyReward(id)
    if (r.gold) save.gold += r.gold
    for (const [k, n] of Object.entries(r.blocks ?? {})) {
      const bid = k as BlockId
      save.inventory[bid] = (save.inventory[bid] ?? 0) + (n ?? 0)
      if (bid === 'rocket' && !save.unlockedParts.includes('rocket')) save.unlockedParts.push('rocket')
    }
    if (r.animal && !save.animals.includes(r.animal)) save.animals.push(r.animal)
    if (r.color !== undefined && !save.specialColors.includes(r.color)) save.specialColors.push(r.color)
    persist(save)
    await this.refreshDaily().catch(() => {})
    this.onChange()
    return id
  }

  async claimTask(save: SaveData, id: string) {
    const t = this.tasks.find((x) => x.id === id)
    if (!t || !t.completed || t.claimed) return false
    const ok = await B().tasks.claimReward(id).catch(() => false)
    if (!ok) return false
    save.gold += t.gold
    persist(save)
    await this.refreshTasks().catch(() => {})
    this.onChange()
    return true
  }

  /** Called with the ids of tasks that just became complete. */
  onTasksDone: (ids: string[]) => void = () => {}
  /** Called whenever task/daily state changed (refresh badges). */
  onChange: () => void = () => {}
  private queue: Promise<void> = Promise.resolve()

  progress(metric: string, amount = 1) {
    if (!this.tasksOk || amount <= 0) return
    this.queue = this.queue.then(async () => {
      const before = new Set(this.tasks.filter((t) => t.completed).map((t) => t.id))
      await B().tasks.addProgress(metric, amount)
      await this.refreshTasks()
      const done = this.tasks.filter((t) => t.completed && !t.claimed && !before.has(t.id)).map((t) => t.id)
      if (done.length) this.onTasksDone(done)
      this.onChange()
    }).catch(() => {})
  }

  get claimableTasks() { return this.tasks.filter((t) => t.completed && !t.claimed).length }

  /** Unlock once; returns true if it is new. */
  unlock(save: SaveData, id: string) {
    if (this.unlocked.has(id)) return false
    this.unlocked.add(id)
    if (!save.achievements.includes(id)) save.achievements.push(id)
    if (this.achOk) B().achievements.unlock(id).catch(() => {})
    try { B()?.platform?.sendMessage('player_got_achievement') } catch { /* optional */ }
    return true
  }
}

export const meta = new Meta()
