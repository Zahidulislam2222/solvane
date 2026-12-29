import settings from '../../../config/stage.json'
import type { Look } from '../../three/materials'
import type { ProductScene, View } from '../../three/scene'
import { reducedMotion } from '../../lib/browser'

/**
 * Runs the only 3D view of the site. three.js is fetched when a visitor shows interest, never before.
 * Every failure ends in a plain reason, and the photo stays where it is.
 */
export type Failure = 'no-webgl' | 'context-lost' | 'load' | 'timeout' | 'draw'
export type Position = 'front' | 'left' | 'right' | 'back' | 'frontLeft' | 'frontRight' | 'backLeft' | 'backRight'
type Job = { model: string; look: Look; host: HTMLElement; onFail: (reason: Failure) => void; onPosition: (position: Position) => void }

class Failed extends Error {
  readonly reason: Failure
  constructor(reason: Failure) { super(reason); this.reason = reason }
}

let code: Promise<typeof import('../../three/scene')> | null = null
const files = new Map<string, Promise<ArrayBuffer>>()
const fetchCode = () => (code ??= import('../../three/scene').catch((error: unknown) => { code = null; throw error }))
function fetchModel(url: string) {
  if (!files.has(url)) {
    files.set(url, fetch(url).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
      .catch((error: unknown) => { files.delete(url); throw error }))
  }
  return files.get(url)!
}
/** Called on hover, focus or first touch, so the 3D is often ready when the product has arrived. */
export function warmUp(url: string) {
  void Promise.all([fetchCode(), fetchModel(url)]).catch(() => undefined)
}

let shared: { canvas: HTMLCanvasElement; scene: ProductScene } | null = null
let sleep: ReturnType<typeof setTimeout> | undefined
/** The view that uses the shared scene now. A closed view must never switch off the next one. */
let active: Engine | null = null
const take = (engine: Engine) => { active = engine }

function letGo() {
  shared?.scene.dispose()
  shared?.canvas.remove()
  shared = null
}
function rest() {
  if (active) return
  clearTimeout(sleep)
  sleep = setTimeout(letGo, settings.idleDisposeMs)
}

async function getScene(wanted: () => boolean): Promise<NonNullable<typeof shared>> {
  const { ProductScene } = await fetchCode()
  // The visitor has left or the time was over: nobody would ever put this scene away again.
  if (!wanted()) throw new Failed('timeout')
  clearTimeout(sleep)
  if (shared) return shared
  const canvas = document.createElement('canvas')
  canvas.setAttribute('aria-hidden', 'true')
  try {
    shared = { canvas, scene: new ProductScene(canvas, settings) }
  } catch {
    throw new Failed('no-webgl')
  }
  return shared
}

export const positionOf = (yaw: number): Position => {
  const turned = ((yaw % 360) + 540) % 360 - 180
  const size = Math.abs(turned)
  if (size <= 20) return 'front'
  if (size >= 160) return 'back'
  const side = turned < 0 ? 'Left' : 'Right'
  if (size < 70) return `front${side}`
  if (size > 110) return `back${side}`
  return turned < 0 ? 'left' : 'right'
}

const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2)

export class Engine {
  view: View = { ...settings.start }
  private job: Job | null = null
  private scene: ProductScene | null = null
  private canvas: HTMLCanvasElement | null = null
  private frame = 0
  private move: { from: View; to: View; start: number; ms: number; done: () => void } | null = null
  private ratioStep = 0
  private slow = 0
  private last = 0
  private observer: ResizeObserver | null = null
  private ended = false

  /** Resolves when a real frame with the product in it was drawn. Only then may the photo leave. */
  async start(job: Job): Promise<void> {
    this.job = job
    take(this)
    const limit = new Promise<never>((_, no) => setTimeout(() => no(new Failed('timeout')), settings.loadTimeoutMs))
    try {
      const [data, { canvas, scene }] = await Promise.race([Promise.all([
        fetchModel(job.model).catch(() => { throw new Failed('load') }),
        getScene(() => !this.ended).catch((error: unknown) => { throw error instanceof Failed ? error : new Failed('load') }),
      ]), limit])
      if (this.ended) { rest(); return }
      await Promise.race([scene.show(data, job.look).catch(() => { throw new Failed('load') }), limit])
      if (this.ended) { rest(); return }
      this.scene = scene
      this.canvas = canvas
      canvas.addEventListener('webglcontextlost', this.lost)
      job.host.append(canvas)
      this.observer = new ResizeObserver(() => { this.fit(); this.draw() })
      this.observer.observe(job.host)
      this.fit()
      this.draw()
      if (!this.somethingVisible()) throw new Failed('draw')
    } catch (error) {
      // Closed in the meantime: nobody is waiting for this any more.
      if (this.ended) { rest(); return }
      const reason = error instanceof Failed ? error.reason : 'draw'
      this.stop()
      if (reason !== 'load' && reason !== 'timeout') letGo()
      throw new Failed(reason)
    }
  }

