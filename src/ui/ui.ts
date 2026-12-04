import { icon, blockIcon } from './icons'
import { t, fmt, LANGUAGES, setLanguage, lang } from '../i18n'
import type { Game } from '../core/game'
import {
  ANIMALS, ANIMAL_ORDER, BLOCKS, BLOCK_ORDER, BLOCK_DISPLAY, FIRST_SPECIAL_COLOR, CAPTAIN_CRATE_COOLDOWN_MS, COLORS, SHIPYARD_SIZES, UPGRADES, hullMultiplier, magnetRange, rareChance, agility,
  type AnimalId, type BlockId,
} from '../config/data'
import { canUse, isAvailable, owned, persist, plateDims } from '../core/save'
import { countByType, stats, TEMPLATES, cloneBp, centerOn, typeOf, type BoatStats, type Blueprint } from '../build/blueprint'
import type { PlaceError } from '../build/editor'
import { buyBlock, buyUpgrade, unlockPart, upgradeCost, blockPack, applyFind, type Find } from '../economy/economy'
import { platform } from '../platform/bridge'
import { meta, ACHIEVEMENTS, dailyReward } from '../meta/meta'
import { telemetry } from '../meta/telemetry'
import { WORLDS } from '../world/level'
import { audio } from '../audio/audio'

type Screen = 'dock' | 'build' | 'board' | 'ride' | 'test' | 'result' | 'harbor'
type ModalKind = 'shop' | 'settings' | 'animals' | 'pause' | 'templates' | 'colors' | 'worlds' | 'meta' | null

const animalColor: Record<AnimalId, string> = { penguin: '#2b2f3a', cat: '#f0a04b', frog: '#5aa840', turtle: '#4f8a4a', chicks: '#e8b820', hamster: '#d8902e' }
const hex = (n: number) => '#' + n.toString(16).padStart(6, '0')

export class UI {
  root: HTMLElement
  screen: Screen = 'dock'
  private layer: HTMLElement
  private modalLayer: HTMLElement
  private toasts: HTMLElement
  private hand: HTMLElement
  modal: ModalKind = null
  private shopTab: 'blocks' | 'parts' | 'upgrades' = 'parts'
  private steeredTime = 0
  private tutPlaced = 0
  /** Build tutorial just finished: point at "Set sail" until the player leaves build mode. */
  private pointSail = false
  private resultBusy = false
  private harborFind: Find | null = null
  private harborBonus: Find | null = null

  constructor(private game: Game) {
    this.root = document.getElementById('ui')!
    this.layer = document.createElement('div')
    this.modalLayer = document.createElement('div')
    this.toasts = document.createElement('div')
    this.toasts.className = 'toasts'
    this.hand = document.createElement('div')
    this.hand.className = 'hand'
    this.hand.innerHTML = icon('hand')
    this.hand.style.display = 'none'
    this.root.append(this.layer, this.modalLayer, this.toasts)
    document.body.append(this.hand)
    this.fitToScreen()
    window.addEventListener('resize', () => { this.fitToScreen(); this.updateHand() })
    this.root.addEventListener('click', (e) => {
      const el = (e.target as HTMLElement).closest('[data-a]') as HTMLElement | null
      if (!el || (el as HTMLButtonElement).disabled) return
      audio.play('click', 0.5)
      this.action(el.dataset.a!, el.dataset.v)
    })
    this.root.addEventListener('change', (e) => {
      const el = e.target as HTMLSelectElement
      if (el.dataset.c) this.action(el.dataset.c, el.value)
    })
    setInterval(() => this.updateHand(), 150)
    meta.onTasksDone = (ids) => {
      for (const id of ids) this.toast(`${t('task_done')}: ${t('task_' + id)}`, 'gold')
      audio.play('checkpoint')
    }
    meta.onChange = () => this.refreshBadge()
    setInterval(() => { if (this.screen === 'dock' && !this.modal) this.updateCrate() }, 1000)
  }

  private get s() { return this.game.save }

  /** The UI layer scales with the window: designed for ~1000x650 landscape / ~400x740 portrait. */
  private fitToScreen() {
    const w = innerWidth, h = innerHeight
    const fit = w > h ? Math.min(w / 1000, h / 650) : Math.min(w / 400, h / 740)
    const z = Math.round(Math.max(0.62, Math.min(1.4, fit)) * 100) / 100
    this.root.style.zoom = String(z)
    document.documentElement.style.setProperty('--z', String(z))
  }

  /** Brand-new player: skip the start menu and go straight into the first ride. */
  autoStartFirstRide() {
    if (this.s.rides > 0 || this.s.tutorial > 0 || this.screen !== 'dock' || this.modal) return
    telemetry.send('menu_pick', { choice: 'auto_first_ride' })
    this.setTutorial(1)
    this.game.quickStart()
  }

  /** Just moved on to a new world after a harbor: point at the world changer. */
  worldHint() { return !!this.s.worldSwitchHint && this.s.worldSwitchHint === this.game.world }

  /** Has ridden (and wrecked) but never finished the build tutorial: Build comes first on the dock. */
  needsUpgrade() { return this.s.rides > 0 && this.s.tutorial < 4 && !(this.s.harborReached.length > 0) }

  // ================================================================ screens
  show(screen: Screen) {
    telemetry.where = screen
    telemetry.first('screen_' + screen)
    if (screen === 'result' && this.game.result) {
      const r = this.game.result
      if (platform.rewardedSupported && r.total > 0) telemetry.send('ad_offer', { placement: 'gold_x2' })
      if (platform.rewardedSupported && r.canRepair) telemetry.send('ad_offer', { placement: 'repair_continue' })
    }
    this.screen = screen
    if (screen !== 'build' && screen !== 'test') this.pointSail = false
    this.closeModal()
    const s = this.s
    let html = ''
    if (screen === 'dock') {
      const w = this.game.world
      const bestSec = s.bestSection[w] ?? 0
      const bestM = s.endlessBest[w] ?? 0
      html = `
        <div class="split ${this.newWorld || this.needsUpgrade() ? 'has-banner' : ''}" id="split">
          <button class="half normal" data-a="pick" data-v="go" id="btn-go">
            <span class="hi">${icon('flag')}</span>
            <span class="ht">${t('adventure')}</span>
            <span class="hs">${t('world_n', { n: w })} · ${t('world_' + w)}</span>
            <span class="hs">${bestSec > 0 ? t('best', { s: t('progress', { n: bestSec }) }) : t('adventure_sub')}</span>
            <span class="tap">${t('tap_to_play')}</span>
          </button>
          <button class="half endless" data-a="pick" data-v="endless" id="btn-endless">
            <span class="hi">${icon('wave')}</span>
            <span class="ht">${t('endless')}</span>
            <span class="hs">${t('endless_sub')}</span>
            <span class="hs">${bestM > 0 ? t('best_m', { m: fmt(bestM) }) : '&nbsp;'}</span>
            <span class="tap">${t('tap_to_play')}</span>
          </button>
        </div>
        ${this.worldHint() ? `<div class="worldhint" id="worldhint">${t('world_switched', { n: w, name: t('world_' + w) })}</div>` : ''}
        ${this.topbar(`<button class="chip small worldchip ${this.newWorld || this.worldHint() ? 'glow' : ''}" data-a="worlds" id="btn-worlds">${icon('map')} ${t('world_n', { n: w })}${this.newWorld ? '<i class="badge"></i>' : ''}</button>`)}
        ${this.needsUpgrade()
          ? `<button class="newworld upgradecall" data-a="build" id="btn-upgradecall">${icon('hammer')}<span><b>${t('upgrade_call')}</b><small>${t('upgrade_call_sub')}</small></span>${icon('right')}</button>`
          : this.newWorld
          ? `<button class="newworld" data-a="worlds" id="btn-newworld">${icon('map')}<span><b>${t('new_world_title', { n: this.newWorld })}</b><small>${t('world_' + this.newWorld)} · ${t('new_world_tap')}</small></span>${icon('right')}</button>`
          : `<div class="title-logo">${t('title')}</div>`}
        <div class="dockbar">
          <button data-a="build" id="btn-build" class="${this.needsUpgrade() ? 'glow' : ''}">${icon('hammer')}<span>${t('build')}</span></button>
          <button data-a="passengers">${icon('paw')}<span>${t('passengers')}</span></button>
          ${meta.dailyOk || meta.tasksOk || meta.achOk || platform.leaderboardType !== 'not_available' ? `<button data-a="meta" id="btn-meta" class="badge-host">${icon('star')}<span>${t('goals')}</span>${meta.hasClaimable ? '<i class="badge"></i>' : ''}</button>` : ''}
          ${platform.rewardedSupported ? `<button class="ad" data-a="crate" id="btn-crate">${icon('crate')}<span>${t('ad_crate_short')}</span></button>` : ''}
        </div>`
    } else if (screen === 'build') {
      html = this.buildHtml()
    } else if (screen === 'board') {
      html = this.boardHtml()
    } else if (screen === 'ride') {
      html = this.rideHtml()
    } else if (screen === 'test') {
      html = `<div class="testhud"><div class="chip" id="test-t">5</div><div id="test-float"></div><button class="red" data-a="endtest">${icon('close')}</button></div>`
    } else if (screen === 'result') {
      html = this.resultHtml()
    } else if (screen === 'harbor') {
      this.harborFind = null
      this.harborBonus = null
      html = this.harborHtml()
    }
    this.layer.innerHTML = html
    if (screen === 'build') this.updateBuild()
    if (screen === 'ride') this.updateRideHud()
    if (screen === 'dock') { this.updateCrate(); if (platform.rewardedSupported) telemetry.first('ad_offer_crate') }
    this.updateHand()
  }

