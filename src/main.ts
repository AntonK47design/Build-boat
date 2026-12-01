import './ui/style.css'
import { platform } from './platform/bridge'
import { setLanguage } from './i18n'
import { loadSave, persist } from './core/save'
import { telemetry } from './meta/telemetry'
import { audio } from './audio/audio'

const bar = document.getElementById('load-bar') as HTMLElement
const progress = (p: number) => { bar.style.width = `${Math.round(p * 100)}%` }

async function boot() {
  // 1. Bridge first, before engine and assets
  progress(0.05)
  await platform.init()
  progress(0.2)
  // 2. Load all saved keys in one call
  const save = await loadSave()
  // 3. Language from platform (player override from settings)
  setLanguage(save.settings.language ?? platform.language)
  progress(0.3)
  // 4. Engine + physics (Rapier WASM)
  const [{ Game }, { UI }, { initPhysics }] = await Promise.all([
    import('./core/game'),
    import('./ui/ui'),
    import('./sim/physics'),
  ])
  progress(0.55)
  await initPhysics()
  progress(0.75)
  await audio.init()
  audio.musicOn = save.settings.music
  audio.sfxOn = save.settings.sfx
  audio.setPlatformAudio(platform.audioEnabled)
  platform.onAudio((a) => audio.setPlatformAudio(a))
  platform.onPause((p) => audio.setPaused(p))

  const { meta } = await import('./meta/meta')
  await meta.init(save)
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
    // returning players: show today's reward
    if (save.tutorial >= 4 && meta.dailyOk && meta.daily.claimable) ui.openModal('meta')
  })
  ;(window as unknown as { game: unknown; audio: unknown }).game = game
  ;(window as unknown as { audio: unknown }).audio = audio
}

boot()
