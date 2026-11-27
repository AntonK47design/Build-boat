import * as THREE from 'three'

export type Quality = 'low' | 'medium' | 'high'

export class Stage {
  renderer: THREE.WebGLRenderer
  scene = new THREE.Scene()
  camera: THREE.PerspectiveCamera
  sun: THREE.DirectionalLight
  quality: Quality = 'high'
  auto = true
  private fpsAcc = 0
  private fpsFrames = 0

  constructor(public canvas: HTMLCanvasElement, sky: number, fog: number) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.0
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap
    this.camera = new THREE.PerspectiveCamera(55, 1, 0.3, 260)
    this.scene.background = new THREE.Color(sky)
    this.scene.fog = new THREE.Fog(fog, 70, 190)
    this.scene.add(new THREE.HemisphereLight(0xdff4ff, 0x6c8a4a, 1.6))
    this.sun = new THREE.DirectionalLight(0xfff1d6, 2.2)
    this.sun.castShadow = true
    this.sun.shadow.mapSize.set(1024, 1024)
    const sc = this.sun.shadow.camera
    sc.left = sc.bottom = -14
    sc.right = sc.top = 14
    sc.near = 1
    sc.far = 80
    this.sun.shadow.bias = -0.0015
    this.scene.add(this.sun, this.sun.target)
    this.resize()
    window.addEventListener('resize', () => this.resize())
    this.setQuality('high')
  }

  /** Keep the shadow camera centred on the action. */
  follow(p: THREE.Vector3) {
    this.sun.position.set(p.x + 18, p.y + 30, p.z + 8)
    this.sun.target.position.copy(p)
  }

  setQuality(q: Quality) {
    this.quality = q
    const dpr = Math.min(window.devicePixelRatio || 1, q === 'high' ? 2 : q === 'medium' ? 1.5 : 1)
    this.renderer.setPixelRatio(dpr)
    this.renderer.shadowMap.enabled = q !== 'low'
    this.sun.castShadow = q !== 'low'
    this.resize()
  }

  setMode(mode: 'low' | 'medium' | 'high' | 'auto') {
    this.auto = mode === 'auto'
    this.setQuality(mode === 'auto' ? 'high' : mode)
  }

  /** Auto mode lowers resolution / effects when fps drop below 30. */
  trackFps(dt: number) {
    if (!this.auto) return
    this.fpsAcc += dt
    this.fpsFrames++
    if (this.fpsAcc > 3) {
      const fps = this.fpsFrames / this.fpsAcc
      this.fpsAcc = 0
      this.fpsFrames = 0
      if (fps < 30 && this.quality !== 'low') this.setQuality(this.quality === 'high' ? 'medium' : 'low')
    }
  }

  get aspect() { return this.camera.aspect }

  resize() {
    const w = window.innerWidth, h = window.innerHeight
    this.renderer.setSize(w, h, false)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
  }

  render() {
    this.renderer.render(this.scene, this.camera)
  }
}

interface P { pos: THREE.Vector3; vel: THREE.Vector3; life: number; max: number; size: number; spin: number; gravity: number }

/** Pooled cube particles: splinters, splashes, confetti. */
export class Particles {
  mesh: THREE.InstancedMesh
  private ps: P[] = []
  private m = new THREE.Matrix4()
  private q = new THREE.Quaternion()
  private s = new THREE.Vector3()
  private c = new THREE.Color()
  private next = 0

  constructor(scene: THREE.Scene, private max = 400) {
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ color: 0xffffff }), max)
    this.mesh.frustumCulled = false
    for (let i = 0; i < max; i++) {
      this.ps.push({ pos: new THREE.Vector3(), vel: new THREE.Vector3(), life: 0, max: 1, size: 0, spin: 0, gravity: 9.8 })
      this.mesh.setColorAt(i, this.c.set(0xffffff))
      this.m.makeScale(0, 0, 0)
      this.mesh.setMatrixAt(i, this.m)
    }
    scene.add(this.mesh)
  }

  emit(at: THREE.Vector3, n: number, color: number | number[], opts: { speed?: number; up?: number; size?: number; life?: number; gravity?: number } = {}) {
    for (let k = 0; k < n; k++) {
      const i = this.next
      this.next = (this.next + 1) % this.max
      const p = this.ps[i]
      p.pos.copy(at)
      const sp = opts.speed ?? 3
      p.vel.set((Math.random() - 0.5) * sp, (opts.up ?? 3) * (0.5 + Math.random()), (Math.random() - 0.5) * sp)
      p.max = p.life = (opts.life ?? 0.9) * (0.7 + Math.random() * 0.6)
      p.size = (opts.size ?? 0.18) * (0.6 + Math.random() * 0.8)
      p.spin = Math.random() * 10
      p.gravity = opts.gravity ?? 9.8
      const col = Array.isArray(color) ? color[Math.floor(Math.random() * color.length)] : color
      this.mesh.setColorAt(i, this.c.set(col))
    }
    this.mesh.instanceColor!.needsUpdate = true
  }

  update(dt: number) {
    for (let i = 0; i < this.max; i++) {
      const p = this.ps[i]
      if (p.life <= 0) continue
      p.life -= dt
      p.vel.y -= p.gravity * dt
      p.pos.addScaledVector(p.vel, dt)
      p.spin += dt * 6
      const k = Math.max(0, p.life / p.max)
      this.s.setScalar(p.size * (p.life > 0 ? Math.min(1, k * 2) : 0))
      this.q.setFromEuler(new THREE.Euler(p.spin, p.spin * 0.7, 0))
      this.m.compose(p.pos, this.q, this.s)
      this.mesh.setMatrixAt(i, this.m)
    }
    this.mesh.instanceMatrix.needsUpdate = true
  }
}
