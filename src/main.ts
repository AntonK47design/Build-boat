import './ui/style.css'
import { platform } from './platform/bridge'
import { setLanguage } from './i18n'
import { loadSave, persist } from './core/save'
import { telemetry } from './meta/telemetry'
import { audio } from './audio/audio'

const bar = document.getElementById('load-bar') as HTMLElement
const progress = (p: number) => {
  bar.style.width = `${Math.round(p * 100)}%`
  platform.loadingProgress(p * 100)
}

async function boot() {
  // 1. Bridge first: nothing of the game is loaded or drawn before it is initialized
  await platform.init()
  document.getElementById('loader')!.hidden = false
  progress(0.1)
  // 2. Everything else in parallel: save, engine chunks + physics (Rapier WASM), meta, audio
  let done = 0
  const step = <T>(p: Promise<T>): Promise<T> => p.then((v) => { progress(0.1 + 0.8 * (++done / 6)); return v })
  const saveP = loadSave()
  const metaP = import('./meta/meta')
  // daily rewards / tasks / achievements are network calls: start them as soon as the save is there
  const metaReady = Promise.all([saveP, metaP]).then(([s, m]) => m.meta.init(s))
  const [save, { Game }, { UI }] = await Promise.all([
    step(saveP),
    step(import('./core/game')),
    step(import('./ui/ui')),
    step(import('./sim/physics').then((m) => m.initPhysics())),
    step(metaReady),
    step(audio.init()),
  ])
  const { meta } = await metaP
  // 3. Language from platform (player override from settings)
  setLanguage(save.settings.language ?? platform.language)
  progress(0.9)
  audio.musicOn = save.settings.music
  audio.sfxOn = save.settings.sfx
  audio.setPlatformAudio(platform.audioEnabled)
  platform.onAudio((a) => audio.setPlatformAudio(a))
  platform.onPause((p) => audio.setPaused(p))

  const game = new Game(document.getElementById('c') as HTMLCanvasElement, save)
  const ui = new UI(game)
  // tab switch / ad / platform pause during a ride: show the pause menu, so the ride waits for the player
  platform.onPause((p) => { if (p && game.mode === 'ride' && !game.userPaused && (game.ride?.time ?? 0) > 1) ui.setPaused(true) })
  document.addEventListener('visibilitychange', () => { if (document.hidden && game.mode === 'ride' && !game.userPaused && (game.ride?.time ?? 0) > 1) ui.setPaused(true) })
  await game.init(ui)
  progress(1)
  // 5. Dock is playable: hide loader and send game_ready
  requestAnimationFrame(() => {
    document.getElementById('loader')!.classList.add('hide')
    setTimeout(() => document.getElementById('loader')?.remove(), 500)
    platform.gameReady()
    telemetry.start(save)
    persist(save)
    // returning players: show today's reward; brand-new players go straight onto the river
    if (save.tutorial >= 4 && meta.dailyOk && meta.daily.claimable) ui.openModal('meta')
    else setTimeout(() => ui.autoStartFirstRide(), 350)
  })
  ;(window as unknown as { game: unknown; audio: unknown }).game = game
  ;(window as unknown as { audio: unknown }).audio = audio
}

boot()
