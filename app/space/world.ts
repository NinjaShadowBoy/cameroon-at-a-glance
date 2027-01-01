import { gsap } from 'gsap'
import {
  AdditiveBlending, BufferAttribute, BufferGeometry, CanvasTexture, Color, DoubleSide, Group, LinearFilter, Mesh, PerspectiveCamera, PlaneGeometry, Points, Scene,
  ShaderMaterial, SRGBColorSpace, Texture, TextureLoader, Vector2, Vector3, Vector4, WebGLRenderer, MeshBasicMaterial
} from 'three'
import type { Link, TimelineEvent } from '#shared/types'
import { around, DEPTH, depthScale, LANES, place, SPAN, START, type Star } from './place'
import * as glsl from './shaders'

/** Per timeline: star colour, second star colour, two nebula colours, grid colour. */
const SKY = [
  { star: '#ffc85a', alt: '#8dffc9', a: '#c9721a', b: '#0f7a5c', grid: '#e0a03c' },
  { star: '#ff5d6c', alt: '#c77dff', a: '#a8142f', b: '#4a1a8c', grid: '#e0405a' },
  { star: '#c3ccd8', alt: '#f2f5fa', a: '#4d5664', b: '#38424f', grid: '#8b96a6' }
].map(s => Object.fromEntries(Object.entries(s).map(([k, v]) => [k, new Color(v)])) as Record<'star' | 'alt' | 'a' | 'b' | 'grid', Color>)

const FOV = 58, ORBS = 26, BOLTS = 9, SIGNS = 12, FLOOR = -9, AHEAD = 13
const ICE = new Color('#7fd4ff')
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))

export interface Tag { star: Star, x: number, y: number, r: number, alpha: number, veiled?: boolean }
export interface Hooks { tags: (t: Tag[]) => void, moved: (time: number, depth: number, lane: number) => void }

interface Bolt { mesh: Mesh<BufferGeometry, ShaderMaterial>, next: number, key: string }
/** Points along the main stroke, along each fork, and number of forks. */
const STROKE = 44, FORK = 12, FORKS = 3

export class World {
  private renderer: WebGLRenderer
  private scene = new Scene()
  private camera = new PerspectiveCamera(FOV, 1, 0.1, 900)
  private lanes = LANES.map(() => new Group())
  private stars: Star[] = []
  private byId = new Map<string, Star>()
  private clouds: Points[] = []
  private orbs: { mesh: Mesh<PlaneGeometry, ShaderMaterial>, id: string | null }[] = []
  private bolts: Bolt[] = []
  private signs: { mesh: Mesh<PlaneGeometry, MeshBasicMaterial>, year: number }[] = []
  private textures = new Map<string, Texture>()
  private signTextures = new Map<number, Texture>()
  private loader = new TextureLoader()
  private fabric!: Mesh<PlaneGeometry, ShaderMaterial>
  private sky!: Mesh<PlaneGeometry, ShaderMaterial>
  private dust!: Points
  private starMat: ShaderMaterial
  private depth!: ReturnType<typeof depthScale>
  private frame = 0
  private last = 0
  private slow = 0
  private ratio = 1
  private pointer = new Vector2()
  private w = 1
  private h = 1

  /** Camera state: distance into the past, position on the ring of timelines, sideways offset. */
  at = { z: 0, lane: 0, x: 0, y: 0, roll: 0 }
  private v = { z: 0 }
  selected: string | null = null
  hot: string | null = null
  /** Only these events are in the sky; null shows all. */
  only: Set<string> | null = null

  constructor(canvas: HTMLCanvasElement, private events: TimelineEvent[], private links: Link[], private now: number, private calm: boolean, private hooks: Hooks) {
    this.renderer = new WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' })
    this.ratio = Math.min(devicePixelRatio, 1.75)
    this.renderer.setClearColor('#03040a')
    this.starMat = new ShaderMaterial({ vertexShader: glsl.star.vertex, fragmentShader: glsl.star.fragment, transparent: true, depthWrite: false, blending: AdditiveBlending, uniforms: { time: { value: 0 }, scale: { value: 1 }, calm: { value: calm ? 1 : 0 }, hush: { value: 0 } } })
    this.scene.add(...this.lanes)
    this.buildSky()
    this.buildPools()
  }

