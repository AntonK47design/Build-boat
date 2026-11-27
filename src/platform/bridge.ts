// Single platform layer: every Playgama Bridge call goes through here.
/* eslint-disable @typescript-eslint/no-explicit-any */

type Listener<T> = (v: T) => void

const B = (): any => (window as any).bridge

class Platform {
  ready = false
  language = 'en'
  id = 'mock'
  audioEnabled = true
  paused = false
  rewardedSupported = false
  private pauseL: Listener<boolean>[] = []
  private audioL: Listener<boolean>[] = []
  private mockAds = new URLSearchParams(location.search).has('mockads')

  async init() {
    const b = B()
    if (!b) return
    try {
      await b.initialize()
      this.ready = true
      this.language = String(b.platform.language || 'en').slice(0, 2).toLowerCase()
      this.id = b.platform.id
      this.audioEnabled = b.platform.isAudioEnabled !== false
      this.rewardedSupported = !!b.advertisement.isRewardedSupported
      b.platform.on(b.EVENT_NAME.PAUSE_STATE_CHANGED, (p: boolean) => { this.paused = p; this.pauseL.forEach((f) => f(p)) })
      b.platform.on(b.EVENT_NAME.AUDIO_STATE_CHANGED, (a: boolean) => { this.audioEnabled = a; this.audioL.forEach((f) => f(a)) })
    } catch (e) {
      console.warn('Bridge init failed', e)
    }
    if (this.mockAds) this.rewardedSupported = true
  }

  get isYouTube() { return this.id === 'youtube' }

  onPause(f: Listener<boolean>) { this.pauseL.push(f) }
  onAudio(f: Listener<boolean>) { this.audioL.push(f) }

  async load(keys: string[]): Promise<Record<string, unknown>> {
    const out: Record<string, unknown> = {}
    const b = B()
    if (!this.ready) return out
    try {
      const vals = await b.storage.get(keys)
      const arr = Array.isArray(vals) ? vals : [vals]
      keys.forEach((k, i) => { out[k] = arr[i] ?? null })
    } catch (e) {
      console.warn('storage.get failed', e)
    }
    return out
  }

  async save(data: Record<string, unknown>) {
    if (!this.ready) return
    const keys = Object.keys(data)
    try {
      await B().storage.set(keys, keys.map((k) => typeof data[k] === 'string' ? data[k] : JSON.stringify(data[k])))
    } catch (e) {
      console.warn('storage.set failed', e)
    }
  }

  gameReady() {
    if (this.ready) B().platform.sendMessage('game_ready')
  }

  message(m: 'level_started' | 'level_completed' | 'level_failed' | 'level_paused' | 'level_resumed', world: number, level?: number) {
    if (!this.ready) return
    try { B().platform.sendMessage(m, { world: String(world), level: String(level ?? '') }) } catch { /* not supported */ }
  }

  interstitial(placement: string) {
    if (!this.ready) return
    try { B().advertisement.showInterstitial(placement) } catch { /* ignore */ }
  }

  /** Resolves true only if the rewarded state reached `rewarded`. */
  rewarded(placement: string): Promise<boolean> {
    if (this.mockAds && (!this.ready || !B().advertisement.isRewardedSupported)) {
      return new Promise((res) => setTimeout(() => res(true), 600))
    }
    if (!this.ready || !this.rewardedSupported) return Promise.resolve(false)
    const b = B()
    return new Promise((resolve) => {
      let granted = false
      const h = (state: string) => {
        if (state === 'rewarded') granted = true
        if (state === 'closed' || state === 'failed') {
          b.advertisement.off(b.EVENT_NAME.REWARDED_STATE_CHANGED, h)
          resolve(granted)
        }
      }
      b.advertisement.on(b.EVENT_NAME.REWARDED_STATE_CHANGED, h)
      try { b.advertisement.showRewarded(placement) } catch { b.advertisement.off(b.EVENT_NAME.REWARDED_STATE_CHANGED, h); resolve(false) }
    })
  }

  track(event: string, data?: Record<string, string | number | boolean>) {
    if (!this.ready) return
    try { B().analytics.send(event, data) } catch { /* analytics optional */ }
  }
}

export const platform = new Platform()
