import {
  Color, DoubleSide, FrontSide, MeshPhysicalMaterial, MeshStandardMaterial, type Material, type Mesh, type Object3D,
} from 'three'

export type Finish = {
  kind: 'gloss' | 'tortoise' | 'metal' | 'matte' | 'fabric' | 'soft' | 'pad' | 'tint' | 'mirror'
  color: string
  colorB?: string
  roughness?: number
  opacity?: number
  opacityB?: number
}
/** Part name in the model (frame, lens, strap ...) -> finish. */
export type Look = Record<string, Finish>

const NOISE = /* glsl */ `
float hash3(vec3 p){ p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise3(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.-2.*f);
  return mix(mix(mix(hash3(i),hash3(i+vec3(1,0,0)),f.x),mix(hash3(i+vec3(0,1,0)),hash3(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(hash3(i+vec3(0,0,1)),hash3(i+vec3(1,0,1)),f.x),mix(hash3(i+vec3(0,1,1)),hash3(i+vec3(1,1,1)),f.x),f.y),f.z); }
`

function build(finish: Finish): Material {
  const color = new Color(finish.color)
  const second = new Color(finish.colorB ?? finish.color)
  switch (finish.kind) {
    case 'gloss':
      return new MeshPhysicalMaterial({ color, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.06 })
    case 'tortoise': {
      const material = new MeshPhysicalMaterial({ color, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.06 })
      material.defines = { ...material.defines, USE_UV: '' }
      material.onBeforeCompile = (shader) => {
        shader.uniforms.uB = { value: second }
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nattribute vec3 rest;\nvarying vec3 vPart;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPart = rest;')
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', `#include <common>\nvarying vec3 vPart;\nuniform vec3 uB;\n${NOISE}`)
          .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
            vec3 q = vPart * vec3(.11, .15, .075);
            q += 1.5 * vec3(noise3(q * 1.3 + 4.), noise3(q * 1.3 + 9.), noise3(q * 1.3 + 2.));
            float patchy = noise3(q) * .62 + noise3(q * 2.3 + 7.) * .28 + noise3(q * 5.) * .1;
            float amber = smoothstep(.45, .66, patchy);
            diffuseColor.rgb = mix(diffuseColor.rgb, uB, amber * .85);`)
      }
      material.customProgramCacheKey = () => 'tortoise'
      return material
    }
    case 'metal':
      return new MeshStandardMaterial({ color, metalness: 1, roughness: finish.roughness ?? 0.22 })
    case 'matte':
      return new MeshPhysicalMaterial({ color, roughness: 0.5, clearcoat: 0.18, clearcoatRoughness: 0.45 })
    case 'soft':
      return new MeshStandardMaterial({ color, roughness: 0.96 })
    case 'pad':
      return new MeshPhysicalMaterial({ color, roughness: 0.25, transparent: true, opacity: 0.5, clearcoat: 0.6 })
    case 'fabric': {
      const material = new MeshStandardMaterial({ color, roughness: 0.88 })
      material.onBeforeCompile = (shader) => {
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nattribute vec3 rest;\nvarying vec3 vPart;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPart = rest;')
        // Fine woven lines along the strap; they fade out when they get smaller than a pixel.
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vPart;')
          .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
            float row = vPart.y * 1.15;
            float seen = 1. - smoothstep(.25, .7, fwidth(row));
            float rib = .5 + .5 * cos(row * 6.28318);
            diffuseColor.rgb *= 1. - .3 * seen * (1. - rib);
            float edgeLine = smoothstep(.5, .0, abs(abs(vPart.y + 2.) - 14.));
            diffuseColor.rgb *= 1. - .28 * edgeLine;`)
      }
      material.customProgramCacheKey = () => 'fabric'
      return material
    }
    case 'tint':
    case 'mirror': {
      const mirror = finish.kind === 'mirror'
      const material = new MeshPhysicalMaterial({
        color, side: mirror ? FrontSide : DoubleSide, transparent: !mirror, depthWrite: mirror,
        metalness: mirror ? 0.92 : 0, roughness: mirror ? 0.1 : 0.05,
        clearcoat: 1, clearcoatRoughness: 0.03,
      })
      material.defines = { ...material.defines, USE_UV: '' }
      material.onBeforeCompile = (shader) => {
        shader.uniforms.uB = { value: second }
        shader.uniforms.uFade = { value: [finish.opacity ?? 1, finish.opacityB ?? 1] }
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nvarying float vOutside;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvOutside = smoothstep(-.15, .15, normal.z);')
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\nuniform vec3 uB;\nuniform float uFade[2];\nvarying float vOutside;')
          .replace('#include <color_fragment>', mirror
            ? /* glsl */ `#include <color_fragment>
              float height = 1. - vUv.y;
              float turned = 1. - abs(dot(normalize(vNormal), normalize(vViewPosition)));
              float blend = clamp(smoothstep(.95, .1, height) * .85 + turned * .55 + (vUv.x - .5) * .25, 0., 1.);
              diffuseColor.rgb = mix(diffuseColor.rgb, uB, blend);
              // The inside of a mirror lens is dark: the coating is on the outside.
              diffuseColor.rgb = mix(diffuseColor.rgb * .16 + vec3(.012), diffuseColor.rgb, vOutside);`
            : /* glsl */ `#include <color_fragment>
              float down = smoothstep(.85, .1, 1. - vUv.y);
              diffuseColor.rgb = mix(diffuseColor.rgb, uB, down);
              diffuseColor.a = mix(uFade[0], uFade[1], down);`)
        if (!mirror) {
          // A reflection on glass is not see-through, however light the lens is.
          shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', /* glsl */ `
            float shine = clamp(dot(max(outgoingLight - totalDiffuse, 0.), vec3(.3, .5, .2)), 0., 1.);
            diffuseColor.a = mix(diffuseColor.a, 1., shine);
            #include <opaque_fragment>`)
        }
      }
      material.customProgramCacheKey = () => finish.kind
      return material
    }
  }
}

/** Puts the finishes on the named parts. Old materials are freed. */
export function applyLook(root: Object3D, look: Look) {
  root.traverse((object) => {
    const mesh = object as Mesh
    if (!mesh.isMesh) return
    const finish = look[mesh.name]
    if (!finish) throw new Error(`No finish for part "${mesh.name}"`)
    const key = JSON.stringify(finish)
    if (mesh.userData.finish === key) return
    const old = mesh.material as Material
    mesh.material = build(finish)
    mesh.userData.finish = key
    old.dispose()
  })
}