  private topbar(extra = '') {
    return `<div class="topbar"><div class="chip" id="gold">${icon('coin')}<span>${fmt(this.s.gold)}</span></div>${extra}<div class="spacer"></div>
      <button class="round" data-a="mute" id="btn-mute" aria-label="${t('sound')}">${icon(this.s.settings.music || this.s.settings.sfx ? 'speaker' : 'speaker_off')}</button>
      <button class="round" data-a="settings" aria-label="${t('settings')}">${icon('gear')}</button></div>`
  }

  /** Red dot on the Goals button, kept in sync with async Bridge updates. */
  refreshBadge() {
    const b = document.getElementById('btn-meta')
    if (b) {
      const has = meta.hasClaimable
      const dot = b.querySelector('.badge')
      if (has && !dot) b.insertAdjacentHTML('beforeend', '<i class="badge"></i>')
      if (!has && dot) dot.remove()
    }
    if (this.modal === 'meta') this.openModal('meta')
  }

  refreshGold() {
    const g = document.querySelector('#gold span')
    if (g) g.textContent = fmt(this.s.gold)
  }

  private updateCrate() {
    const b = document.getElementById('btn-crate') as HTMLButtonElement | null
    if (!b) return
    const left = this.s.crateReadyAt - Date.now()
    b.disabled = left > 0
    const sp = b.querySelector('span')!
    if (left > 0) {
      const m = Math.floor(left / 60000), sec = Math.floor((left % 60000) / 1000)
      sp.textContent = t('ad_wait', { t: `${m}:${String(sec).padStart(2, '0')}` })
    } else sp.textContent = t('ad_crate_short')
  }

  // ---------------------------------------------------------------- build
  private buildHtml() {
    const ed = this.game.editor!
    const items = BLOCK_DISPLAY.filter((id) => canUse(this.s, id)).map((id) => `
      <button data-a="sel" data-v="${id}" class="${ed.selected === id ? 'sel' : ''}" id="bb-${id}" title="${t('b_' + id)}">
        <span class="cnt" id="cnt-${id}">0</span>${blockIcon(BLOCKS[id].color, id)}<span>${t('b_' + id)}</span></button>`).join('')
      // parts that can be unlocked now: shown locked with their unlock price
      + BLOCK_DISPLAY.filter((id) => BLOCKS[id].kind === 'part' && isAvailable(this.s, id) && !canUse(this.s, id)).map((id) => `
      <button data-a="locked" data-v="${id}" class="locked" title="${t('unlock')} ${t('b_' + id)}">
        <span class="cnt price">${icon('lock', 'ic xs')}${fmt(BLOCKS[id].unlockPrice)}</span>${blockIcon(BLOCKS[id].color, id)}<span>${t('b_' + id)}</span></button>`).join('')
    return `
      ${this.topbar(`<div class="chip small" id="budget"></div>`)}
      <div class="buildinfo"><div class="float" id="float"></div><div class="bstats" id="bstats"></div></div>
      <div class="tools">
        <button class="round" data-a="undo" aria-label="${t('undo')}">${icon('undo')}</button>
        <button class="round ${ed.tool === 'erase' ? 'on' : ''}" data-a="tool" data-v="erase" id="t-erase" aria-label="${t('erase')}">${icon('eraser')}</button>
        ${BLOCKS[ed.selected].rotatable && ed.tool === 'place' ? `<button class="round" data-a="rotate" aria-label="${t('rotate')}">${icon('rotate')}</button>` : ''}
        <div class="more-wrap">
          <button class="round ${this.toolsOpen || ed.mirror || ed.tool === 'paint' ? 'on' : ''}" data-a="more" aria-label="${t('more')}">${icon('dots')}</button>
          ${this.toolsOpen ? `<div class="more">
            <button class="round ${ed.mirror ? 'on' : ''}" data-a="mirror" id="t-mirror" aria-label="${t('mirror')}">${icon('mirror')}</button>
            <button class="round ${ed.tool === 'paint' ? 'on' : ''}" data-a="colors" id="t-paint" aria-label="${t('paint')}">${icon('palette')}</button>
          </div>` : ''}
        </div>
      </div>
      <div class="buildgo">
        <button data-a="templates">${icon('folder')} ${t('templates')}</button>
        <button data-a="build-done" id="btn-build-done">${icon('check')} ${t('back')}</button>
        <button class="primary" data-a="build-go" id="btn-build-go">${icon('play')} ${t('go')}</button>
      </div>
      <div class="blockbar scroll">${items}</div>
      ${this.s.tutorial === 3 ? `<div class="tut-text build-tut" id="tut-place">${this.tutPlaceText()}</div>` : ''}`
  }

  updateBuild(err?: PlaceError) {
    if (this.screen !== 'build') return
    const ed = this.game.editor
    if (!ed) return
    const st = stats(ed.bp)
    const used = countByType(ed.bp)
    const budget = document.getElementById('budget')
    if (budget) budget.textContent = t('build_blocks', { n: st.blocks })
    for (const id of BLOCK_ORDER) {
      const c = document.getElementById('cnt-' + id)
      if (!c) continue
      const left = owned(this.s, id) - (used[id] ?? 0)
      // nothing left: show the price, placing buys a piece
      c.innerHTML = left > 0 ? String(left) : `${icon('coin', 'ic xs')}${BLOCKS[id].price}`
      c.classList.toggle('price', left <= 0)
      document.getElementById('bb-' + id)!.classList.toggle('empty', left <= 0 && this.s.gold < BLOCKS[id].price)
    }
    this.renderFloat(document.getElementById('float'), st, this.game.passengerList().length)
    const bs = document.getElementById('bstats')
    if (bs) {
      const hp = Math.round(ed.bp.blocks.reduce((sum, b) => sum + BLOCKS[typeOf(b)].hp, 0) * hullMultiplier(this.s.upgrades.hull))
      const mass = st.weight + this.game.passengerList().length * 2
      const agi = agility(mass, st.rudders, st.motors)
      const steer = Math.max(1, Math.min(5, Math.round(agi * 3.2)))
      const dots = (n: number) => [1, 2, 3, 4, 5].map((i) => `<i class="${i <= n ? 'on' : ''}"></i>`).join('')
      const cap = st.seats + st.cages * 3
      bs.innerHTML = `<span class="st" title="${t('stat_hp')}">${icon('heart')} ${fmt(hp)}</span>
        <span class="st" title="${t('stat_steer')}">${icon('rotate')}<span class="dots">${dots(steer)}</span></span>
        <span class="st" title="${t('stat_power')}">${icon('rocket')} ${st.motors}${st.rockets ? `+${st.rockets}` : ''}</span>
        <span class="st" title="${t('seats')}">${icon('seat')} ${cap}${st.deckSpots ? `+${st.deckSpots}` : ''}</span>`
    }
    if (err) this.toast(err === 'part_limit' ? t('part_limit', { n: BLOCKS[ed.selected].maxPerBoat }) : t(err))
    this.refreshGold()
  }

  private renderFloat(el: HTMLElement | null, st: BoatStats, passengers: number) {
    if (!el) return
    const weight = st.weight + passengers * 2
    const ratio = weight > 0 ? st.buoyancy / weight : 0
    const ok = ratio > 1.02 || st.blocks === 0
    const pct = Math.round(ratio * 100)
    el.className = 'float' + (ok ? '' : ' bad')
    el.innerHTML = `<span class="st">${ok ? icon('check') : icon('close')}</span><span>${t('float')}</span>
      <span class="meter"><i style="width:${Math.min(100, ratio * 50)}%"></i></span><span>${pct}%</span>${ok ? '' : `<span>${t('sinks')}</span>`}`
  }

