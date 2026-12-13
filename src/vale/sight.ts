import * as T from 'three'

// Low-resolution depth/coverage mask for scenery in front of a preview model.
// Keeping it separate from the sun pass preserves grounded cast shadows.
const W = 384,
  H = 256
export class Sight {
  private mask = new Uint8Array(W * H * 2)
  private map = new T.DataTexture(this.mask, W, H, T.RGFormat)
  private view = new T.Vector2()
  private active = { value: false }
  private previous = ''
  constructor() {
    this.map.minFilter = this.map.magFilter = T.LinearFilter
    this.map.needsUpdate = true
  }
  update(camera: T.PerspectiveCamera, renderer: T.WebGLRenderer, feet: T.Vector3[]) {
    this.active.value = feet.length > 0
    if (!feet.length) return
    renderer.getDrawingBufferSize(this.view)
    const key = [
      camera.position.x,
      camera.position.y,
      camera.position.z,
      camera.aspect,
      ...feet.map((p) => p.x + 137 * p.y + p.z),
    ]
      .map((n) => n.toFixed(4))
      .join('/')
    if (key === this.previous) return
    this.previous = key
    this.mask.fill(0)
    const point = new T.Vector3()
    for (const p of feet) {
      point.copy(p)
      point.z += 0.47
      point.applyMatrix4(camera.matrixWorldInverse)
      const t = -point.z
      if (t <= 0) continue
      point.applyMatrix4(camera.projectionMatrix)
      const x = (point.x + 1) * W * 0.5,
        y = (point.y + 1) * H * 0.5
      const rx = (W * 0.67 * camera.projectionMatrix.elements[0]) / (2 * t)
      const ry = (H * 0.88 * camera.projectionMatrix.elements[5]) / (2 * t)
      for (let j = Math.max(0, Math.floor(y - ry)); j < Math.min(y + ry, H); j++) {
        for (let i = Math.max(0, Math.floor(x - rx)); i < Math.min(x + rx, W); i++) {
          const k = (i + j * W) * 2
          const fade = Math.min(1, (1 - ((i + 0.5 - x) / rx) ** 2 - ((j + 0.5 - y) / ry) ** 2) * 2.85)
          if (fade * 255 > this.mask[k]) {
            this.mask[k] = Math.round(fade * 255)
            this.mask[k + 1] = Math.min(255, Math.round(t * 2))
          }
        }
      }
    }
    this.map.needsUpdate = true
  }
  patch(s: T.WebGLProgramParametersWithUniforms) {
    Object.assign(s.uniforms, {
      sightMask: { value: this.map },
      viewSize: { value: this.view },
      protectUnits: this.active,
    })
    s.fragmentShader =
      'uniform sampler2D sightMask; uniform vec2 viewSize; uniform bool protectUnits;\n' +
      s.fragmentShader.replace(
        '#include <clipping_planes_fragment>',
        `
    #include <clipping_planes_fragment>
    if(protectUnits){
      vec2 covered=texture2D(sightMask,gl_FragCoord.xy/viewSize).rg;
      float noise=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))));
      if(covered.r*.998>noise && 1./gl_FragCoord.w < covered.g*127.5-.15) discard;
    }`,
      )
  }
}
