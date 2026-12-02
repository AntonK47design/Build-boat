import * as THREE from 'three'
import type { River } from '../world/river'
import { rng } from './textures'

/** Gradient sky dome with sun, drifting clouds and a ring of mountains. */
export class Environment {
  group = new THREE.Group()
  private dome: THREE.Mesh
  private clouds: THREE.InstancedMesh
  private cloudData: { p: THREE.Vector3; s: number; v: number }[] = []
  private m = new THREE.Matrix4()

  constructor(river: River, scene: THREE.Scene) {
    const pal = river.spec.palette
    const r = rng(500 + river.spec.id)
    const top = new THREE.Color(pal.sky).offsetHSL(0.02, 0.15, -0.18)
    const horizon = new THREE.Color(pal.fog)
    this.dome = new THREE.Mesh(
      new THREE.SphereGeometry(240, 24, 12),
      new THREE.ShaderMaterial({
        side: THREE.BackSide, depthWrite: false, fog: false,
        uniforms: { uTop: { value: top }, uHorizon: { value: horizon }, uSun: { value: new THREE.Vector3(0.45, 0.55, -0.7).normalize() } },
        vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: `uniform vec3 uTop; uniform vec3 uHorizon; uniform vec3 uSun; varying vec3 vDir;
          void main(){
            float h = clamp(vDir.y, 0.0, 1.0);
            vec3 c = mix(uHorizon, uTop, pow(h, 0.55));
            float d = max(dot(normalize(vDir), uSun), 0.0);
            c += vec3(1.0, 0.92, 0.7) * (pow(d, 900.0) * 1.5 + pow(d, 12.0) * 0.25);
            gl_FragColor = vec4(c, 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      }),
    )
    this.dome.frustumCulled = false
    this.dome.renderOrder = -10
    // clouds: clusters of flattened puffs
    const puffs: THREE.BufferGeometry[] = []
    for (let i = 0; i < 5; i++) {
      const g = new THREE.IcosahedronGeometry(1, 0)
      g.scale(1.4, 0.7, 1)
      g.translate((i - 2) * 1.3, Math.sin(i) * 0.3, (r() - 0.5) * 1.2)
      puffs.push(g.toNonIndexed())
    }
    const cg = mergeSimple(puffs)
    river.scatter(600 + river.spec.id, 1 / 20, (rr, s0, s1) => {
      const s = s0 + rr() * (s1 - s0)
      const p = river.point(s, (rr() - 0.5) * 220, 45 + rr() * 35)
      this.cloudData.push({ p, s: 4 + rr() * 6, v: 0.6 + rr() * 1.2 })
    })
    const n = Math.max(1, this.cloudData.length)
    this.clouds = new THREE.InstancedMesh(cg, new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x9aa4b0, flatShading: true, fog: false }), n)
    this.clouds.count = this.cloudData.length
    this.clouds.frustumCulled = false
    // mountains along both sides
    const mg = new THREE.ConeGeometry(1, 1, 6)
    mg.translate(0, 0.5, 0)
    const capG = new THREE.ConeGeometry(1, 1, 6)
    capG.translate(0, 0.5, 0)
    const full = river.vMin <= river.sMin && river.vMax >= river.sMax
    const m0 = full ? river.sMin - 100 : river.sMin - 100 + Math.floor((river.vMin - river.sMin) / 22) * 22
    const m1 = full ? river.sMax + 100 : river.vMax + 100
    const count = Math.floor((m1 - m0) / 22 + 2) * 2
    const mtn = new THREE.InstancedMesh(mg, new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true }), count)
    const caps = new THREE.InstancedMesh(capG, new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true }), count)
    const tc = new THREE.Color()
    const q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3()
    let i = 0
    for (let s = m0; s < m1 && i < count - 1; s += 22) {
      const sm = river.sample(s)
      const r = rng(900 + river.spec.id * 31 + Math.round(s / 22) * 7919)
      for (const side of [-1, 1]) {
        const d = sm.w / 2 + 60 + r() * 40
        river.point(s, side * d, -2, p)
        const h = 25 + r() * 35, w = 22 + r() * 18
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), r() * 6)
        sc.set(w, h, w)
        mtn.setMatrixAt(i, this.m.compose(p, q, sc))
        const th = river.themeAt(s)
        mtn.setColorAt(i, tc.set(th.palette.grass).lerp(new THREE.Color(th.palette.fog), 0.35))
        // snow / glowing tip on the upper third
        const capH = h * 0.32
        sc.set(w * 0.33, capH, w * 0.33)
        caps.setMatrixAt(i, this.m.compose(p.clone().add(new THREE.Vector3(0, h - capH, 0)), q, sc))
        caps.setColorAt(i, tc.set(th.heat ? 0xff7a1a : 0xffffff))
        i++
      }
    }
    mtn.count = caps.count = i
    mtn.frustumCulled = caps.frustumCulled = false
    this.group.add(this.dome, this.clouds, mtn, caps)
    scene.add(this.group)
    this.update(0, new THREE.Vector3())
  }

  /** Fade the sky to the theme at the camera (mixed endless rivers). */
  setColors(sky: THREE.Color, fog: THREE.Color) {
    const u = (this.dome.material as THREE.ShaderMaterial).uniforms
    ;(u.uTop.value as THREE.Color).copy(sky).offsetHSL(0.02, 0.15, -0.18)
    ;(u.uHorizon.value as THREE.Color).copy(fog)
  }

  update(t: number, cam: THREE.Vector3) {
    this.dome.position.copy(cam)
    const q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3()
    this.cloudData.forEach((c, i) => {
      p.copy(c.p)
      p.x += Math.sin(t * 0.02 * c.v + i) * 20
      sc.set(c.s, c.s * 0.8, c.s)
      this.clouds.setMatrixAt(i, this.m.compose(p, q, sc))
    })
    this.clouds.instanceMatrix.needsUpdate = true
  }
}

function mergeSimple(gs: THREE.BufferGeometry[]) {
  const pos: number[] = []
  for (const g of gs) pos.push(...(g.getAttribute('position').array as Float32Array))
  const out = new THREE.BufferGeometry()
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  out.computeVertexNormals()
  return out
}