  private tutPlaceText() {
    const n = Math.max(0, 3 - this.tutPlaced)
    return this.game.editor?.selected === 'stone' ? t('tut_place_stone', { n }) : t('tut_place', { n })
  }

  /** Placed block: the HP stat pops (+hp) so a stronger raft is visible; tutorial counts to 3. */
  onBlockPlaced() {
    const id = this.game.editor?.selected
    const hpChip = document.querySelector('#bstats .st')
    if (id && hpChip && this.s.tutorial < 4) {
      const pop = document.createElement('i')
      pop.className = 'hp-pop'
      pop.textContent = `+${Math.round(BLOCKS[id].hp * hullMultiplier(this.s.upgrades.hull))}`
      hpChip.appendChild(pop)
      hpChip.classList.remove('bump'); void (hpChip as HTMLElement).offsetWidth; hpChip.classList.add('bump')
      setTimeout(() => pop.remove(), 900)
    }
    if (this.s.tutorial === 3) {
      this.tutPlaced++
      const el = document.getElementById('tut-place')
      if (el) el.textContent = this.tutPlaceText()
      if (this.tutPlaced >= 3) {
        this.setTutorial(4)
        el?.remove()
        this.toast(t('tut_go'))
        this.pointSail = true
        this.updateHand()
      }
    }
  }

  updateTest(left: number, st: BoatStats, top: number) {
    const el = document.getElementById('test-t')
    if (el) el.textContent = `${Math.max(0, Math.ceil(left))}`
    const f = document.getElementById('test-float')
    if (f) {
      this.renderFloat(f, st, 0)
      if (top < 0) f.className = 'float bad'
    }
  }

  // ---------------------------------------------------------------- boarding
  private boardHtml() {
    const cap = this.game.capacity()
    const rows = this.s.animals.map((a) => `
      <div class="stepper">
        <div class="animal-badge" style="background:${animalColor[a]}">${icon('paw')}</div>
        <div class="name">${t('a_' + a)}<div class="hint" style="text-align:left;margin:0">${t('arrival', { n: ANIMALS[a].arrivalBonus })}</div></div>
        <button data-a="pminus" data-v="${a}" aria-label="-">${icon('minus')}</button>
        <div class="n" id="pc-${a}">${this.game.passengers[a] ?? 0}</div>
        <button data-a="pplus" data-v="${a}" aria-label="+">${icon('plus')}</button>
      </div>`).join('')
    return `<div class="backdrop"><div class="modal">
      <header><h2>${t('board_title')}</h2><button class="round" data-a="board-back">${icon('close')}</button></header>
      <div class="body">
        <p class="hint">${t('board_hint')}</p>
        <div class="cap"><div class="chip small">${icon('seat')} ${t('seats')}: ${cap.seats}</div><div class="chip small">${icon('anchor')} ${t('deck')}: ${cap.deck}</div>
        <div class="chip small" id="board-n">${t('passengers')}: ${this.game.passengerList().length}/${cap.total}</div></div>
        ${rows}
        <div id="board-float" style="display:flex;justify-content:center"></div>
      </div>
      <footer><button data-a="animals">${icon('paw')} ${t('animals')}</button><button class="primary big" data-a="start-ride" id="btn-start">${icon('play')} ${t('start_ride')}</button></footer>
    </div></div>`
  }

  private updateBoard() {
    const cap = this.game.capacity()
    for (const a of this.s.animals) {
      const el = document.getElementById('pc-' + a)
      if (el) el.textContent = String(this.game.passengers[a] ?? 0)
    }
    const n = document.getElementById('board-n')
    if (n) n.textContent = `${t('passengers')}: ${this.game.passengerList().length}/${cap.total}`
    this.renderFloat(document.getElementById('board-float'), stats(this.s.boat), this.game.passengerList().length)
  }

  // ---------------------------------------------------------------- ride
  private rideHtml() {
    const segs = this.game.endless ? '' : Array.from({ length: 10 }, (_, i) => `<div class="seg"><i id="seg-${i}"></i></div>`).join('')
    const ride = this.game.ride
    const rockets = ride ? ride.boat.rocketCharges : 0
    return `
      <div class="ridehud-left">
        <div class="chip">${icon('coin')}<span id="ride-gold">0</span></div>
        <div class="chip small">${icon('heart')}<span id="ride-hp">100%</span></div>
        <div class="animals-row" id="ride-animals"></div>
      </div>
      <div class="speedlines" id="speedlines"></div>
      <div class="ridehud-right"><button class="round" data-a="pause" aria-label="${t('pause')}">${icon('pause')}</button></div>
      <div class="progress"><div class="segs">${segs}</div><div class="lbl" id="ride-sec"></div></div>
      ${rockets > 0 ? `<div class="boost"><button class="yellow" data-a="boost" id="btn-boost">${icon('rocket')}${t('boost')}</button><div class="charges" id="charges"></div></div>` : ''}
      ${this.s.tutorial <= 1 ? (platform.isDesktop ? `<div class="tut-text" id="tut-steer">${t('tut_steer_desktop')}</div>` : `<div class="steer-arrows" id="arrows"><div id="arr-l">${icon('left')}</div><div id="arr-r">${icon('right')}</div></div><div class="tut-text" id="tut-steer">${t('tut_steer')}</div>`) : ''}`
  }

  updateRideHud() {
    const ride = this.game.ride
    if (!ride || this.screen !== 'ride') return
    const r = this.game.river
    const s = ride.boat.s
    for (let i = 0; i < 10; i++) {
      const el = document.getElementById('seg-' + i)
      if (!el) continue
      const a = r.sectionStarts[i], b = i < 9 ? r.sectionStarts[i + 1] : r.harborStart
      el.style.width = `${Math.max(0, Math.min(1, (s - a) / (b - a))) * 100}%`
    }
    const sec = document.getElementById('ride-sec')
    if (sec) sec.textContent = this.game.endless
      ? `${t('distance', { m: fmt(Math.max(0, s)) })} · ${t('best_m', { m: fmt(this.s.endlessBest[this.game.world] ?? 0) })}`
      : `${t('progress', { n: Math.max(1, ride.section) })} · ${t(`sec_${this.game.world}_${Math.max(1, ride.section)}`)}`
    const g = document.getElementById('ride-gold')
    if (g) g.textContent = fmt(ride.goldSections + ride.goldAnimals + ride.goldCoins)
    const hp = document.getElementById('ride-hp')
    if (hp) hp.textContent = this.game.hpPercent() + '%'
    const an = document.getElementById('ride-animals')
    if (an) {
      const html = ride.boat.riders.map((rd) => `<div class="a ${rd.aboard ? '' : 'lost'}" style="background:${animalColor[rd.animal]}">${icon('paw')}</div>`).join('')
      if (an.dataset.h !== html) { an.innerHTML = html; an.dataset.h = html }
      an.style.display = ride.boat.riders.length ? '' : 'none'
    }
    const ch = document.getElementById('charges')
    if (ch) {
      const html = Array.from({ length: Math.max(ride.boat.rocketCharges, 0) }, () => '<i></i>').join('')
      if (ch.dataset.h !== html) { ch.innerHTML = html; ch.dataset.h = html }
      const bb = document.getElementById('btn-boost') as HTMLButtonElement
      if (bb) bb.disabled = ride.boat.rocketCharges <= 0
    }
    const sl = document.getElementById('speedlines')
    if (sl) sl.style.opacity = String(Math.min(0.75, Math.max(0, (ride.speed - 10) / 8) + ride.boostFx * 0.6))
    const st = this.game.steering
    document.getElementById('arr-l')?.classList.toggle('on', st < 0)
    document.getElementById('arr-r')?.classList.toggle('on', st > 0)
    if (st !== 0 && this.s.tutorial <= 1) {
      this.steeredTime += 1 / 60
      if (this.steeredTime > 1.5) {
        document.getElementById('arrows')?.remove()
        document.getElementById('tut-steer')?.remove()
      }
    }
  }

  tutorialSteered() { /* arrows react via updateRideHud */ }

  flashAnimals() {
    const el = document.getElementById('ride-animals')
    if (!el) return
    el.classList.remove('flash')
    void el.offsetWidth
    el.classList.add('flash')
  }

  sectionReachedText(_n: number) { return t('new_record') }
  sectionNameText(world: number, n: number) { return `${t('section', { n })}: ${t(`sec_${world}_${n}`)}` }
  rescueText(gold: number) { return `${t('rescued_penguin')} +${fmt(gold)}` }
  slalomPerfectText(n: number) { return `${t('slalom_perfect')} +${n}` }

