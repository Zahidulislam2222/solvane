import {
  BufferAttribute, Group, MathUtils, type Mesh, NeutralToneMapping, PerspectiveCamera, Scene, SRGBColorSpace,
  Vector3, WebGLRenderer, type WebGLRenderTarget, type Material, type Object3D,
} from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { applyLook, type Look } from './materials'
import { createStudio } from './studio'

export type View = { yaw: number; pitch: number }
export type SceneSettings = { fieldOfView: number; margin: number; exposure: number }

/**
 * Product, light and camera. The shop's stage and the photo tool both use this class,
 * so a photo and the first 3D frame are the same picture.
 */
export class ProductScene {
  readonly renderer: WebGLRenderer
  private readonly scene = new Scene()
  private readonly camera: PerspectiveCamera
  private readonly turn = new Group()
  private readonly settings: SceneSettings
  private model: Object3D | null = null
  private reach = { radius: 0.1, height: 0.05 }

  private wanted = 0

  constructor(canvas: HTMLCanvasElement, settings: SceneSettings, options: { keepPicture?: boolean } = {}) {
    this.settings = settings
    this.renderer = new WebGLRenderer({
      canvas, alpha: true, antialias: true, powerPreference: 'low-power',
      preserveDrawingBuffer: options.keepPicture ?? false,
    })
    this.renderer.setClearColor(0x000000, 0)
    this.renderer.outputColorSpace = SRGBColorSpace
    this.renderer.toneMapping = NeutralToneMapping
    this.renderer.toneMappingExposure = settings.exposure
    this.camera = new PerspectiveCamera(settings.fieldOfView, 1, 0.05, 10)
    this.scene.environment = createStudio(this.renderer)
    this.scene.add(this.turn)
  }

  static async download(url: string, signal?: AbortSignal): Promise<ArrayBuffer> {
    const response = await fetch(url, { signal })
    if (!response.ok) throw new Error(`Model answered ${response.status}`)
    return response.arrayBuffer()
  }

  async show(data: ArrayBuffer, look: Look) {
    const mine = ++this.wanted
    await MeshoptDecoder.ready
    const { scene: model } = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(data, '')
    // Another product was asked for while this one was unpacked.
    if (mine !== this.wanted) throw new Error('replaced')
    this.clear()
    this.centre(model)
    applyLook(model, look)
    this.turn.add(model)
    this.model = model
  }

  setLook(look: Look) {
    if (this.model) applyLook(this.model, look)
  }

  setView({ yaw, pitch }: View) {
    this.turn.rotation.set(MathUtils.degToRad(pitch), MathUtils.degToRad(yaw), 0, 'XYZ')
  }

  setSize(width: number, height: number, pixelRatio: number) {
    this.renderer.setPixelRatio(pixelRatio)
    this.renderer.setSize(width, height, false)
    this.camera.aspect = width / height
    const half = MathUtils.degToRad(this.settings.fieldOfView / 2)
    const { radius, height: tall } = this.reach
    const forHeight = (tall / 2 + radius * 0.36) / Math.tan(half)
    const forWidth = radius / (Math.tan(half) * this.camera.aspect)
    this.camera.position.set(0, 0, Math.max(forHeight, forWidth) * this.settings.margin + radius * 0.35)
    this.camera.updateProjectionMatrix()
  }

  render() {
    this.renderer.render(this.scene, this.camera)
  }

  /** For the photo tool: draws only some parts, cut out where a part from `cutBy` is in front. */
  only(parts: string[] | null, cutBy: string[] = []) {
    this.model?.traverse((o) => {
      const mesh = o as Mesh
      if (!mesh.isMesh) return
      const cuts = cutBy.includes(mesh.name)
      mesh.visible = !parts || parts.includes(mesh.name) || cuts
      mesh.renderOrder = cuts ? -1 : 0
      ;(mesh.material as Material).colorWrite = !cuts
    })
  }

  get memory() {
    const { geometries, textures } = this.renderer.info.memory
    return { geometries, textures }
  }

  clear() {
    if (!this.model) return
    this.turn.remove(this.model)
    this.model.traverse((o) => {
      const mesh = o as Mesh
      if (!mesh.isMesh) return
      mesh.geometry.dispose()
      ;(mesh.material as Material).dispose()
    })
    this.model = null
  }

  dispose() {
    this.clear()
    const studio = this.scene.environment as (object & { renderTarget?: WebGLRenderTarget; dispose(): void }) | null
    studio?.dispose()
    this.renderer.dispose()
    this.renderer.forceContextLoss()
  }

  /** Moves the turning axis to the middle of the product and measures how far it reaches. */
  private centre(model: Object3D) {
    model.updateMatrixWorld(true)
    const low = new Vector3(Infinity, Infinity, Infinity)
    const high = new Vector3(-Infinity, -Infinity, -Infinity)
    const point = new Vector3()
    const meshes: Mesh[] = []
    model.traverse((o) => { if ((o as Mesh).isMesh) meshes.push(o as Mesh) })
    for (const mesh of meshes) {
      const position = mesh.geometry.getAttribute('position')
      const rest = new Float32Array(position.count * 3)
      for (let i = 0; i < position.count; i++) {
        point.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld)
        low.min(point)
        high.max(point)
        rest.set([point.x * 1000, point.y * 1000, point.z * 1000], i * 3)
      }
      // Position in millimetres, used by the patterns so they do not swim while the product turns.
      mesh.geometry.setAttribute('rest', new BufferAttribute(rest, 3))
    }
    const middle = low.clone().add(high).multiplyScalar(0.5)
    let radius = 0
    for (const mesh of meshes) {
      const { array } = mesh.geometry.getAttribute('rest')
      for (let i = 0; i < array.length; i += 3) {
        radius = Math.max(radius, Math.hypot(array[i]! / 1000 - middle.x, array[i + 2]! / 1000 - middle.z))
      }
    }
    model.position.sub(middle)
    this.reach = { radius, height: high.y - low.y }
  }
}
