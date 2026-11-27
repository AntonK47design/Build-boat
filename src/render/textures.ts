import * as THREE from 'three'

export function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function canvas(size: number) {
  const c = document.createElement('canvas')
  c.width = c.height = size
  return [c, c.getContext('2d')!] as const
}

function toTex(c: HTMLCanvasElement) {
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.anisotropy = 4
  return t
}

/** Greyscale detail textures; the block colour comes from instance colour. */
export function makeTextures() {
  const r = rng(7)
  // wood grain
  const [wc, w] = canvas(128)
  w.fillStyle = '#e6e6e6'
  w.fillRect(0, 0, 128, 128)
  for (let i = 0; i < 26; i++) {
    const y = r() * 128
    w.strokeStyle = `rgba(90,70,50,${0.12 + r() * 0.16})`
    w.lineWidth = 1 + r() * 2.5
    w.beginPath()
    w.moveTo(0, y)
    for (let x = 0; x <= 128; x += 16) w.lineTo(x, y + Math.sin(x * 0.05 + i) * 3)
    w.stroke()
  }
  w.strokeStyle = 'rgba(60,40,25,0.35)'
  w.lineWidth = 3
  w.strokeRect(1.5, 1.5, 125, 125)
  // stone speckles
  const [sc, s] = canvas(128)
  s.fillStyle = '#e2e2e2'
  s.fillRect(0, 0, 128, 128)
  for (let i = 0; i < 160; i++) {
    s.fillStyle = `rgba(${r() < 0.5 ? '60,60,70' : '255,255,255'},${0.08 + r() * 0.2})`
    const rad = 1 + r() * 5
    s.beginPath()
    s.arc(r() * 128, r() * 128, rad, 0, Math.PI * 2)
    s.fill()
  }
  // foam: soft bubbles
  const [fc, f] = canvas(128)
  f.fillStyle = '#f0f0f0'
  f.fillRect(0, 0, 128, 128)
  for (let i = 0; i < 70; i++) {
    f.strokeStyle = `rgba(150,150,150,${0.1 + r() * 0.2})`
    f.beginPath()
    f.arc(r() * 128, r() * 128, 2 + r() * 6, 0, Math.PI * 2)
    f.stroke()
  }
  // rubber: diagonal ribs
  const [rc, rb] = canvas(64)
  rb.fillStyle = '#dcdcdc'
  rb.fillRect(0, 0, 64, 64)
  rb.strokeStyle = 'rgba(0,0,0,0.18)'
  rb.lineWidth = 4
  for (let i = -64; i < 128; i += 16) {
    rb.beginPath()
    rb.moveTo(i, 0)
    rb.lineTo(i + 64, 64)
    rb.stroke()
  }
  // plain
  const [pc, p] = canvas(16)
  p.fillStyle = '#ffffff'
  p.fillRect(0, 0, 16, 16)
  // metal: brushed lines + rivets
  const [mc, mt] = canvas(128)
  mt.fillStyle = '#e8e8e8'
  mt.fillRect(0, 0, 128, 128)
  for (let i = 0; i < 60; i++) {
    mt.strokeStyle = `rgba(${r() < 0.5 ? '255,255,255' : '90,90,100'},${0.08 + r() * 0.12})`
    const y = r() * 128
    mt.beginPath(); mt.moveTo(0, y); mt.lineTo(128, y + (r() - 0.5) * 4); mt.stroke()
  }
  mt.fillStyle = 'rgba(60,60,70,0.45)'
  for (const [x, y] of [[12, 12], [116, 12], [12, 116], [116, 116]]) { mt.beginPath(); mt.arc(x, y, 5, 0, Math.PI * 2); mt.fill() }
  mt.strokeStyle = 'rgba(60,60,70,0.35)'; mt.lineWidth = 3; mt.strokeRect(1.5, 1.5, 125, 125)
  return { wood: toTex(wc), stone: toTex(sc), foam: toTex(fc), rubber: toTex(rc), metal: toTex(mc), plain: toTex(pc) }
}

export function numberPlate(text: string, bg = '#ffffff', fg = '#1d3557') {
  const c = document.createElement('canvas')
  c.width = 128
  c.height = 64
  const g = c.getContext('2d')!
  g.fillStyle = bg
  g.beginPath()
  g.roundRect(2, 2, 124, 60, 14)
  g.fill()
  g.fillStyle = fg
  g.font = 'bold 44px system-ui, sans-serif'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillText(text, 64, 35)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}