  // ---------------------------------------------------------------- result
  private resultHtml() {
    const r = this.game.result!
    const titleKey = { finish: 'result_finish', sunk: 'result_sunk', destroyed: 'result_destroyed', stuck: 'result_stuck', quit: 'result_quit' }[r.reason]
    const mult = r.doubled ? 2 : 1
    return `<div class="backdrop"><div class="modal">
      <header><h2>${t(titleKey)}</h2></header>
      <div class="body">
        ${r.reason !== 'finish' && r.reason !== 'quit' && this.s.tutorial < 4 ? `<div class="wreck-tip">${t('tip_' + r.reason)}</div>` : ''}
        ${r.gift ? `<div class="gift">${blockIcon(BLOCKS.stone.color, 'stone')}<span><b>${t('gift_title', { n: r.gift })}</b><small>${t('gift_sub')}</small></span></div>` : ''}
        <div class="center"><div class="chip">${icon('flag')} ${r.endless ? t('distance', { m: fmt(r.distance) }) : `${t('reached')}: ${t('section', { n: r.section })}`}</div> ${r.newBest ? `<div class="chip small" style="background:#ffd34d">${icon('star')} ${t('new_record')}</div>` : ''}</div>
        <div class="lines">
          <div><span>${t('sections_gold')}</span><span>${fmt(r.sectionGold)}</span></div>
          <div><span>${t('animals_gold')}</span><span>${fmt(r.animalGold)}</span></div>
          <div><span>${t('coins')}</span><span>${fmt(r.coinGold)}</span></div>
          ${r.reason === 'finish' ? `<div><span>${t('arrival_gold')}</span><span>${fmt(r.arrivalGold)}</span></div>` : ''}
          <div><span>${t('rescued')}</span><span>${r.rescued}/${r.passengers}</span></div>
          <div class="total"><span>${t('total')}</span><span>${icon('coin')} ${fmt(r.total * mult)}${r.doubled ? ' (×2)' : ''}</span></div>
        </div>
      </div>
      <footer>
        ${platform.rewardedSupported && !r.doubled && r.total > 0 ? `<button class="ad" data-a="ad-x2">${icon('ad')} ${t('ad_gold_x2')}</button>` : ''}
        ${platform.rewardedSupported && r.canRepair ? `<button class="ad" data-a="ad-repair">${icon('ad')} ${t('ad_repair')}</button>` : ''}
        ${r.reason === 'finish'
          ? `<button class="primary" data-a="result-continue" id="btn-result">${t('continue')}</button>`
          : `<button class="primary big" data-a="result-build" id="btn-upgrade">${icon('hammer')} ${t('upgrade_raft')}</button><button data-a="result-again" id="btn-again">${icon('play')} ${t('again')}</button><button data-a="result-continue" id="btn-result">${icon('anchor')} ${t('dock')}</button>`}
      </footer>
    </div></div>`
  }

  // ---------------------------------------------------------------- harbor
  private harborHtml() {
    const f = this.harborFind
    const worlds = this.worldMap()
    const next = this.game.world + 1
    const nextOpen = this.game.isWorldOpen(next)
    return `<div class="backdrop" style="background:transparent;align-items:flex-end"><div class="modal">
      <header><h2>${t('harbor_title')}</h2></header>
      <div class="body">
        ${f ? `<div class="center"><b>${t('chest_found')}</b></div>${this.findHtml(f)}${this.harborBonus ? this.findHtml(this.harborBonus) : ''}` : ''}
        <h4>${icon('map')} ${t('world_map')}</h4>
        <div class="worldmap">${worlds}</div>
      </div>
      <footer>
        ${!f ? `<button class="yellow big" data-a="open-chest">${icon('chest')} ${t('harbor_chest')}</button>` : ''}
        ${f && !this.harborBonus && platform.rewardedSupported ? `<button class="ad" data-a="ad-chest">${icon('ad')} ${t('ad_chest')}</button>` : ''}
        ${f && nextOpen && this.game.clearedWorld
          ? `<button class="primary" data-a="harbor-continue">${icon('play')} ${t('world_go', { n: next })}</button>`
          : `${f && nextOpen ? `<button class="primary" data-a="harbor-next" data-v="${next}">${icon('play')} ${t('world_go', { n: next })}</button>` : ''}
        ${f ? `<button class="${nextOpen ? '' : 'primary'}" data-a="harbor-continue">${nextOpen ? t('quit_ride') : t('continue')}</button>` : ''}`}
      </footer>
    </div></div>`
  }

  /** Five worlds; open ones are buttons. */
  private worldMap() {
    return [1, 2, 3, 4, 5].map((w) => {
      const open = this.game.isWorldOpen(w)
      const exists = w <= WORLDS.length
      const cls = `w ${this.s.harborReached.includes(w) ? 'done' : ''} ${open ? '' : 'next'} ${w === this.game.world ? 'cur' : ''}`
      const status = !exists ? t('coming_soon') : !open ? `${icon('lock')}<div style="font-size:10.5px;font-weight:700">${t('locked_world', { w: w - 1 })}</div>` : this.s.harborReached.includes(w) ? icon('check') : ''
      return `<${open ? 'button' : 'div'} class="${cls}" ${open ? `data-a="pick-world" data-v="${w}"` : ''}><div class="num">${w}</div>${t('world_' + w)}<div>${status}</div></${open ? 'button' : 'div'}>`
    }).join('')
  }

  private toolsOpen = false

  /** Highest world the player can enter but hasn't looked at on the map yet. */
  get newWorld(): number {
    let hi = 1
    for (const w of WORLDS) if (this.game.isWorldOpen(w.id)) hi = Math.max(hi, w.id)
    return hi > (this.s.worldHintSeen ?? 1) ? hi : 0
  }

  private ackNewWorld() {
    const n = this.newWorld
    if (!n) return
    this.s.worldHintSeen = n
    persist(this.s)
    telemetry.send('new_world_seen', { world: n })
  }

  private metaTab: 'daily' | 'tasks' | 'ach' | 'rank' = 'daily'
  private rankBoard: 'endless_distance' | 'animals_rescued' = 'endless_distance'
  private rankCache: { id: string; rows: { rank: number; name: string; score: number }[] } | null = null

