import * as T from 'three'
import { Visibility, blur, type Sight } from './visibility'
import { lighting, type Scenery, type Surface } from './scenery/lighting'
import type { Art } from './art'
import type { Point } from './data'

export class Atmosphere {
  vision: Visibility
  observers?: Point[]
  night = true
  mode: Sight = 'explored'
  anchor?: Point
  legacyShadow: T.DataTexture
  sight: T.DataTexture
  mini = document.createElement('canvas')
  private params
  private terrainNight: T.Vector3
  private unitNight: T.Vector3
  private zRange: T.Vector2
  constructor(
    private art: Art,
    readonly scenery?: Scenery,
  ) {
    const w = art.world,
      f = w.fog
    this.vision = new Visibility(w)
    this.mini.width = this.vision.width
    this.mini.height = this.vision.height
    const make = (data: Uint8Array, width: number) => {
      const t = new T.DataTexture(data, width, data.length / width, T.RedFormat)
      t.magFilter = t.minFilter = T.LinearFilter
      t.needsUpdate = true
      return t
    }
    this.legacyShadow = make(w.shadow.slice(), w.cols * 4)
    this.zRange = new T.Vector2(w.zFog.Start[0] / 128, w.zFog.End[0] / 128)
    this.sight = make(this.vision.mask.slice(), this.vision.width)
    const argb = (a: number[]) => new T.Vector4(a[1], a[2], a[3], a[0]).divideScalar(255)
    const night = (name: string) => {
      const l = art.model(name).lights[0],
        track = l.animations.find((a) => a.name === 'KLAC')!
      // MDX light keyframes store BGR. Adapt legacy lighting to the sRGB output pass.
      const [b, g, r] = track.values[0]
      return new T.Vector3(r, g, b).lerp(new T.Vector3(1, 1, 1), 0.66)
    }
    this.terrainNight = night('DNCTerrain')
    this.unitNight = night('DNCUnit')
    this.params = {
      worldSize: { value: new T.Vector2(w.cols, w.rows) },
      shadowField: { value: this.legacyShadow },
      visionField: { value: this.sight },
      fogTerrain: { value: argb(f.FoggedTerrain) },
      fogObject: { value: argb(f.FoggedObject) },
      maskColor: { value: argb(f.BlackMaskedTerrain) },
      shadowAlpha: { value: f.ShadowImageColor[0] / 255 },
      lightLand: { value: new T.Vector3(1, 1, 1) },
      lightObj: { value: new T.Vector3(1, 1, 1) },
      haze: { value: new T.Vector2(w.zFog.Start[0] / 128, w.zFog.End[0] / 128) },
    }
  }
  shadows(removed: Set<string>, extra: (Point & { id: string })[]) {
    const art = this.art,
      w = art.world,
      stride = w.cols * 4,
      field = w.shadow.slice()
    const stamps = new Map<string, ImageData>()
    for (const o of [...w.objects, ...w.units, ...extra]) {
      const key = w.specs[o.id].shadowKey
      if (!key || !w.textures[key] || removed.has(o.x + ',' + o.y)) continue
      if (!stamps.has(key)) {
        const c = art.canvas(key)
        stamps.set(key, c.getContext('2d')!.getImageData(0, 0, c.width, c.height))
      }
      const { width, height, data } = stamps.get(key)!
      const ox = Math.floor(o.x * 4 - width / 2),
        oy = Math.floor(o.y * 4 - height / 2)
      for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++) {
          const k = (oy + height - y - 1) * stride + ox + x
          if (ox + x >= 0 && ox + x < stride && k >= 0 && k < field.length)
            field[k] = Math.max(field[k], data[(y * width + x) * 4 + 3])
        }
    }
    this.legacyShadow.image.data!.set(blur(blur(field, stride, 1), stride, 1))
    this.legacyShadow.needsUpdate = true
  }
  update(focus: Point, overview: boolean, practice: boolean, distance: number) {
    const mode = overview || practice ? 'clear' : this.mode
    const night = this.night && !practice
    const { lightLand, lightObj, haze } = this.params
    if (night) {
      lightLand.value.copy(this.terrainNight)
      lightObj.value.copy(this.unitNight)
    } else {
      lightLand.value.setScalar(1)
      lightObj.value.setScalar(1)
    }
    haze.value.copy(this.zRange).multiplyScalar(overview ? 100 : Math.max(1, distance / 17))
    if (!this.vision.update(mode, this.observers ?? [this.anchor || focus], night ? 10.5 : 12))
      return false
    const { width, height } = this.vision
    const bytes = blur(blur(this.vision.mask, width, 2), width, 1)
    this.sight.image.data!.set(bytes)
    this.sight.needsUpdate = true
    const c = this.mini.getContext('2d')!,
      img = c.createImageData(width, height)
    for (let i = 0; i < bytes.length; i++) {
      const x = i % width,
        y = height - 1 - Math.floor(i / width)
      img.data[(y * width + x) * 4 + 3] = 255 - bytes[i]
    }
    c.putImageData(img, 0, 0)
    return true
  }
  apply(material: T.Material, kind: Surface, tile = '') {
    if (material.userData.atmosphere) return
    material.userData.atmosphere = true
    const detail = this.scenery
    const object = kind === 'object' || kind === 'tree' || kind === 'bark'
    material.customProgramCacheKey = () => kind + (detail ? '-viewer' : '')
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.params)
      detail?.prepare(shader, kind, tile)
      shader.vertexShader =
        'uniform vec2 worldSize; varying vec2 mapCoord;\n' +
        shader.vertexShader.replace(
          '#include <project_vertex>',
          `
        #include <project_vertex>
        vec4 mapPosition = vec4(transformed,1.);
        #ifdef USE_INSTANCING
          mapPosition=instanceMatrix*mapPosition;
        #endif
        vec3 pointOnMap=(modelMatrix*mapPosition).xyz;
        mapCoord=pointOnMap.xy/worldSize;
        ${detail ? 'sceneryPosition=pointOnMap;' : ''}
      `,
        )
      shader.fragmentShader =
        `
        varying vec2 mapCoord;
        uniform sampler2D visionField,shadowField;
        uniform vec4 fogTerrain,fogObject,maskColor;
        uniform vec3 lightLand,lightObj;
        uniform float shadowAlpha;
        uniform vec2 haze;
      ` +
        shader.fragmentShader.replace(
          '#include <colorspace_fragment>',
          `
        #include <colorspace_fragment>
        float visibility=texture2D(visionField,mapCoord).r;
        vec3 c=gl_FragColor.rgb;
        ${detail ? lighting(kind) + ' else ' : ''}{
          ${kind === 'land' || kind === 'soil' || kind === 'lawn' ? 'c*=1.-shadowAlpha*texture2D(shadowField,mapCoord).r;' : ''}
          ${
            object
              ? 'c*=lightObj;'
              : `
            c*=lightLand;
            float dusk=1.-lightLand.r;
            c+=dusk*vec3(.025,.075,.20);
            ${kind === 'water' ? 'c+=vec3(.026,.06,.128)*smoothstep(.05,.4,gl_FragColor.a)*(1.-smoothstep(.62,.95,gl_FragColor.a));' : ''}
          `
          }
        }
        vec3 dim=${object ? 'c*fogObject.rgb' : 'mix(c,fogTerrain.rgb,fogTerrain.a)'};
        c=mix(dim,c,smoothstep(.5,1.,visibility));
        c=mix(maskColor.rgb,c,smoothstep(.0,.5,visibility));
        gl_FragColor.rgb=c*(1.-smoothstep(haze.x,haze.y,gl_FragCoord.z/gl_FragCoord.w));
        ${kind === 'foam' ? 'gl_FragColor.a*=smoothstep(.5,1.,visibility);' : ''}
      `,
        )
    }
  }
}
