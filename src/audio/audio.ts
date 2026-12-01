// Plays recorded CC0 audio files listed in public/assets/audio/manifest.json
// (sources in CREDITS.md). No code-generated sound, per the GDD.

export type Sfx =
  | 'place' | 'remove' | 'hit_wood' | 'hit_stone' | 'hit_metal' | 'splash' | 'waterfall' | 'coin'
  | 'checkpoint' | 'animal_fall' | 'rocket' | 'chest' | 'click' | 'break'
export type Music = 'menu' | 'ride_1' | 'ride_2' | 'ride_3' | 'ride_4' | 'victory'

/** name -> list of file base names (variants); extension picked per browser. */
type Manifest = Partial<Record<Sfx | Music, string[]>>

class GameAudio {
  private ctx: AudioContext | null = null
  private buffers = new Map<string, AudioBuffer>()
  private manifest: Manifest = {}
  private master: GainNode | null = null
  private musicGain: GainNode | null = null
  private musicSrc: AudioBufferSourceNode | null = null
  private currentMusic: Music | null = null
  musicOn = true
  sfxOn = true
  private platformAllowed = true
  /** Reasons the sound is off right now (platform pause, in-game pause, hidden tab). */
  private pauses = new Set<string>()
  private lastPlay = new Map<string, number>()

  async init() {
    try {
      const r = await fetch('./assets/audio/manifest.json')
      this.manifest = await r.json()
    } catch { this.manifest = {} }
    const unlock = () => {
      this.ensureCtx()
      window.removeEventListener('pointerdown', unlock)
      window.removeEventListener('keydown', unlock)
    }
    window.addEventListener('pointerdown', unlock)
    window.addEventListener('keydown', unlock)
    // never play in the background, even if the platform sends no pause event
    const vis = () => this.setPaused(document.hidden, 'hidden')
    document.addEventListener('visibilitychange', vis)
    window.addEventListener('pagehide', () => this.setPaused(true, 'hidden'))
    window.addEventListener('pageshow', vis)
  }

  private ensureCtx() {
    if (this.ctx || !Object.keys(this.manifest).length) return
    this.ctx = new AudioContext()
    this.master = this.ctx.createGain()
    this.master.connect(this.ctx.destination)
    this.musicGain = this.ctx.createGain()
    this.musicGain.gain.value = 0.35
    this.musicGain.connect(this.master)
    this.applyMute()
    const ext = new Audio().canPlayType('audio/ogg; codecs="vorbis"') ? 'ogg' : 'mp3'
    // effects first, music afterwards (bigger files)
    const entries = Object.entries(this.manifest).sort((a, b) => Number(isMusic(a[0])) - Number(isMusic(b[0])))
    for (const [k, files] of entries) {
      for (const [i, file] of (files ?? []).entries()) {
        fetch(`./assets/audio/${file}.${ext}`).then((r) => r.arrayBuffer()).then((b) => this.ctx!.decodeAudioData(b)).then((buf) => {
          this.buffers.set(`${k}#${i}`, buf)
          if (k === this.currentMusic && i === 0) this.music(this.currentMusic, true)
        }).catch(() => { /* missing file */ })
      }
    }
  }

  get loaded() { return this.buffers.size }
  get state() { return this.ctx?.state ?? 'none' }

  setPlatformAudio(enabled: boolean) { this.platformAllowed = enabled; this.applyMute() }
  setPaused(p: boolean, reason = 'platform') { if (p) this.pauses.add(reason); else this.pauses.delete(reason); this.applyMute() }

  applyMute() {
    if (!this.ctx || !this.master) return
    const on = this.platformAllowed && this.pauses.size === 0
    this.master.gain.value = on ? 1 : 0
    if (this.musicGain) this.musicGain.gain.value = this.musicOn ? 0.35 : 0
    if (on && this.ctx.state === 'suspended') this.ctx.resume()
    if (!on && this.ctx.state === 'running') this.ctx.suspend()
  }

  play(name: Sfx, volume = 1) {
    if (!this.sfxOn || !this.ctx || !this.master) return
    const n = this.manifest[name]?.length ?? 0
    const buf = this.buffers.get(`${name}#${Math.floor(Math.random() * n)}`) ?? this.buffers.get(`${name}#0`)
    if (!buf) return
    // throttle very frequent sounds
    const now = this.ctx.currentTime
    if ((this.lastPlay.get(name) ?? -1) > now - 0.05) return
    this.lastPlay.set(name, now)
    const src = this.ctx.createBufferSource()
    src.buffer = buf
    src.playbackRate.value = 0.94 + Math.random() * 0.12
    const g = this.ctx.createGain()
    g.gain.value = volume * (SFX_VOLUME[name] ?? 0.8)
    src.connect(g).connect(this.master)
    src.start()
  }

  music(name: Music | null, force = false) {
    if (this.currentMusic === name && !force) return
    this.currentMusic = name
    try { this.musicSrc?.stop() } catch { /* already stopped */ }
    this.musicSrc = null
    if (!name || !this.ctx || !this.musicGain) return
    const buf = this.buffers.get(`${name}#0`)
    if (!buf) return
    const src = this.ctx.createBufferSource()
    src.buffer = buf
    src.loop = name !== 'victory'
    src.connect(this.musicGain)
    src.start()
    this.musicSrc = src
  }
}

const isMusic = (k: string) => k === 'menu' || k.startsWith('ride_') || k === 'victory'
const SFX_VOLUME: Partial<Record<Sfx, number>> = { coin: 0.5, click: 0.5, place: 0.7, hit_wood: 0.8, splash: 0.7, checkpoint: 0.8, rocket: 0.6 }

export const audio = new GameAudio()

export function vibrate(ms: number, enabled: boolean) {
  if (enabled && 'vibrate' in navigator) try { navigator.vibrate(ms) } catch { /* unsupported */ }
}