  private metaHtml() {
    const lb = platform.leaderboardType
    const tabs = ([['daily', meta.dailyOk], ['tasks', meta.tasksOk], ['ach', true], ['rank', lb !== 'not_available']] as const).filter((x) => x[1])
    if (!tabs.some((x) => x[0] === this.metaTab)) this.metaTab = tabs[0][0]
    let body = ''
    if (this.metaTab === 'daily') {
      const d = meta.daily
      body = `<div class="daily">${d.rewards.map((id, i) => {
        const r = dailyReward(id)
        const what = [r.gold ? `${icon('coin')} ${r.gold}` : '', ...Object.entries(r.blocks ?? {}).map(([b, n]) => `${n}× ${t('b_' + b)}`), r.animal ? t('a_' + r.animal) : '', r.color !== undefined ? t('special_color') : ''].filter(Boolean).join('<br>')
        const state = i < d.day || (i === d.day && !d.claimable) ? 'done' : i === d.day ? 'now' : ''
        return `<div class="day ${state}"><div class="dn">${t('day_n', { n: i + 1 })}</div><div>${what}</div>${state === 'done' ? icon('check') : ''}</div>`
      }).join('')}</div>
      ${d.claimable ? `<button class="primary big" data-a="claim-daily" style="width:100%;margin-top:10px">${icon('chest')} ${t('claim')}</button>` : `<p class="hint">${t('daily_come_back')}</p>`}`
    } else if (this.metaTab === 'tasks') {
      const order = (x: typeof meta.tasks[number]) => (x.completed && !x.claimed ? 0 : x.claimed ? 2 : 1)
      body = [...meta.tasks].sort((a, b) => order(a) - order(b)).map((tk) => `<div class="task ${tk.completed && !tk.claimed ? 'done' : tk.claimed ? 'claimed' : ''}">
        <div class="tn">${tk.completed && !tk.claimed ? `<span class="donetag">${icon('check')} ${t('task_done')}</span>` : ''}${t('task_' + tk.id)}<span class="tt">${t(tk.type === 'weekly' ? 'weekly' : 'daily_t')}</span></div>
        <div class="tbar"><i style="width:${Math.min(100, tk.progress / tk.amount * 100)}%"></i><span>${Math.min(tk.progress, tk.amount)}/${tk.amount}</span></div>
        ${tk.claimed ? `<span class="chip small">${icon('check')}</span>` : `<button class="primary ${tk.completed ? 'pulse' : ''}" data-a="claim-task" data-v="${tk.id}" ${tk.completed ? '' : 'disabled'}>${icon('coin')} ${tk.gold}</button>`}
      </div>`).join('')
    } else if (this.metaTab === 'rank') {
      const boards = (['endless_distance', 'animals_rescued'] as const).map((id) => `<button class="${this.rankBoard === id ? 'on' : ''}" data-a="rank-board" data-v="${id}">${t('lb_' + id)}</button>`).join('')
      if (lb === 'in_game') {
        const c = this.rankCache
        if (!c || c.id !== this.rankBoard) {
          platform.leaderboardEntries(this.rankBoard).then((rows) => { this.rankCache = { id: this.rankBoard, rows }; if (this.modal === 'meta' && this.metaTab === 'rank') this.openModal('meta') })
        }
        const rows = c && c.id === this.rankBoard ? c.rows : null
        body = `<div class="seg-ctl" style="justify-content:center;margin-bottom:8px">${boards}</div>` + (rows === null ? `<p class="hint">${t('loading')}</p>`
          : rows.length ? rows.slice(0, 50).map((r) => `<div class="task rank"><span class="rk">${r.rank <= 3 ? icon('star') : ''}${r.rank}</span><span class="tn">${escapeHtml(r.name)}</span><b>${fmt(r.score)}${this.rankBoard === 'endless_distance' ? ' m' : ''}</b></div>`).join('')
            : `<p class="hint">${t('lb_empty')}</p>`)
      } else {
        // native leaderboards are shown by the platform itself
        body = `<p class="hint">${t('lb_native')}</p>` + (lb === 'native_popup' ? `<div class="seg-ctl" style="justify-content:center">${(['endless_distance', 'animals_rescued'] as const).map((id) => `<button class="primary" data-a="rank-popup" data-v="${id}">${t('lb_' + id)}</button>`).join('')}</div>` : '')
      }
    } else {
      body = ACHIEVEMENTS.map((id) => `<div class="task ${meta.unlocked.has(id) ? '' : 'locked'}"><div class="tn">${icon(meta.unlocked.has(id) ? 'star' : 'lock')} ${t('ach_' + id)}</div></div>`).join('')
    }
    return `<div class="backdrop"><div class="modal">
      <header><h2>${icon('star')} ${t('goals')}</h2><div class="chip" id="gold">${icon('coin')}<span>${fmt(this.s.gold)}</span></div><button class="round" data-a="close">${icon('close')}</button></header>
      <div class="tabs">${tabs.map(([k]) => {
        const n = k === 'tasks' ? meta.claimableTasks : k === 'daily' && meta.daily.claimable ? 1 : 0
        return `<button class="badge-host ${this.metaTab === k ? 'on' : ''}" data-a="meta-tab" data-v="${k}">${t('tab_' + k)}${n ? `<i class="badge num">${n}</i>` : ''}</button>`
      }).join('')}</div>
      <div class="body">${body}</div></div></div>`
  }

  toastWorldUnlocked(w: number) {
    this.toast(t('world_unlocked', { n: w, name: t('world_' + w) }), 'gold')
    audio.play('chest')
  }

  toastAchievement(id: string) {
    this.toast(`${t('achievement')}: ${t('ach_' + id)}`, 'gold')
  }

  private worldsHtml() {
    return `<div class="backdrop"><div class="modal">
      <header><h2>${icon('map')} ${t('world_map')}</h2><button class="round" data-a="close">${icon('close')}</button></header>
      <div class="body"><div class="worldmap">${this.worldMap()}</div></div></div></div>`
  }

  private findHtml(f: Find) {
    const items: string[] = []
    if (f.gold) items.push(`<div class="it">${icon('coin')} ${fmt(f.gold)}</div>`)
    for (const [id, n] of Object.entries(f.blocks)) items.push(`<div class="it">${blockIcon(BLOCKS[id as BlockId].color, id)} ${n}× ${t('b_' + id)}</div>`)
    for (const p of f.parts) items.push(`<div class="it">${blockIcon(BLOCKS[p].color, p)} ${t('unlocked', { x: t('b_' + p) })}</div>`)
    if (f.animal) items.push(`<div class="it"><span class="animal-badge" style="background:${animalColor[f.animal]};width:30px;height:30px">${icon('paw')}</span> ${t('unlocked', { x: t('a_' + f.animal) })}</div>`)
    return `<div class="find">${items.join('')}</div>`
  }

  // ================================================================ modals
  openModal(kind: ModalKind) {
    if (kind && kind !== this.modal) { telemetry.where = `${this.screen}:${kind}`; telemetry.first('modal_' + kind) }
    this.modal = kind
    let html = ''
    if (kind === 'shop') html = this.shopHtml()
    else if (kind === 'settings') html = this.settingsHtml()
    else if (kind === 'animals') html = this.animalsHtml()
    else if (kind === 'pause') html = this.pauseHtml()
    else if (kind === 'templates') html = this.templatesHtml()
    else if (kind === 'colors') html = this.colorsHtml()
    else if (kind === 'worlds') html = this.worldsHtml()
    else if (kind === 'meta') html = this.metaHtml()
    this.modalLayer.innerHTML = html
    this.updateHand()
  }

  closeModal() {
    this.modal = null
    this.modalLayer.innerHTML = ''
    this.updateHand()
  }

  private shopHtml() {
    const s = this.s
    const tab = this.shopTab
    let cards = ''
    if (tab === 'blocks' || tab === 'parts') {
      const kind = tab === 'blocks' ? 'material' : 'part'
      cards = BLOCK_DISPLAY.filter((id) => BLOCKS[id].kind === kind).map((id) => {
        const d = BLOCKS[id]
        const avail = isAvailable(s, id)
        const unlocked = d.kind === 'material' || s.unlockedParts.includes(id)
        const lockmsg = !avail ? (d.unlock.kind === 'harbor' ? t('locked_harbor', { w: d.unlock.world }) : d.unlock.kind === 'section' ? t('locked_section', { s: d.unlock.section, w: d.unlock.world }) : '') : ''
        let btns = ''
        if (avail && !unlocked) btns = `<button class="yellow" data-a="unlock" data-v="${id}" ${s.gold < d.unlockPrice ? 'disabled' : ''}>${icon('lock')} ${t('unlock')} ${icon('coin')}${fmt(d.unlockPrice)}</button>`
        else if (avail) {
          btns = `<button class="primary" data-a="buy" data-v="${id}" ${s.gold < d.price ? 'disabled' : ''}>${t('buy')} ${icon('coin')}${d.price}</button>`
          if (d.kind === 'material') btns += `<button class="primary" data-a="buy5" data-v="${id}" id="buy5-${id}" ${s.gold < d.price * 5 ? 'disabled' : ''}>${t('buy5')} ${icon('coin')}${d.price * 5}</button>`
        }
        return `<div class="card ${avail ? '' : 'locked'}">${blockIcon(d.color, id)}<h3>${t('b_' + id)}</h3><p>${t('d_' + id)}</p>
          <div class="stats">HP ${d.hp} · G ${d.weight}${d.kind === 'material' ? ` · A ${d.buoyancy}` : ` · max ${d.maxPerBoat}`}</div>
          ${avail && unlocked ? `<div class="stats"><b>${t('owned', { n: owned(s, id) })}</b></div>` : ''}
          ${lockmsg ? `<div class="lockmsg">${icon('lock')} ${lockmsg}</div>` : ''}${btns}</div>`
      }).join('')
    } else {
      cards = UPGRADES.map((u) => {
        const lvl = s.upgrades[u.id]
        const cost = upgradeCost(s, u)
        const val = u.id === 'shipyard' ? SHIPYARD_SIZES[lvl].join('×') : u.id === 'hull' ? Math.round((hullMultiplier(lvl) - 1) * 100) : u.id === 'chestLuck' ? Math.round(rareChance(lvl) * 100) : magnetRange(lvl)
        return `<div class="card">${icon(u.id === 'shipyard' ? 'hammer' : u.id === 'budget' ? 'folder' : u.id === 'hull' ? 'heart' : u.id === 'chestLuck' ? 'chest' : 'star')}
          <h3>${t('u_' + u.id)}</h3><p>${t('ud_' + u.id, { v: val })}</p><div class="stats">${t('level', { n: `${lvl}/${u.levels}` })}</div>
          ${cost === null ? `<button disabled>${t('max')}</button>` : `<button class="primary" data-a="upgrade" data-v="${u.id}" ${s.gold < cost ? 'disabled' : ''}>${t('buy')} ${icon('coin')}${fmt(cost)}</button>`}</div>`
      }).join('')
    }
    return `<div class="backdrop"><div class="modal" style="width:min(720px,100%)">
      <header><h2>${icon('cart')} ${t('upgrades')}</h2><div class="chip" id="gold">${icon('coin')}<span>${fmt(s.gold)}</span></div><button class="round" data-a="close" id="btn-close">${icon('close')}</button></header>
      <div class="tabs">
        <button class="${tab === 'parts' ? 'on' : ''}" data-a="tab" data-v="parts">${t('tab_parts')}</button>
        <button class="${tab === 'upgrades' ? 'on' : ''}" data-a="tab" data-v="upgrades">${t('tab_upgrades')}</button>
      </div>
      <div class="body"><div class="grid">${cards}</div></div>
    </div></div>`
  }

