import {
  BackSide, BoxGeometry, Color, Mesh, MeshBasicMaterial, PlaneGeometry, PMREMGenerator, Scene,
  type Texture, type WebGLRenderer,
} from 'three'

/**
 * The photo studio that is reflected in lenses and frames: a grey room with soft panels.
 * It is drawn from code, so no picture has to be downloaded.
 */
export function createStudio(renderer: WebGLRenderer): Texture {
  const scene = new Scene()
  const room = new Mesh(new BoxGeometry(10, 8, 10), new MeshBasicMaterial({ color: new Color(0.3, 0.31, 0.32), side: BackSide }))
  scene.add(room)

  const panel = (w: number, h: number, light: number, at: [number, number, number], tint = new Color(1, 1, 1)) => {
    const mesh = new Mesh(new PlaneGeometry(w, h), new MeshBasicMaterial({ color: tint.multiplyScalar(light) }))
    mesh.position.set(...at)
    mesh.lookAt(0, 0, 0)
    scene.add(mesh)
  }
  panel(5.4, 2.4, 9, [-1.6, 3.9, 1.8])                              // large panel above
  panel(1.1, 4.6, 8, [-4.6, 0.6, 2.6])                              // long strip on the left
  panel(0.7, 4.2, 5, [4.7, 0.8, 1.6])                               // thinner strip on the right
  panel(2.6, 1.3, 2.6, [2.2, 1.9, 4.6], new Color(1, 0.98, 0.95))   // weak panel behind the camera
  panel(3.4, 1.6, 5, [0.6, 2.2, -4.7])                              // light from behind for the edges
  panel(10, 10, 0.6, [0, -3.9, 0])                                  // pale floor

  const generator = new PMREMGenerator(renderer)
  const texture = generator.fromScene(scene, 0.018).texture
  generator.dispose()
  scene.traverse((o) => {
    if (o instanceof Mesh) { o.geometry.dispose(); (o.material as MeshBasicMaterial).dispose() }
  })
  return texture
}