  private cloud(rows: { x: number, y: number, z: number, size: number, tint: Color, seed: number, soft: number }[]) {
    const g = new BufferGeometry(), f = (k: number, get: (r: typeof rows[0]) => number[]) => new BufferAttribute(new Float32Array(rows.flatMap(get)), k)
    g.setAttribute('position', f(3, r => [r.x, r.y, r.z])); g.setAttribute('tint', f(3, r => r.tint.toArray()))
    g.setAttribute('size', f(1, r => [r.size])); g.setAttribute('seed', f(1, r => [r.seed])); g.setAttribute('soft', f(1, r => [r.soft])); g.setAttribute('keep', f(1, () => [1]))
    const p = new Points(g, this.starMat)
    p.frustumCulled = false
    return p
  }

  private buildSky() {
    this.sky = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({ vertexShader: glsl.nebula.vertex, fragmentShader: glsl.nebula.fragment, depthWrite: false, depthTest: false, uniforms: { a: { value: new Color() }, b: { value: new Color() }, drift: { value: new Vector2() }, aspect: { value: 1 }, time: { value: 0 } } }))
    this.sky.frustumCulled = false; this.sky.renderOrder = -10
    this.fabric = new Mesh(new PlaneGeometry(170, 130, 110, 90).rotateX(-Math.PI / 2), new ShaderMaterial({ vertexShader: glsl.fabric.vertex, fragmentShader: glsl.fabric.fragment, transparent: true, depthWrite: false, blending: AdditiveBlending, uniforms: { mass: { value: Array.from({ length: glsl.MASSES }, () => new Vector4()) }, tint: { value: new Color() }, time: { value: 0 } } }))
    this.fabric.frustumCulled = false; this.fabric.renderOrder = -5
    // far background stars travel with the camera, slower than the foreground
    const white = new Color('#cfe0ff'), warm = new Color('#ffe2b8')
    const n = 900, rnd = (i: number, k: number) => { const s = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return s - Math.floor(s) }
    const g = this.cloud(Array.from({ length: n }, (_, i) => {
      const a = rnd(i, 1) * Math.PI * 2, e = (rnd(i, 2) - 0.5) * 2.2, d = 60 + rnd(i, 3) * 190
      return { x: Math.cos(a) * d, y: Math.sin(e) * d, z: Math.sin(a) * d, size: 0.35 + rnd(i, 4) ** 4 * 2.4 + d * 0.004, tint: rnd(i, 5) > 0.7 ? warm : white, seed: i, soft: 0 }
    }))
    g.material = this.starMat.clone()
    ;(g.material as ShaderMaterial).vertexShader = glsl.star.vertex.replace(/vA = .*;/, 'vA = .75;')
    this.dust = g
    this.scene.add(this.sky, this.fabric, this.dust)
  }

  private buildPools() {
    const plane = new PlaneGeometry(2, 2)
    for (let i = 0; i < ORBS; i++) {
      const mesh = new Mesh(plane, new ShaderMaterial({ vertexShader: glsl.orb.vertex, fragmentShader: glsl.orb.fragment, transparent: true, uniforms: { map: { value: null }, ready: { value: 0 }, alpha: { value: 0 }, time: { value: 0 }, hot: { value: 0 }, tint: { value: new Color() }, look: { value: new Vector2() } } }))
      mesh.visible = false; mesh.renderOrder = 2
      this.orbs.push({ mesh, id: null }); this.scene.add(mesh)
    }
    for (let i = 0; i < BOLTS; i++) {
      const g = new BufferGeometry(), total = (STROKE + FORK * FORKS) * 2, index: number[] = []
      for (const k of ['position', 'before', 'after']) g.setAttribute(k, new BufferAttribute(new Float32Array(total * 3), 3))
      g.setAttribute('power', new BufferAttribute(new Float32Array(total), 1))
      g.setAttribute('side', new BufferAttribute(Float32Array.from({ length: total }, (_, j) => j % 2 ? 1 : -1), 1))
      let at = 0
      for (const n of [STROKE, ...Array.from({ length: FORKS }, () => FORK)]) { for (let j = 0; j < n - 1; j++) { const q = (at + j) * 2; index.push(q, q + 1, q + 2, q + 1, q + 3, q + 2) } at += n }
      g.setIndex(index)
      const mesh = new Mesh(g, new ShaderMaterial({ vertexShader: glsl.bolt.vertex, fragmentShader: glsl.bolt.fragment, transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending, uniforms: { size: { value: new Vector2(1, 1) }, width: { value: 0.3 }, tint: { value: new Color() }, glow: { value: 1 } } }))
      mesh.frustumCulled = false; mesh.visible = false; mesh.renderOrder = 1
      this.scene.add(mesh)
      this.bolts.push({ mesh, next: 0, key: '' })
    }
    for (let i = 0; i < SIGNS; i++) {
      const mesh = new Mesh(new PlaneGeometry(11, 4.4).rotateX(-Math.PI / 2.6), new MeshBasicMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending, opacity: 0 }))
      mesh.visible = false
      this.signs.push({ mesh, year: 0 }); this.scene.add(mesh)
    }
  }

  /** (Re)build positions. Called again when the screen turns. */
  private populate(portrait: boolean) {
    this.depth = depthScale(this.events, this.now)
    this.stars = place(this.events, t => this.depth(t), portrait)
    this.byId = new Map(this.stars.map(s => [s.e.id, s]))
    for (const c of this.clouds) { c.removeFromParent(); c.geometry.dispose() }
    this.clouds = LANES.map((_, lane) => {
      const mix = new Color()
      const c = this.cloud(this.stars.filter(s => s.lane === lane).map((s, i) => {
        const tint = mix.copy(SKY[lane]!.star).lerp(SKY[lane]!.alt, (i * 0.618) % 1 * 0.7).clone()
        // behind a photo only the halo is wanted, not a bright core
        return { x: s.x, y: s.y, z: -s.z, size: s.r * (s.e.photo ? 3.4 : 4.6), tint, seed: i * 1.37, soft: s.e.photo ? 1 : 0 }
      }))
      this.lanes[lane]!.add(c)
      return c
    })
    this.mark()
  }

  private portrait: boolean | null = null
  resize(w: number, h: number) {
    if (!w || !h) return
    this.w = w; this.h = h
    const p = w / h < 0.85
    if (p !== this.portrait) { this.portrait = p; this.populate(p) }
    this.renderer.setPixelRatio(this.ratio)
    this.renderer.setSize(w, h, false)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    const s = h * this.ratio / (2 * Math.tan(FOV * Math.PI / 360))
    this.starMat.uniforms.scale!.value = s
    ;(this.dust.material as ShaderMaterial).uniforms.scale!.value = s
    this.sky.material.uniforms.aspect!.value = w / h
    for (const b of this.bolts) b.mesh.material.uniforms.size!.value.set(w / 2, h / 2)
  }

  start() { this.last = performance.now(); const loop = (t: number) => { this.frame = requestAnimationFrame(loop); this.tick(t) }; this.frame = requestAnimationFrame(loop) }
  stop() { cancelAnimationFrame(this.frame) }
  dispose() {
    this.stop(); gsap.killTweensOf(this.at)
    for (const t of [...this.textures.values(), ...this.signTextures.values()]) t.dispose()
    this.renderer.dispose()
  }

  // ---- travel

  /** Scene distance for a date and back; the camera hovers a little before the date it is looking at. */
  depthOf(t: number) { return this.depth(t) }
  timeAt(z = this.at.z) { return this.depth.invert(clamp(z + AHEAD, 0, DEPTH)) }

  private halt() { gsap.killTweensOf(this.at); this.v.z = 0 }
  private go(to: Partial<World['at']>, duration: number, ease = 'power3.inOut') {
    this.halt()
    if (this.calm) Object.assign(this.at, to)
    else gsap.to(this.at, { ...to, duration, ease, overwrite: true })
  }

  push(dz: number) { this.release(); gsap.killTweensOf(this.at, 'z'); this.v.z = clamp(this.v.z + dz, -260, 260) }
  slide(dz: number) { this.release(); gsap.killTweensOf(this.at, 'z'); this.v.z = 0; this.at.z = this.bound(this.at.z + dz) }
  drag(dLane: number) { gsap.killTweensOf(this.at, 'lane'); this.at.lane += dLane; this.at.roll = clamp(dLane * 2, -0.12, 0.12) }
  /** Let go of a sideways drag: carry on in the direction of the flick, or fall back. */
  settle(flick = 0) {
    const base = flick ? (flick > 0 ? Math.floor(this.at.lane + 1e-3) + 1 : Math.ceil(this.at.lane - 1e-3) - 1) : Math.round(this.at.lane)
    this.toLane(base)
  }
  toLane(n: number) {
    this.release()
    if (this.calm) Object.assign(this.at, { lane: n, roll: 0 })
    else {
      gsap.to(this.at, { lane: n, duration: 0.85, ease: 'power3.out', overwrite: 'auto' })
      gsap.to(this.at, { roll: 0, duration: 0.9, ease: 'power2.out', overwrite: 'auto' })
    }
  }
  turn(d: number) { this.toLane(Math.round(this.at.lane) + d) }
  toTime(t: number, quick = false) { this.release(); if (quick) { this.halt(); this.at.z = this.bound(this.depth(t) - AHEAD) } else this.go({ z: this.bound(this.depth(t) - AHEAD), x: 0, y: 0 }, 1.4) }
  private bound = (z: number) => clamp(z, -AHEAD - 4, DEPTH - AHEAD + 2)
  private release() { if (!this.calm && !this.selected && (this.at.x || this.at.y)) gsap.to(this.at, { x: 0, y: 0, duration: 0.6, ease: 'power2.out', overwrite: 'auto' }) }

  /** Fly to an event and hold it beside (or above) its caption. */
  focus(id: string) {
    const s = this.byId.get(id)
    if (!s) return
    const p = this.portrait, half = Math.tan(FOV * Math.PI / 360), fill = p ? 0.2 : 0.3
    const d = Math.max(s.r / (half * fill), 4.5), vh = half * d, vw = vh * this.w / this.h
    const turn = around(s.lane, this.at.lane)
    this.go({ z: s.z - d, lane: Math.round(this.at.lane + turn), x: s.x - (p ? 0 : vw * 0.36), y: s.y - (p ? vh * 0.42 : 0), roll: 0 }, 1.25)
  }
  blur() { this.selected = null; if (this.calm) Object.assign(this.at, { x: 0, y: 0 }); else gsap.to(this.at, { x: 0, y: 0, duration: 0.9, ease: 'power3.out', overwrite: 'auto' }) }

  /** The next notable event on this timeline, for keyboard travel. */
  step(dir: 1 | -1) {
    const lane = ((Math.round(this.at.lane) % 3) + 3) % 3, from = this.selected ? this.byId.get(this.selected)?.z ?? this.at.z : this.at.z + AHEAD
    return this.stars.filter(s => s.lane === lane && (this.only ? this.only.has(s.e.id) : s.e.score >= 45 || s.e.photo) && (s.z - from) * dir > 0.01).sort((a, b) => (a.z - b.z) * dir)[0]?.e.id ?? null
  }

  /** Dim everything outside a theme, then make sure something of it is in view. */
  filter(ids: Set<string> | null) {
    const hush = this.starMat.uniforms.hush!
    gsap.killTweensOf(hush)
    if (!ids) { this.only = null; if (this.calm) hush.value = 0; else gsap.to(hush, { value: 0, duration: 0.6 }); return }
    this.only = ids
    this.mark()
    if (this.calm) hush.value = 1; else gsap.fromTo(hush, { value: 0 }, { value: 1, duration: 0.6 })
    if (this.selected) return
    const mine = this.stars.filter(s => ids.has(s.e.id)), here = ((Math.round(this.at.lane) % 3) + 3) % 3
    let lane = here
    if (!mine.some(s => s.lane === here)) { lane = [0, 1, 2].sort((a, b) => mine.filter(s => s.lane === b).length - mine.filter(s => s.lane === a).length)[0]!; this.toLane(Math.round(this.at.lane) + around(lane, here)) }
    const z = this.at.z + AHEAD, near = mine.filter(s => s.lane === lane).sort((a, b) => Math.abs(a.z - z) - Math.abs(b.z - z))[0]
    if (near && (near.z < this.at.z + 3 || near.z > this.at.z + 45)) this.toTime(near.t)
  }
  private mark() {
    this.clouds.forEach((c, lane) => {
      const keep = c.geometry.getAttribute('keep') as BufferAttribute
      this.stars.filter(s => s.lane === lane).forEach((s, i) => keep.setX(i, !this.only || this.only.has(s.e.id) ? 1 : 0))
      keep.needsUpdate = true
    })
  }

  point(x: number, y: number) { this.pointer.set(x / this.w * 2 - 1, 1 - y / this.h * 2) }

  hit(x: number, y: number, reach: number): string | null {
    let best: string | null = null, top = reach
    for (const t of this.seen) { if (t.veiled) continue; const d = Math.hypot(t.x - x, t.y - y) - t.r; if (d < top && t.alpha > 0.15) { top = Math.max(d, -t.r * 0.01); best = t.star.e.id } }
    return best
  }

  // ---- drawing

  private seen: Tag[] = []
  private tmp = new Vector3()
  private laneX = (lane: number) => around(lane, this.at.lane) * SPAN
  private where(s: Star, out = new Vector3()) { return out.set(s.x + this.laneX(s.lane), s.y, -s.z) }

  private tick(t: number) {
    const dt = Math.min((t - this.last) / 1000, 0.1), time = t / 1000
    this.last = t
    // slow device: draw fewer pixels rather than fewer frames
    this.slow = dt > 0.03 ? this.slow + 1 : Math.max(0, this.slow - 0.5)
    if (this.slow > 40 && this.ratio > 0.8) { this.ratio = Math.max(0.75, this.ratio * 0.75); this.slow = 0; this.resize(this.w, this.h) }

    const at = this.at
    if (Math.abs(this.v.z) > 0.01) { at.z = this.bound(at.z + this.v.z * dt); this.v.z *= Math.exp(-dt * 2.6) }
    const sway = this.calm ? 0 : 1, cam = this.camera
    cam.position.set(at.x + this.pointer.x * 0.5 * sway, at.y + this.pointer.y * 0.3 * sway + Math.sin(time * 0.4) * 0.08 * sway, -at.z)
    cam.rotation.set(0, -this.pointer.x * 0.03 * sway, at.roll)
    // travelling fast widens the view
    const fov = FOV + (this.calm ? 0 : Math.min(Math.abs(this.v.z) * 0.06, 12))
    if (Math.abs(cam.fov - fov) > 0.02) { cam.fov = fov; cam.updateProjectionMatrix() }
    cam.updateMatrixWorld()
    this.lanes.forEach((g, i) => { g.position.x = this.laneX(i); g.visible = Math.abs(g.position.x) < SPAN * 1.2 })

    // colours glide from one timeline's sky to the next
    const base = Math.floor(at.lane), f = at.lane - base, A = SKY[((base % 3) + 3) % 3]!, B = SKY[(((base + 1) % 3) + 3) % 3]!, u = this.sky.material.uniforms
    u.a!.value.copy(A.a).lerp(B.a, f); u.b!.value.copy(A.b).lerp(B.b, f)
    u.drift!.value.set(at.lane * 1.7 + at.x * 0.01, at.z * 0.0022); u.time!.value = time
    this.fabric.material.uniforms.tint!.value.copy(A.grid).lerp(B.grid, f)
    this.fabric.material.uniforms.time!.value = this.calm ? 0 : time
    this.starMat.uniforms.time!.value = time
    ;(this.dust.material as ShaderMaterial).uniforms.time!.value = time
    this.dust.position.set(-at.lane % 3 * 4, 0, cam.position.z)
    this.dust.rotation.y = at.lane * 0.35

    this.project()
    this.drawFabric()
    this.drawOrbs(dt, time)
    this.drawBolts(time)
    this.drawSigns()
    this.renderer.render(this.scene, cam)
    this.hooks.tags(this.seen)
    const open = this.selected ? this.byId.get(this.selected) : undefined
    this.hooks.moved(open?.t ?? this.timeAt(), open?.z ?? at.z + AHEAD, at.lane)
  }

  private project() {
    const out: Tag[] = [], k = this.h / (2 * Math.tan(this.camera.fov * Math.PI / 360)), v = this.tmp
    for (const s of this.stars) {
      const d = s.z - this.at.z
      if (d < 1 || d > 260) continue
      const kept = !this.only || this.only.has(s.e.id) ? 1 : 1 - this.starMat.uniforms.hush!.value
      if (kept < 0.02) continue
      this.where(s, v)
      if (Math.abs(v.x - this.at.x) > d * 2.2 + 20) continue
      v.project(this.camera)
      const r = s.r * k / d, far = 40 + s.r * 4.6 * 46
      out.push({ star: s, x: (v.x + 1) / 2 * this.w, y: (1 - v.y) / 2 * this.h, r, alpha: clamp((far - d) / (far * 0.6), 0, 1) * clamp((d - 1.5) / 4, 0, 1) * kept })
    }
    this.seen = out.sort((a, b) => b.r - a.r)
    // an open event must never be mistaken for a neighbour's photo: those in the way, or as prominent, step aside
    const open = this.selected ? out.find(t => t.star.e.id === this.selected) : undefined
    if (!open) return
    for (const t of out) {
      if (t === open || !t.star.e.photo) continue
      const gap = Math.hypot(t.x - open.x, t.y - open.y) - t.r - open.r
      t.veiled = gap < open.r * 0.35 || (t.r > open.r * 0.4 && !this.links.some(l => (l.a === open.star.e.id && l.b === t.star.e.id) || (l.b === open.star.e.id && l.a === t.star.e.id)))
    }
  }

  private drawFabric() {
    const m = this.fabric.material.uniforms.mass!.value as Vector4[], g = this.fabric
    // the mesh follows in whole cells so its corners never swim
    g.position.set(Math.round(this.at.x / 2.5) * 2.5, FLOOR, -Math.round((this.at.z + 52) / 2.5) * 2.5)
    const heavy = this.seen.filter(t => t.star.r > 0.9).slice(0, glsl.MASSES)
    m.forEach((v, i) => { const t = heavy[i]; if (t) { const s = t.star; v.set(s.x + this.laneX(s.lane), -s.z, s.r * 1.55 * t.alpha, 0.09 / s.r) } else v.set(0, 0, 0, 1) })
  }

  private texture(key: string) {
    let t = this.textures.get(key)
    if (!t) {
      t = this.loader.load(`/photos/${key}-s.webp`)
      t.colorSpace = SRGBColorSpace; t.minFilter = LinearFilter; t.generateMipmaps = false
      this.textures.set(key, t)
      if (this.textures.size > 90) { const [k, old] = this.textures.entries().next().value!; old.dispose(); this.textures.delete(k) }
    }
    return t
  }

  private drawOrbs(dt: number, time: number) {
    const want = this.seen.filter(t => t.star.e.photo && t.r > 4 && t.alpha > 0.02).slice(0, ORBS), ids = new Set(want.map(t => t.star.e.id))
    for (const o of this.orbs) if (o.id && !ids.has(o.id)) { o.id = null; o.mesh.visible = false }
    for (const t of want) {
      const s = t.star, id = s.e.id
      let o = this.orbs.find(o => o.id === id)
      if (!o) {
        o = this.orbs.find(o => !o.id)
        if (!o) break
        o.id = id; o.mesh.visible = true; o.mesh.material.uniforms.ready!.value = 0
        o.mesh.material.uniforms.alpha!.value = t.veiled ? 0 : t.alpha
        o.mesh.material.uniforms.map!.value = this.texture(s.e.photo!.key)
        o.mesh.material.uniforms.tint!.value.copy(SKY[s.lane]!.star)
      }
      const u = o.mesh.material.uniforms, hot = id === this.hot || id === this.selected ? 1 : 0
      u.hot!.value += (hot - u.hot!.value) * Math.min(1, dt * 10)
      if ((u.map!.value as Texture).image) u.ready!.value = Math.min(1, u.ready!.value + dt * 3)
      u.alpha!.value = t.veiled || u.alpha!.value < t.alpha - 0.05 ? u.alpha!.value + ((t.veiled ? 0 : t.alpha) - u.alpha!.value) * Math.min(1, dt * 7) : t.alpha; u.time!.value = time
      this.where(s, o.mesh.position)
      u.look!.value.set((this.at.x + this.pointer.x - o.mesh.position.x) * 0.06, (this.at.y + this.pointer.y - o.mesh.position.y) * 0.06).clampLength(0, 1)
      o.mesh.scale.setScalar(s.r * (1 + 0.05 * u.hot!.value))
      o.mesh.quaternion.copy(this.camera.quaternion)
    }
  }

  /** A jagged path from A to B: big kinks first, then finer ones (midpoint displacement). */
  private jag(A: Vector3, B: Vector3, n: number, rough: number, bow: Vector3) {
    const off = new Float32Array(n * 2), last = n - 1
    const split = (i: number, j: number, r: number) => {
      if (j - i < 2) return
      const m = (i + j) >> 1
      for (const k of [0, 1]) off[m * 2 + k] = (off[i * 2 + k]! + off[j * 2 + k]!) / 2 + (Math.random() - 0.5) * r
      split(i, m, r * 0.58); split(m, j, r * 0.58)
    }
    split(0, last, rough)
    const dir = new Vector3().subVectors(B, A).normalize(), side = new Vector3(-dir.y, dir.x, 0)
    if (side.lengthSq() < 0.01) side.set(1, 0, 0)
    side.normalize()
    const up = new Vector3().crossVectors(dir, side)
    return Array.from({ length: n }, (_, j) => new Vector3().lerpVectors(A, B, j / last).addScaledVector(bow, Math.sin(Math.PI * j / last)).addScaledVector(side, off[j * 2]!).addScaledVector(up, off[j * 2 + 1]!))
  }

  /** Real links only: an arc never suggests a connection the data does not hold. */
  private drawBolts(time: number) {
    const vis = new Map(this.seen.map(t => [t.star.e.id, t])), list: { key: string, a: Star, b: Star, on: boolean, w: number }[] = []
    for (const l of this.links) {
      const a = this.byId.get(l.a), b = this.byId.get(l.b), va = vis.get(l.a), vb = vis.get(l.b)
      if (!a || !b || !(va || vb) || (this.only && !(this.only.has(l.a) && this.only.has(l.b)))) continue
      const on = [l.a, l.b].some(i => i === this.selected || i === this.hot)
      // with one event open, only its own arcs matter
      if (!on && (this.selected || a.z < this.at.z + 2 || b.z < this.at.z + 2)) continue
      const w = Math.max(va?.r ?? 0, vb?.r ?? 0) * Math.max(va?.alpha ?? 0, vb?.alpha ?? 0)
      if (on || w > 5) list.push({ key: l.a + l.b, a, b, on, w: w + (on ? 1e4 : 0) })
    }
    list.sort((x, y) => y.w - x.w)
    if (this.selected) list.length = Math.min(list.length, 5)
    const A = new Vector3(), B = new Vector3()
    this.bolts.forEach((bolt, i) => {
      const l = list[i], { mesh } = bolt, u = mesh.material.uniforms
      mesh.visible = !!l
      if (!l) { bolt.key = ''; return }
      const flash = this.calm ? 0.9 : 0.75 + 0.35 * Math.sin(time * 31 + i * 9) * Math.sin(time * 8.3 + i)
      u.glow!.value = (l.on ? 1.15 : clamp(l.w / 30, 0.3, 0.85)) * flash
      u.width!.value = l.on ? 0.42 : 0.3
      u.tint!.value.copy(SKY[l.a.lane]!.star).lerp(SKY[l.b.lane]!.star, 0.5).lerp(ICE, 0.5)
      const shift = this.laneX(l.a.lane)
      // the stroke is stored relative to its own timeline, so flying past does not redraw it
      mesh.position.x = shift
      if (bolt.key === l.key && (this.calm || time < bolt.next)) return
      bolt.key = l.key
      bolt.next = time + 0.05 + Math.random() * (Math.random() > 0.8 ? 0.35 : 0.09)
      this.where(l.a, A); this.where(l.b, B)
      const lim = this.camera.position.z - 2.5
      if (A.z > lim && B.z > lim) { mesh.visible = false; return }
      const dir = new Vector3().subVectors(B, A), len = dir.length()
      dir.normalize()
      A.addScaledVector(dir, l.a.r * 0.92); B.addScaledVector(dir, -l.b.r * 0.92)
      if (A.z > lim) A.lerp(B, (A.z - lim) / (A.z - B.z)); else if (B.z > lim) B.lerp(A, (B.z - lim) / (B.z - A.z))
      A.x -= shift; B.x -= shift
      const bow = new Vector3(-dir.y, dir.x, 0).normalize().multiplyScalar(Math.min(len * 0.1, 4)), rough = Math.min(len * 0.2, 5)
      const main = this.jag(A, B, STROKE, rough, bow), strokes = [main.map(p => ({ p, w: 1 }))]
      for (let f = 0; f < FORKS; f++) {
        const from = 4 + Math.floor(Math.random() * (STROKE - 12)), reach = Math.min(len * 0.22, 5) * (0.5 + Math.random())
        const tip = main[from]!.clone().addScaledVector(dir, reach * 0.7).add(new Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(reach * 1.3))
        strokes.push(this.jag(main[from]!, tip, FORK, reach * 0.35, new Vector3()).map((p, j) => ({ p, w: 0.55 * (1 - j / (FORK - 1)) })))
      }
      const at = mesh.geometry.attributes as Record<string, BufferAttribute>
      let k = 0
      for (const s of strokes) s.forEach(({ p, w }, j) => {
        const q = s[Math.max(0, j - 1)]!.p, r = s[Math.min(s.length - 1, j + 1)]!.p
        for (let side = 0; side < 2; side++, k++) { at.position!.setXYZ(k, p.x, p.y, p.z); at.before!.setXYZ(k, q.x, q.y, q.z); at.after!.setXYZ(k, r.x, r.y, r.z); at.power!.setX(k, w) }
      })
      for (const n of ['position', 'before', 'after', 'power']) at[n]!.needsUpdate = true
    })
  }

  private sign(year: number) {
    let t = this.signTextures.get(year)
    if (!t) {
      const c = document.createElement('canvas'); c.width = 320; c.height = 128
      const g = c.getContext('2d')!
      g.font = '800 112px Archivo, "Helvetica Neue", Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#fff'
      g.fillText(String(year), 160, 68)
      t = new CanvasTexture(c)
      this.signTextures.set(year, t)
    }
    return t
  }

  /** Year marks lie on the grid, like markings on a runway. */
  private drawSigns() {
    const y0 = new Date(this.timeAt(this.at.z - AHEAD)).getUTCFullYear() + 1, first = new Date(START).getUTCFullYear()
    let lastZ = -Infinity, i = 0
    for (let y = y0; y >= first && i < SIGNS; y--) {
      const z = this.depth(Date.UTC(y, 0, 1)), d = z - this.at.z
      if (Date.UTC(y, 0, 1) > this.now || d < 2 || z - lastZ < 9) continue
      if (d > 115) break
      lastZ = z
      const s = this.signs[i++]!
      if (s.year !== y) { s.year = y; s.mesh.material.map = this.sign(y); s.mesh.material.needsUpdate = true }
      s.mesh.visible = true
      s.mesh.position.set(Math.round(this.at.x / 50) * 50, FLOOR + 1.7, -z)
      s.mesh.material.color.copy(this.fabric.material.uniforms.tint!.value)
      s.mesh.material.opacity = 0.75 * clamp((115 - d) / 70, 0, 1) * clamp((d - 12) / 9, 0, 1)
    }
    for (; i < SIGNS; i++) this.signs[i]!.mesh.visible = false
  }
}
