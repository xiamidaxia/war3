import * as T from 'three'
import { Sight } from './sight'
import { type Draft, SIZE, START, SIDE } from './world'

// Static contact shadows anchor the scenery on rolling ground, even when the
// orthographic sun shadow covers the whole map at reduced texel density.
const scale = 8,
  resolution = SIZE * scale
export class Skies {
  private occlusion = new Uint8Array(resolution ** 2)
  private texture = new T.DataTexture(this.occlusion, resolution, resolution, T.RedFormat)
  sight = new Sight()
  private darkness = { value: 0 }
  private localLight = new Uint8Array(resolution ** 2 * 2)
  private glow = new T.DataTexture(this.localLight, resolution, resolution, T.RGFormat)
  private clock = { value: 0 }
  private preview = { value: 0 }
  private overview = { value: 0 }
  private sun = new T.DirectionalLight()
  private sky = new T.HemisphereLight()
  private tint = new T.Color()
  private fog = new T.Fog(0xb3d1cc, 20, 44)
  constructor(scene: T.Scene) {
    this.glow.minFilter = this.glow.magFilter = T.LinearFilter
    this.texture.minFilter = this.texture.magFilter = T.LinearFilter
    scene.fog = this.fog
    scene.background = this.tint
    this.sky.position.set(0, 0, 1)
    const key = this.sun
    key.castShadow = true
    key.shadow.mapSize.set(2048, 2048)
    key.shadow.bias = -0.0001
    key.shadow.normalBias = 0.014
    key.shadow.radius = 1.7
    key.shadow.camera.near = 1
    key.shadow.camera.far = 165
    scene.add(this.sky, key, key.target)
    this.setLight(0)
  }
  private phase = 0
  setLight(phase: number) {
    this.phase = phase
    this.darkness.value = phase * 0.5
    const [upper, lower, ambient, light, power, haze] = [
      [0xc0ddff, 0xa2c3dd, 1.39, 0xfff1d6, 3.13, 0x8daeba],
      [0xa5b0ec, 0xd9a785, 1.08, 0xffa95f, 3.92, 0xe0a692],
      [0x8798d7, 0x8170b1, 0.76, 0x88b7ff, 1.25, 0x396086],
    ][phase]
    this.sky.color.setHex(upper)
    this.sky.groundColor.setHex(lower)
    this.sky.intensity = ambient
    this.sun.color.setHex(light)
    this.sun.intensity = power
    this.fog.color.setHex(haze)
    this.tint.copy(this.fog.color)
  }
  update(
    x: number,
    y: number,
    distance: number,
    aspect: number,
    time: number,
    check: boolean,
    far: boolean,
  ) {
    this.clock.value = time
    this.preview.value = +check
    this.overview.value = +far
    const shadow = this.sun.shadow.camera
    const radius = Math.ceil(Math.min(43, Math.max(10, distance * Math.max(0.69, 0.48 * aspect))))
    if (shadow.right !== radius) {
      shadow.left = shadow.bottom = -radius
      shadow.right = shadow.top = radius
      shadow.updateProjectionMatrix()
    }
    const pitch = this.phase === 1 ? 9 : 13
    this.sun.target.position.set(x, y, 0.35)
    this.sun.position.set(x - 44, y + 6, pitch * 3)
    this.fog.near = distance * (far ? 1.22 : 0.99)
    this.fog.far = distance * (far ? 1.95 : 1.85) + 1
  }
  shade(d: Draft) {
    const data = this.occlusion
    data.fill(0)
    for (const o of d.items) {
      const r =
        { tree: 1.66, lodge: 1.75, shrine: 1.52, stone: 0.82, flowers: 0, fern: 0, reed: 0, bridge: 0 }[
          o.kind
        ] *
        o.size *
        scale
      if (!r) continue
      const cx = o.x * scale - 0.5,
        cy = o.y * scale - 0.5
      for (let j = Math.max(0, Math.ceil(cy - r)); j <= Math.min(resolution - 1, cy + r); j++)
        for (let i = Math.max(0, Math.ceil(cx - r)); i <= Math.min(resolution - 1, cx + r); i++) {
          const k = j * resolution + i
          const s = Math.max(0, 1 - ((i - cx) ** 2 + (j - cy) ** 2) / (r * r))
          data[k] += (255 - data[k]) * 0.76 * s * s
        }
    }
    const light = this.localLight
    light.fill(0)
    for (const o of d.items) {
      const lightSpot = (x: number, y: number, r: number, cold = false) => {
        const radius = r * scale,
          cs = Math.cos(o.angle),
          sn = Math.sin(o.angle)
        const cx = (o.x + cs * x - sn * y) * scale - 0.5,
          cy = (o.y + cs * y + sn * x) * scale - 0.5
        for (
          let j = Math.max(0, Math.ceil(cy - radius));
          j <= Math.min(resolution - 1, cy + radius);
          j++
        )
          for (
            let i = Math.max(0, Math.ceil(cx - radius));
            i <= Math.min(resolution - 1, cx + radius);
            i++
          ) {
            const k = 2 * (j * resolution + i) + Number(cold)
            const a = Math.max(0, 1 - Math.hypot(i - cx, j - cy) / radius)
            light[k] += (255 - light[k]) * a * a
          }
      }
      if (o.kind === 'lodge') lightSpot(0.06 * o.size, -1.01 * o.size, 2.43 * o.size)
      if (o.kind === 'shrine') lightSpot(0, 0, 2.49 * o.size, true)
      if (o.kind === 'bridge')
        for (const sign of [-1, 1]) lightSpot((o.size / 2 - 0.21) * sign, sign * 0.75, 2.11)
    }
    this.glow.needsUpdate = true
    this.texture.needsUpdate = true
  }
  apply(mat: T.Material, kind: 'land' | 'object' | 'foam' | 'water') {
    const ground = kind === 'land'
    const apply = mat.onBeforeCompile,
      key = mat.customProgramCacheKey()
    mat.customProgramCacheKey = () => key + '/daylight/' + kind
    mat.onBeforeCompile = (s, renderer) => {
      apply.call(mat, s, renderer)
      if (kind === 'object') this.sight.patch(s)
      Object.assign(s.uniforms, {
        shadeTex: { value: this.texture },
        glowMap: { value: this.glow },
        nightFall: this.darkness,
        cloudClock: this.clock,
        testing: this.preview,
        farView: this.overview,
      })
      s.vertexShader =
        'varying vec3 valleyPos;varying float aboveBase;\n' +
        s.vertexShader.replace(
          '#include <project_vertex>',
          `
        vec4 landscape=vec4(transformed,1.);
        #ifdef USE_INSTANCING
          landscape=instanceMatrix*landscape;
        #endif
        valleyPos=(modelMatrix*landscape).xyz;aboveBase=position.z;
        #include <project_vertex>`,
        )
      s.fragmentShader =
        'varying vec3 valleyPos;varying float aboveBase;uniform sampler2D shadeTex,glowMap;uniform float nightFall,cloudClock,testing,farView;\n' +
        s.fragmentShader.replace(
          '#include <opaque_fragment>',
          `
        vec2 place=valleyPos.xy;
        vec2 windP=place*.29+cloudClock*vec2(-.037,.019);
        float clouds=smoothstep(.13,1.8, sin(windP.y+cos(windP.x*1.3))+cos(windP.x*.82+windP.y*.72));
        outgoingLight*=mix(vec3(1.),vec3(.51,.64,.82),clouds);
        ${
          ground
            ? `float contact=texture2D(shadeTex,place/${SIZE}.).r;
          outgoingLight*=1.-contact*vec3(1.,.93,.81);`
            : ''
        }
        vec2 valeBounce=texture2D(glowMap,place/${SIZE}.).rg;
        float flicker=.95+.05*sin(cloudClock*3.+place.x*1.14);
        vec3 localTint=vec3(1.,.417,.072)*valeBounce.r*flicker+vec3(.08,.65,1.)*valeBounce.g;
        outgoingLight+=localTint*(.105+nightFall*.71)*(.32+diffuseColor.rgb*1.65)${kind === 'object' ? '*(1.-smoothstep(.35,1.85,aboveBase))' : ''};
        vec2 b=abs(place-vec2(${START + SIDE / 2}.))-${SIDE / 2}.;
        float edge=max(b.x,b.y);
        outgoingLight*=1.-smoothstep(0.,.24,edge)*(.36+.39*farView);
        outgoingLight=mix(outgoingLight,vec3(dot(outgoingLight,vec3(.24,.66,.10))*.72),testing*.25);
        #include <opaque_fragment>`,
        )
    }
  }
}
