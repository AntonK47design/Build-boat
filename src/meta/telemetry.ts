// Session telemetry on top of the GDD events: timing of the first minutes,
// drop-off ticks, menu/result choices, ad offers, build funnel, perf, errors.
// Everything goes through Bridge analytics (no external analytics, Playgama 1.2.4).
import { platform } from '../platform/bridge'
import type { SaveData } from '../core/save'

type Data = Record<string, string | number | boolean>

class Telemetry {
  readyAt = 0
  session = 0
  firstSession = false
  private save: SaveData | null = null
  private ticks = [15, 30, 60, 120, 180, 300, 600, 900]
  private tickIdx = 0
  private once = new Set<string>()
  /** Where the player is right now (for drop-off ticks). */
  where = 'dock'

  /** Seconds since game_ready. */
  get t() { return this.readyAt ? Math.round((performance.now() - this.readyAt) / 100) / 10 : 0 }

  start(save: SaveData) {
    this.save = save
    save.sessions = (save.sessions ?? 0) + 1
    this.session = save.sessions
    this.firstSession = this.session === 1
    this.readyAt = performance.now()
    platform.commonFields = () => ({ t: this.t, sess: this.session, rides: this.save?.rides ?? 0, new_player: this.firstSession })
    this.send('load_done', { ms: Math.round(this.readyAt), world: save.world })
    for (const [e, d] of this.queue.splice(0)) this.send(e, d)
    setInterval(() => this.tick(), 1000)
    window.addEventListener('error', (e) => this.error(e.message, e.filename))
    window.addEventListener('unhandledrejection', (e) => this.error(String((e.reason as Error)?.message ?? e.reason), 'promise'))
  }

  private queue: [string, Data][] = []

  send(event: string, data: Data = {}) {
    if (!this.readyAt) { this.queue.push([event, data]); return }
    platform.track(event, data)
  }

  /** Send only the first time in this session (e.g. first ride, first block). */
  first(event: string, data: Data = {}) {
    if (this.once.has(event)) return
    this.once.add(event)
    this.send(event, data)
  }

  private tick() {
    while (this.tickIdx < this.ticks.length && this.t >= this.ticks[this.tickIdx]) {
      this.send('session_tick', { at: this.ticks[this.tickIdx], where: this.where })
      this.tickIdx++
    }
  }

  private errors = 0
  error(msg: string, src = '') {
    if (this.errors++ > 5) return
    this.send('js_error', { msg: String(msg).slice(0, 90), src: String(src).split('/').pop()?.slice(0, 40) ?? '' })
  }
}

export const telemetry = new Telemetry()