  setLook(look: Look) {
    if (!this.scene || !this.job) return
    this.job.look = look
    this.scene.setLook(look)
    this.draw()
  }

  /** Turns to a view. Without motion it jumps there. */
  turnTo(to: View, ms: number): Promise<void> {
    this.move?.done()
    this.move = null
    const target = { yaw: to.yaw, pitch: Math.max(settings.pitchRange[0]!, Math.min(settings.pitchRange[1]!, to.pitch)) }
    if (reducedMotion() || ms === 0) {
      this.view = target
      this.schedule()
      return Promise.resolve()
    }
    return new Promise((done) => {
      this.move = { from: { ...this.view }, to: target, start: performance.now(), ms, done }
      this.last = 0
      this.schedule()
    })
  }

  /** Where the product is going. Quick presses add up, also when a slow device is still on its way. */
  get heading(): View { return this.move?.to ?? this.view }

  /** Follows the finger or mouse directly. Only a mouse may also tilt: a finger moving up or down scrolls the page. */
  drag(dx: number, dy: number, tilt: boolean) {
    const width = this.job?.host.clientWidth ?? 1
    const speed = settings.dragDegreesPerWidth / width
    void this.turnTo({ yaw: this.view.yaw + dx * speed, pitch: this.view.pitch + (tilt ? dy * speed * 0.6 : 0) }, 0)
  }

  stop() {
    this.ended = true
    this.move?.done()
    this.move = null
    cancelAnimationFrame(this.frame)
    this.observer?.disconnect()
    this.canvas?.removeEventListener('webglcontextlost', this.lost)
    this.canvas?.remove()
    this.scene?.clear()
    this.scene = null
    if (active === this) active = null
    rest()
  }

  get memory() { return this.scene?.memory }

  private lost = (event: Event) => {
    event.preventDefault()
    const { job } = this
    this.stop()
    letGo()
    job?.onFail('context-lost')
  }

  private fit() {
    const { clientWidth, clientHeight } = this.job!.host
    if (clientWidth && clientHeight) {
      this.scene?.setSize(clientWidth, clientHeight, Math.min(window.devicePixelRatio, settings.pixelRatios[this.ratioStep]!))
    }
  }

  private schedule() {
    cancelAnimationFrame(this.frame)
    this.frame = requestAnimationFrame(this.tick)
  }

  private tick = (time: number) => {
    const { move } = this
    if (move) {
      const t = Math.min(1, Math.max(0, (time - move.start) / move.ms))
      const e = easeInOut(t)
      this.view = { yaw: move.from.yaw + (move.to.yaw - move.from.yaw) * e, pitch: move.from.pitch + (move.to.pitch - move.from.pitch) * e }
      this.watchSpeed(time)
      if (t < 1) this.frame = requestAnimationFrame(this.tick)
      else { this.move = null; move.done() }
    }
    this.draw()
  }

  /** Several slow frames in a row: draw fewer pixels from now on. */
  private watchSpeed(time: number) {
    if (this.last && time - this.last > settings.slowFrameMs) this.slow++
    else this.slow = 0
    this.last = time
    if (this.slow >= settings.slowFrames && this.ratioStep < settings.pixelRatios.length - 1) {
      this.ratioStep++
      this.slow = 0
      this.fit()
    }
  }

  private draw() {
    if (!this.scene || !this.job) return
    this.scene.setView(this.view)
    this.scene.render()
    this.job.onPosition(positionOf(this.view.yaw))
  }

  /** Reads pixels back from the middle of the picture. "Loaded" is not proof that anything can be seen. */
  private somethingVisible() {
    const gl = this.scene!.renderer.getContext()
    if (gl.isContextLost()) return false
    const { drawingBufferWidth: w, drawingBufferHeight: h } = gl
    const row = new Uint8Array(w * 4)
    for (const part of [0.5, 0.42, 0.58]) {
      gl.readPixels(0, Math.floor(h * part), w, 1, gl.RGBA, gl.UNSIGNED_BYTE, row)
      let solid = 0
      for (let i = 3; i < row.length; i += 4) if (row[i]! > 200) solid++
      if (solid > w * 0.03) return true
    }
    return false
  }
}

export const failureOf = (error: unknown): Failure => (error instanceof Failed ? error.reason : 'draw')
