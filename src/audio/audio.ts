// Plays recorded audio files listed in public/assets/audio/manifest.json.
// The GDD forbids code-generated sound, so with an empty manifest the game
// is silent until real .ogg/.mp3 files are added (see CREDITS.md).

export type Sfx =
  | 'place' | 'remove' | 'hit_wood' | 'hit_stone' | 'hit_metal' | 'splash' | 'waterfall' | 'coin'
  | 'checkpoint' | 'animal_fall' | 'rocket' | 'chest' | 'click' | 'break'
export type Music = 'menu' | 'ride_1' | 'victory'

type Manifest = Partial<Record<Sfx | Music, string>>

class Audio {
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
  private paused = false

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
  }

  private ensureCtx() {
    if (this.ctx || !Object.keys(this.manifest).length) return
    this.ctx = new AudioContext()
    this.master = this.ctx.createGain()
    this.master.connect(this.ctx.destination)
    this.musicGain = this.ctx.createGain()
    this.musicGain.gain.value = 0.5
    this.musicGain.connect(this.master)
    this.applyMute()
    for (const [k, file] of Object.entries(this.manifest)) {
      fetch(`./assets/audio/${file}`).then((r) => r.arrayBuffer()).then((b) => this.ctx!.decodeAudioData(b)).then((buf) => {
        this.buffers.set(k, buf)
        if (k === this.currentMusic) this.music(this.currentMusic, true)
      }).catch(() => { /* missing file */ })
    }
  }

  setPlatformAudio(enabled: boolean) { this.platformAllowed = enabled; this.applyMute() }
  setPaused(p: boolean) { this.paused = p; this.applyMute() }

  applyMute() {
    if (!this.ctx || !this.master) return
    const on = this.platformAllowed && !this.paused
    this.master.gain.value = on ? 1 : 0
    if (this.musicGain) this.musicGain.gain.value = this.musicOn ? 0.5 : 0
    if (on && this.ctx.state === 'suspended') this.ctx.resume()
    if (!on && this.ctx.state === 'running') this.ctx.suspend()
  }

  play(name: Sfx, volume = 1) {
    if (!this.sfxOn || !this.ctx || !this.master) return
    const buf = this.buffers.get(name)
    if (!buf) return
    const src = this.ctx.createBufferSource()
    src.buffer = buf
    const g = this.ctx.createGain()
    g.gain.value = volume
    src.connect(g).connect(this.master)
    src.start()
  }

  music(name: Music | null, force = false) {
    if (this.currentMusic === name && !force) return
    this.currentMusic = name
    try { this.musicSrc?.stop() } catch { /* already stopped */ }
    this.musicSrc = null
    if (!name || !this.ctx || !this.musicGain) return
    const buf = this.buffers.get(name)
    if (!buf) return
    const src = this.ctx.createBufferSource()
    src.buffer = buf
    src.loop = name !== 'victory'
    src.connect(this.musicGain)
    src.start()
    this.musicSrc = src
  }
}

export const audio = new Audio()

export function vibrate(ms: number, enabled: boolean) {
  if (enabled && 'vibrate' in navigator) try { navigator.vibrate(ms) } catch { /* unsupported */ }
}