  private settingsHtml() {
    const st = this.s.settings
    const tog = (k: 'music' | 'sfx' | 'vibration') => `<div class="setrow"><span class="nm">${t(k)}</span><div class="seg-ctl">
      <button class="${st[k] ? 'on' : ''}" data-a="set" data-v="${k}:1">${t('on')}</button><button class="${!st[k] ? 'on' : ''}" data-a="set" data-v="${k}:0">${t('off')}</button></div></div>`
    const gfx = (['low', 'medium', 'high', 'auto'] as const).map((g) => `<button class="${st.graphics === g ? 'on' : ''}" data-a="gfx" data-v="${g}">${t('g_' + g)}</button>`).join('')
    const langs = LANGUAGES.map((l) => `<option value="${l.code}" ${l.code === lang ? 'selected' : ''}>${l.name}</option>`).join('')
    return `<div class="backdrop"><div class="modal">
      <header><h2>${icon('gear')} ${t('settings')}</h2><button class="round" data-a="close">${icon('close')}</button></header>
      <div class="body">
        ${tog('music')}${tog('sfx')}${tog('vibration')}
        ${LANGUAGES.length > 1 ? `<div class="setrow"><span class="nm">${icon('gear')} ${t('language')}</span><select data-c="lang">${langs}</select></div>` : ''}
        <div class="setrow"><span class="nm">${t('graphics')}</span><div class="seg-ctl">${gfx}</div></div>
      </div></div></div>`
  }

  private animalsHtml() {
    const phase2: string[] = []
    const cards = ANIMAL_ORDER.map((a) => {
      const has = this.s.animals.includes(a)
      return `<div class="card ${has ? '' : 'locked'}">
        ${has ? `<div class="animal-badge" style="background:${animalColor[a]};width:54px;height:54px">${icon('paw')}</div>` : `<div class="sil">?</div>`}
        <h3>${has ? t('a_' + a) : '???'}</h3><p>${has ? t('ad_' + a) : t('locked_harbor', { w: 1 })}</p>
        <div class="stats">${t('arrival', { n: ANIMALS[a].arrivalBonus })}</div></div>`
    }).join('') + phase2.map(() => `<div class="card locked"><div class="sil">?</div><h3>???</h3><p>${t('coming_soon')}</p></div>`).join('')
    return `<div class="backdrop"><div class="modal">
      <header><h2>${icon('paw')} ${t('animals')}</h2><div class="chip small">${icon('heart')} ${t('rescued')}: ${fmt(this.s.rescued)}</div><button class="round" data-a="close">${icon('close')}</button></header>
      <div class="body"><div class="album">${cards}</div></div></div></div>`
  }

  private pauseHtml() {
    return `<div class="backdrop"><div class="modal" style="width:min(360px,100%)">
      <header><h2>${icon('pause')} ${t('pause')}</h2></header>
      <footer style="flex-direction:column">
        <button class="primary big" data-a="resume">${icon('play')} ${t('resume')}</button>
        <button data-a="settings">${icon('gear')} ${t('settings')}</button>
        <button class="red" data-a="quit-ride">${t('quit_ride')}</button>
      </footer></div></div>`
  }

  /** What it costs to build a design now, or why it can't be built. */
  private designQuote(bp: Blueprint): { cost: number; reason: string } {
    const rules = this.game.editorRules()
    const [W, L, H] = rules.dims
    if (bp.blocks.some((b) => b[0] >= W || b[2] >= L || b[1] >= H)) return { cost: 0, reason: t('needs_shipyard') }
    let cost = 0
    for (const [id, n] of Object.entries(countByType(bp))) {
      const bid = id as BlockId
      if (!canUse(this.s, bid)) return { cost: 0, reason: `${icon('lock')} ${t('b_' + bid)}` }
      if (n! > BLOCKS[bid].maxPerBoat) return { cost: 0, reason: t('part_limit', { n: BLOCKS[bid].maxPerBoat }) }
      cost += Math.max(0, n! - owned(this.s, bid)) * BLOCKS[bid].price
    }
    if (cost > this.s.gold) return { cost, reason: t('not_enough') }
    return { cost, reason: '' }
  }

  private templatesHtml() {
    const tpl = TEMPLATES.map((tp) => {
      const q = this.designQuote(centerOn(tp.make(), this.game.editorRules().dims))
      return `<div class="slotrow"><span class="nm">${t('t_' + tp.id)}<span class="sub">${tp.make().blocks.length} ${t('tab_blocks')}</span></span>
        ${q.reason ? `<span class="lockmsg" style="color:var(--red);font-size:12px">${q.reason}</span>` : ''}
        <button class="primary" data-a="tpl" data-v="${tp.id}" ${q.reason ? 'disabled' : ''}>${q.cost > 0 ? `${icon('cart')} ${icon('coin')}${fmt(q.cost)}` : t('load_slot')}</button></div>`
    }).join('')
    const slots = this.s.slots.map((sl, i) => {
      const q = sl ? this.designQuote(sl) : null
      const fits = !!q && !q.reason
      return `<div class="slotrow"><span class="nm">${i + 1}. ${sl ? `${sl.blocks.length} ${t('tab_blocks')}` : t('empty_slot')}</span>
        <button class="blue" data-a="slot-save" data-v="${i}">${icon('save')}</button>
        <button class="primary" data-a="slot-load" data-v="${i}" ${sl && fits ? '' : 'disabled'}>${t('load_slot')}</button></div>`
    }).join('')
    return `<div class="backdrop"><div class="modal">
      <header><h2>${icon('folder')} ${t('templates')}</h2><button class="round" data-a="close">${icon('close')}</button></header>
      <div class="body">${tpl}<h4>${t('slots')}</h4>${slots}
        <div class="slotrow"><span class="nm">${icon('trash')}</span><button class="red" data-a="clear-boat">${t('erase')}</button></div>
      </div></div></div>`
  }

  private colorsHtml() {
    const ed = this.game.editor!
    const sw = COLORS.map((c, i) => i >= FIRST_SPECIAL_COLOR && !this.s.specialColors.includes(i) ? '' : `<button class="${ed.color === i ? 'sel' : ''}" data-a="color" data-v="${i}" style="background:${c < 0 ? 'conic-gradient(#c98a4b 0 25%, #9aa3ad 0 50%, #f4f1e6 0 75%, #3d4450 0)' : hex(c)}" aria-label="color ${i}"></button>`).join('')
    return `<div class="backdrop"><div class="modal" style="width:min(420px,100%)">
      <header><h2>${icon('palette')} ${t('paint')}</h2><button class="round" data-a="close">${icon('close')}</button></header>
      <div class="body"><div class="palette">${sw}</div></div>
      <footer><button class="${ed.tool === 'paint' ? 'on' : ''}" data-a="paintmode">${icon('palette')} ${t('paint')}</button></footer></div></div>`
  }

  // ================================================================ actions
  private async action(a: string, v?: string) {
    const g = this.game
    const s = this.s
    switch (a) {
      case 'go':
        if (s.tutorial === 0) this.setTutorial(1)
        g.quickStart()
        break
      case 'passengers': g.openBoarding(); break
      case 'pick': {
        telemetry.send('menu_pick', { choice: v === 'go' ? 'adventure' : 'endless' })
        // chosen half grows to full screen, then the ride starts
        const split = document.getElementById('split')
        const chosen = document.querySelector(`.half[data-v="${v}"]`)
        if (!split || !chosen || split.classList.contains('picking')) break
        split.classList.add('picking')
        chosen.classList.add('grow')
        this.layer.classList.add('picking')
        setTimeout(() => { this.layer.classList.remove('picking'); this.action(v!) }, 260)
        break
      }
      case 'endless': g.startEndless(); break
      case 'result-again': {
        telemetry.send('result_action', { action: 'again', reason: g.result?.reason ?? '' })
        g.finalizeResult()
        if (s.tutorial === 1) this.setTutorial(2)
        g.clearRide()
        g.quickStart()
        break
      }
      case 'result-build': {
        // Wrecked → build a better raft: the core loop, one tap from the result screen.
        telemetry.send('result_action', { action: 'build', reason: g.result?.reason ?? '' })
        g.finalizeResult()
        g.enterDock()
        this.enterUpgradeBuild()
        break
      }
      case 'build':
        if (this.needsUpgrade()) { this.enterUpgradeBuild(); break }
        if (s.tutorial === 2) this.setTutorial(3)
        g.enterBuild()
        break
      case 'locked': this.shopTab = 'parts'; this.openModal('shop'); break
      case 'shop':
        this.openModal('shop')
        break
      case 'animals': this.openModal('animals'); break
      case 'worlds':
        this.ackNewWorld()
        if (s.worldSwitchHint) { s.worldSwitchHint = 0; persist(s) }
        this.openModal('worlds')
        break
      case 'meta': this.openModal('meta'); break
      case 'meta-tab': this.metaTab = v as 'daily'; this.rankCache = null; this.openModal('meta'); break
      case 'rank-board': this.rankBoard = v as 'endless_distance'; this.openModal('meta'); break
      case 'rank-popup': platform.showLeaderboardPopup(v!); break
      case 'claim-daily': {
        const id = await meta.claimDaily(s)
        if (id) telemetry.send('daily_claimed', { reward: id })
        if (id) { audio.play('chest'); this.toast(t('claimed'), 'gold') }
        this.openModal('meta')
        break
      }
      case 'claim-task':
        if (await meta.claimTask(s, v!)) {
          telemetry.send('task_claimed', { id: v! })
          audio.play('coin')
          this.toast(t('claimed'), 'gold')
        }
        this.openModal('meta')
        break
      case 'pick-world': {
        const w = Number(v)
        if (this.screen === 'harbor') { g.leaveHarbor(w); break }
        if (w !== g.world) g.setWorld(w)
        g.enterDock()
        break
      }
      case 'harbor-next': g.leaveHarbor(Number(v)); break
      case 'settings': this.openModal('settings'); break
      case 'close':
        if (this.modal === 'settings' && this.screen === 'ride') this.openModal('pause')
        else this.closeModal()
        if (this.screen === 'dock') this.show('dock')
        if (this.screen === 'build') this.show('build')
        break
      case 'tab': this.shopTab = v as typeof this.shopTab; this.openModal('shop'); break
      case 'buy':
      case 'buy5': {
        const id = v as BlockId
        if (buyBlock(s, id, a === 'buy5' ? 5 : 1)) {
          persist(s)
        } else this.toast(t('not_enough'))
        this.openModal('shop')
        this.refreshGold()
        break
      }
      case 'unlock':
        if (unlockPart(s, v as BlockId)) { persist(s); this.toast(t('unlocked', { x: t('b_' + v) })) }
        this.openModal('shop')
        break
      case 'upgrade':
        if (buyUpgrade(s, v as 'shipyard')) {
          persist(s)
          g.rebuildDockBoat()
          if (g.editor) g.editor.setRules(g.editorRules())
        }
        this.openModal('shop')
        break
      case 'crate': {
        const ok = await platform.rewarded('captain_crate')
        platform.track('rewarded', { placement: 'captain_crate', result: ok ? 'granted' : 'failed' })
        if (ok) {
          const f: Find = { gold: 0, blocks: blockPack(s, 5), parts: [] }
          applyFind(s, f)
          s.crateReadyAt = Date.now() + CAPTAIN_CRATE_COOLDOWN_MS
          persist(s)
          this.toast(Object.entries(f.blocks).map(([id, n]) => `${n}× ${t('b_' + id)}`).join(', '))
        } else this.toast(t('ad_failed'))
        this.updateCrate()
        break
      }
      // ---------------- build
      case 'sel':
        if (g.editor) {
          g.editor.selected = v as BlockId
          g.editor.tool = 'place'
          this.show('build')
          if (owned(s, v as BlockId) - (countByType(g.editor.bp)[v as BlockId] ?? 0) <= 0 && s.gold < BLOCKS[v as BlockId].price) this.toast(t('none_left'))
        }
        break
      case 'tool':
        if (g.editor) { g.editor.tool = g.editor.tool === v ? 'place' : (v as 'erase'); this.show('build') }
        break
      case 'rotate': if (g.editor) { g.editor.rotation = (g.editor.rotation + 1) % 4; this.toast(`${t('rotate')} ${g.editor.rotation * 90}°`) } break
      case 'mirror': if (g.editor) { g.editor.mirror = !g.editor.mirror; this.show('build') } break
      case 'undo': g.editor?.undo(); break
      case 'colors': this.openModal('colors'); break
      case 'more': this.toolsOpen = !this.toolsOpen; this.show('build'); break
      case 'color': if (g.editor) { g.editor.color = Number(v); this.openModal('colors') } break
      case 'paintmode': if (g.editor) { g.editor.tool = g.editor.tool === 'paint' ? 'place' : 'paint'; this.closeModal(); this.show('build') } break
      case 'templates': this.openModal('templates'); break
      case 'tpl': {
        const tp = TEMPLATES.find((x) => x.id === v)!
        const bp = centerOn(tp.make(), g.editorRules().dims)
        if (this.designQuote(bp).reason || !g.editor) break
        telemetry.send('design_loaded', { id: tp.id, cost: this.designQuote(bp).cost })
        for (const [id, n] of Object.entries(countByType(bp))) {
          const missing = n! - owned(s, id as BlockId)
          if (missing > 0) buyBlock(s, id as BlockId, missing)
        }
        persist(s)
        g.editor.load(bp)
        this.closeModal()
        this.updateBuild()
        break
      }
      case 'slot-save': if (g.editor) { s.slots[Number(v)] = cloneBp(g.editor.bp); persist(s); this.openModal('templates') } break
      case 'slot-load': {
        const sl = s.slots[Number(v)]
        if (!sl || !g.editor || this.designQuote(sl).reason) break
        for (const [id, n] of Object.entries(countByType(sl))) {
          const missing = n! - owned(s, id as BlockId)
          if (missing > 0) buyBlock(s, id as BlockId, missing)
        }
        persist(s)
        g.editor.load(sl)
        this.closeModal()
        this.updateBuild()
        break
      }
      case 'clear-boat': g.editor?.clear(); this.closeModal(); break
      case 'test': g.startTest(); break
      case 'endtest': g.endTest(); break
      case 'build-done': g.commitBuild(); g.enterDock(); break
      case 'build-go': g.commitBuild(); g.rebuildDockBoat(); g.openBoarding(); break
      // ---------------- boarding
      case 'pplus': {
        const cap = g.capacity().total
        if (g.passengerList().length < cap) g.passengers[v as AnimalId] = (g.passengers[v as AnimalId] ?? 0) + 1
        this.updateBoard()
        break
      }
      case 'pminus': g.passengers[v as AnimalId] = Math.max(0, (g.passengers[v as AnimalId] ?? 0) - 1); this.updateBoard(); break
      case 'board-back': g.enterDock(); break
      case 'start-ride': g.startRide(); break
      // ---------------- ride
      case 'boost': g.boostQueued = true; break
      case 'pause': this.setPaused(true); break
      case 'resume': this.setPaused(false); break
      case 'quit-ride': this.setPaused(false); g.endRide('quit'); break
      // ---------------- result
      case 'ad-x2': {
        telemetry.send('ad_click', { placement: 'gold_x2' })
        if (this.resultBusy || !g.result) break
        this.resultBusy = true
        const ok = await platform.rewarded('gold_x2')
        platform.track('rewarded', { placement: 'gold_x2', result: ok ? 'granted' : 'failed' })
        this.resultBusy = false
        if (ok && g.result) { g.doubleResult(); this.show('result') } else this.toast(t('ad_failed'))
        break
      }
      case 'ad-repair': {
        telemetry.send('ad_click', { placement: 'repair_continue' })
        if (this.resultBusy) break
        this.resultBusy = true
        const ok = await platform.rewarded('repair_continue')
        platform.track('rewarded', { placement: 'repair_continue', result: ok ? 'granted' : 'failed' })
        this.resultBusy = false
        if (ok) g.repairAndContinue()
        else this.toast(t('ad_failed'))
        break
      }
      case 'result-continue': {
        telemetry.send('result_action', { action: g.result?.reason === 'finish' && !g.result.endless ? 'harbor' : 'dock', reason: g.result?.reason ?? '' })
        const finished = g.result?.reason === 'finish' && !g.result.endless
        g.finalizeResult()
        if (s.tutorial === 1) this.setTutorial(2)
        if (finished) g.goToHarbor()
        else {
          this.resultInterstitial()
          g.enterDock()
        }
        break
      }
      // ---------------- harbor
      case 'open-chest':
        this.harborFind = g.openChest()
        this.layer.innerHTML = this.harborHtml()
        break
      case 'ad-chest': {
        const ok = await platform.rewarded('chest_bonus')
        platform.track('rewarded', { placement: 'chest_bonus', result: ok ? 'granted' : 'failed' })
        if (ok) { this.harborBonus = g.bonusFind(); this.layer.innerHTML = this.harborHtml() } else this.toast(t('ad_failed'))
        break
      }
      case 'harbor-continue': g.leaveHarbor(); break
      // ---------------- settings
      case 'set': {
        const [k, val] = v!.split(':') as ['music' | 'sfx' | 'vibration', string]
        telemetry.send('settings_changed', { setting: k, value: val === '1' })
        s.settings[k] = val === '1'
        audio.musicOn = s.settings.music
        audio.sfxOn = s.settings.sfx
        audio.applyMute()
        persist(s)
        this.openModal('settings')
        break
      }
      case 'mute': {
        const on = !(s.settings.music || s.settings.sfx)
        telemetry.send('settings_changed', { setting: 'mute', value: !on })
        s.settings.music = s.settings.sfx = on
        audio.musicOn = audio.sfxOn = on
        audio.applyMute()
        persist(s)
        const b = document.getElementById('btn-mute')
        if (b) b.innerHTML = icon(on ? 'speaker' : 'speaker_off')
        break
      }
      case 'gfx':
        telemetry.send('settings_changed', { setting: 'graphics', value: v! })
        s.settings.graphics = v as 'auto'
        g.stage.setMode(s.settings.graphics)
        persist(s)
        this.openModal('settings')
        break
      case 'lang':
        s.settings.language = v!
        setLanguage(v!)
        persist(s)
        this.show(this.screen)
        this.openModal('settings')
        break
    }
  }

  setPaused(p: boolean) {
    if (p) telemetry.send('pause', { where: this.screen })
    this.game.userPaused = p
    audio.setPaused(p, 'menu')
    if (p) { this.openModal('pause'); platform.message('level_paused', 1) }
    else { this.closeModal(); platform.message('level_resumed', 1) }
  }

  onKey(e: KeyboardEvent) {
    const k = e.key.toLowerCase()
    const g = this.game
    if (k === 'escape') {
      // Esc is reserved by Playgama; on YouTube dialogs must close with it
      if (platform.isYouTube && this.modal) {
        if (this.modal === 'pause') this.setPaused(false)
        else this.closeModal()
      }
      return
    }
    if (this.modal) return
    if (this.screen === 'ride') {
      if (k === ' ') { g.boostQueued = true; e.preventDefault() }
      if (k === 'p') this.setPaused(true)
    } else if (this.screen === 'build' && g.editor) {
      if (k === 'x') this.action('tool', 'erase')
      else if (k === 'r') this.action('rotate')
      else if (k === 'm') this.action('mirror')
      else if (k === 'q') g.rotateCam(0.15)
      else if (k === 'e') g.rotateCam(-0.15)
      else if (k === '+' || k === '=') g.zoom(0.9)
      else if (k === '-') g.zoom(1.1)
      else if (k === 'z' && (e.ctrlKey || e.metaKey)) { g.editor.undo(); e.preventDefault() }
      else if (k === ' ') { e.preventDefault(); this.action('build-go') }
    } else if (this.screen === 'dock' && k === ' ') {
      e.preventDefault()
      this.action('go')
    } else if (this.screen === 'board' && (k === ' ' || k === 'enter')) {
      e.preventDefault()
      this.action('start-ride')
    }
  }

  /** Build mode after a wreck: tutorial "place 3 blocks", with the gifted stone already in hand. */
  private enterUpgradeBuild() {
    if (this.s.tutorial < 4) { this.setTutorial(2); this.setTutorial(3) }
    this.tutPlaced = 0
    this.game.enterBuild()
    const ed = this.game.editor
    if (ed && this.s.tutorial === 3 && owned(this.s, 'stone') - (countByType(ed.bp).stone ?? 0) > 0) {
      ed.selected = 'stone'
      ed.tool = 'place'
      this.show('build')
    }
  }

  /** Big banner over the wreck before the result screen: what happened and what to do about it. */
  showWreck(reason: 'destroyed' | 'sunk' | 'stuck') {
    const titleKey = { destroyed: 'result_destroyed', sunk: 'result_sunk', stuck: 'result_stuck' }[reason]
    const el = document.createElement('div')
    el.className = 'wreck'
    el.innerHTML = `<b>${t(titleKey)}</b><span>${t('tip_' + reason)}</span>`
    this.layer.appendChild(el) // replaced together with the ride HUD when the result screen opens
  }

  /**
   * Interstitial only when the player goes back to the dock (a real pause), never in the
   * core loop (ride again / upgrade raft), not in the first rides and not on every return. How often is up to
   * the Bridge (minimum delay between interstitials), the game keeps no timer of its own.
   */
  private resultInterstitial() {
    // placement, not a timer: none in the first 5 rides, then only every 3rd trip back to the dock
    const r = this.s.rides
    if (r > 5 && r % 3 === 0) platform.interstitial('after_result')
  }

  // ================================================================ tutorial
  setTutorial(step: number) {
    if (this.s.tutorial >= step) return
    this.s.tutorial = step
    platform.track('tutorial_step', { step })
    persist(this.s)
    this.updateHand()
  }

  /** Pointing hand for tutorial steps 0 and 2. */
  private updateHand() {
    document.getElementById('worldhint')?.classList.toggle('hidden', !!this.modal)
    let target: Element | null = null
    const tut = this.s.tutorial
    if (tut === 0 && this.screen === 'dock' && !this.modal) target = document.getElementById('btn-go')
    else if (this.screen === 'dock' && !this.modal && this.worldHint()) target = document.getElementById('btn-worlds')
    else if (this.screen === 'dock' && !this.modal && this.newWorld) target = document.getElementById('btn-newworld')
    else if (tut === 0 && this.screen === 'board') target = document.getElementById('btn-start')
    else if (this.screen === 'dock' && !this.modal && this.needsUpgrade()) target = document.getElementById('btn-upgradecall') ?? document.getElementById('btn-build')
    else if ((tut === 2 || tut === 3) && this.screen === 'dock' && !this.modal) target = document.getElementById('btn-build')
    else if (this.pointSail && this.screen === 'build' && !this.modal) target = document.getElementById('btn-build-go')
    if (!target) { this.hand.style.display = 'none'; return }
    const r = target.getBoundingClientRect()
    if (!r.width) { this.hand.style.display = 'none'; return }
    this.hand.style.display = 'block'
    this.hand.style.left = `${r.left + r.width * (target.id === 'btn-newworld' || target.id === 'btn-upgradecall' ? 0.88 : 0.55)}px`
    this.hand.style.top = `${r.top + r.height * 0.45}px`
  }

  // ================================================================ toasts
  private lastToast: HTMLElement | null = null
  private lastToastAt = 0
  private lastToastTimer = 0

  /** Messages that arrive together (within 0.6 s) share one bubble, one line each. */
  toast(msg: string, cls = '', html = false) {
    const line = document.createElement('span')
    line.className = 'line ' + cls
    if (html) line.innerHTML = msg
    else line.textContent = msg
    const now = performance.now()
    const last = this.lastToast
    if (last && last.isConnected && now - this.lastToastAt < 600 && last.childElementCount < 4) {
      last.append(line)
      if (!last.classList.contains(cls || 'plain')) last.className = 'toast mixed'
      last.style.animation = 'none'; void last.offsetWidth; last.style.animation = ''
      clearTimeout(this.lastToastTimer)
      this.lastToastTimer = window.setTimeout(() => last.remove(), 2300)
      this.lastToastAt = now
      return
    }
    const el = document.createElement('div')
    el.className = 'toast ' + (cls || 'plain')
    el.append(line)
    this.toasts.append(el)
    this.lastToast = el
    this.lastToastAt = now
    this.lastToastTimer = window.setTimeout(() => el.remove(), 2300)
    while (this.toasts.children.length > 2) this.toasts.firstElementChild!.remove()
  }

  toastGold(n: number) {
    this.toast(`${icon('coin')} +${fmt(n)}`, 'gold', true)
  }
}

export { plateDims }

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
}
