import * as T from 'three'
import type { World } from '../data'
import type { Skies } from './light'

// A small seamless tile packs a wave normal in RG, a soft reflection mask
// in B and the web of refracted light on the stream bed in A.
function currentTexture() {
  const N = 256,
    pixels = N * N,
    mask = N - 1
  let seed = 23579
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
  const fade = (a: number) => a * a * (3 - 2 * a)
  const index = (x: number, y: number) => (x & mask) + N * (y & mask)
  const channel = (v: number) => Math.round(255 * Math.min(1, Math.max(0, v)))
  function band(n: number) {
    const grid = Float32Array.from({ length: n * n }, random)
    const result = new Float32Array(pixels)
    for (let i = 0; i < pixels; i++) {
      const x = ((i & mask) * n) / N,
        y = (Math.floor(i / N) * n) / N
      const a = Math.floor(x),
        b = (a + 1) % n,
        c = Math.floor(y) * n,
        d = (c + n) % (n * n)
      const u = fade(x - a),
        v = fade(y - Math.floor(y))
      result[i] =
        (1 - v) * (grid[a + c] * (1 - u) + grid[b + c] * u) +
        v * (grid[a + d] * (1 - u) + grid[b + d] * u)
    }
    return result
  }

  const broad = band(7),
    chop = band(19),
    fine = band(44),
    height = new Float32Array(pixels)
  for (let i = 0; i < pixels; i++) height[i] = chop[i] * 0.67 + fine[i] * 0.33

  // Warp the nearest two cell distances to bend the light into broken arcs.
  const n = 10,
    sites = Float32Array.from({ length: n * n * 2 }, () => 0.14 + 0.72 * random())
  const data = new Uint8Array(4 * pixels)
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const i = index(x, y),
        k = i * 4
      const u = (x * n) / N + 0.48 * broad[i] + 0.21 * chop[i]
      const v = (y * n) / N + 0.48 * broad[index(x + 71, y + 35)] + 0.21 * chop[index(x - 88, y - 11)]
      const a = Math.floor(u),
        b = Math.floor(v)
      let first = 10,
        second = 10
      for (let sy = b - 1; sy <= b + 1; sy++)
        for (let sx = a - 1; sx <= a + 1; sx++) {
          const p = 2 * (((sx + n) % n) + n * ((sy + n) % n))
          const dx = u - sx - sites[p],
            dy = v - sy - sites[p + 1],
            d = dx * dx + dy * dy
          if (d < first) {
            second = first
            first = d
          } else if (d < second) second = d
        }
      data[k] = channel(0.5 + 2.3 * (height[index(x - 1, y)] - height[index(x + 1, y)]))
      data[k + 1] = channel(0.5 + 2.3 * (height[index(x, y - 1)] - height[index(x, y + 1)]))
      data[k + 2] = channel(broad[i] * 0.76 + chop[i] * 0.24)
      data[k + 3] = channel(Math.exp(-13 * (Math.sqrt(second) - Math.sqrt(first))))
    }
  const texture = new T.DataTexture(data, N, N)
  texture.wrapS = texture.wrapT = T.RepeatWrapping
  texture.generateMipmaps = true
  texture.magFilter = T.LinearFilter
  texture.minFilter = T.LinearMipmapLinearFilter
  texture.needsUpdate = true
  return texture
}

const shade = /* glsl */ `
  // Two advected samples crossfade where the flow map would stretch.
  // Opposing wind ripples are independent of the cycle and the camera.
  vec2 p=streamPosition.xy;
  float depth=streamPosition.z;
  float phase=fract(streamTime*.32);
  vec2 speed=streamMotion.xy*.94;
  vec2 scaleUV=vec2(.24,.34);
  vec4 flowA=texture2D(streamTile,(p-speed*(phase-.5))*scaleUV);
  vec4 flowB=texture2D(streamTile,(p-speed*(fract(phase+.5)-.5))*scaleUV);
  vec4 flow=mix(flowA,flowB,smoothstep(0.,1.,abs(2.*phase-1.)));
  vec4 wind=texture2D(streamTile,p*vec2(.116,.263)+vec2(.006,.019)*streamTime+.034*flow.rg);
  vec4 ripple=texture2D(streamTile,p*vec2(.32,.59)+vec2(-.025,.043)*streamTime+.038*wind.rg);
  vec2 wave=(flow.rg-.5)*.49+(wind.rg-.5)*.34+(ripple.rg-.5)*.17;

  // Depth is interpolated on exactly the same triangles as the river bed.
  // Convert to lateral distance for foam so steep banks also get a fine rim.
  float bank=depth/max(.19,streamMotion.z);
  float aa=min(.046,.5*fwidth(bank));
  float pixel=fwidth(p.x)+fwidth(p.y);
  if(depth<=0.) discard;
  // Let wavelets arrive in groups. Gaps between them leave the wet soil
  // visible, instead of tracing the triangular bank with a continuous line.
  float setMask=smoothstep(.41,.66,.54*flow.b+.46*wind.b);
  float flecks=smoothstep(.29,.70,.57*ripple.b+.27*ripple.a+.16*flow.b);
  float crest=.068+.031*sin(wind.b*8.+streamTime*2.2)
              +.144*(ripple.b-.5)+.103*(flow.b-.5)+.037*(ripple.r-.5);
  float wash=1.-smoothstep(.0,.069+aa,abs(bank-crest));
  float lace=1.-smoothstep(.0,.048+aa,abs(bank-crest-.13+.09*wind.b));
  float froth=wash*setMask*(.18+.45*flecks)+lace*.38*flecks*(1.-setMask);
  froth*=smoothstep(.035,.24,streamMotion.z)*(1.-smoothstep(.11,.26,depth));
  depth*=1.+(.37*(ripple.b-.5)+.22*(flow.b-.5))*(1.-smoothstep(.07,.43,depth));
  // The bank picks up reflected leaves. Offshore the colour shifts through
  // green jade to cool blue, with less bottom light reaching the surface.
  vec3 pools=mix(vec3(.115,.521,.458),vec3(.014,.275,.328),smoothstep(.0,.49,depth));
  pools=mix(pools,vec3(.018,.089,.208),smoothstep(.26,1.26,depth));
  pools*=.86+.26*wind.b+.27*wave.y;
  float caustic=flow.a*(.12+.88*wind.b)+wind.a*.26;
  pools+=vec3(.086,.123,.094)*caustic*(1.-smoothstep(.22,1.24,depth));
  pools+=vec3(.046,.057,.098)*smoothstep(.51,.81,wind.b*.57+flow.b*.43);
  diffuseColor.rgb=mix(pools,vec3(.55,.89,.83),froth);
  diffuseColor.a=mix(.077+.8*(1.-exp(-2.19*depth)),.85,froth)*smoothstep(.0,.014,depth);

  // Only the direct light can produce sparkles. Fade tiny glints at a distance.
  float tip=.51*wind.g+.26*flow.r+.23*ripple.g;
  float glint=smoothstep(.643,.759,tip)*smoothstep(.38,.67,ripple.b);
  float drift=smoothstep(.79,.94,flow.a)*smoothstep(.60,.79,wind.b)*smoothstep(.48,.77,ripple.b);
  float sparkle=(.79*glint+.36*drift+.12*smoothstep(.66,.84,wind.g)*flow.b)*
                (1.-smoothstep(.038,.12,pixel))*smoothstep(.02,.16,depth);
`

function streamMaterial(texture: T.DataTexture, seconds: { value: number }, air?: Pick<Skies, 'apply'>) {
  // Keep Three's standard shadow pass, hemisphere lighting and colour management.
  const material = new T.MeshLambertMaterial({ transparent: true, depthWrite: false })
  air?.apply(material, 'water')
  const lighting = material.onBeforeCompile
  const cacheKey = material.customProgramCacheKey()
  material.customProgramCacheKey = () => cacheKey + '/stream'
  material.onBeforeCompile = (shader, renderer) => {
    shader.uniforms.streamTile = { value: texture }
    shader.uniforms.streamTime = seconds
    const varyings = 'varying vec3 streamPosition, streamMotion;\n'
    shader.vertexShader =
      varyings +
      'attribute vec4 currentData;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
       streamPosition=vec3(transformed.xy,currentData.z);
       streamMotion=currentData.xyw;`,
      )
    shader.fragmentShader =
      varyings +
      'uniform sampler2D streamTile; uniform float streamTime;\n' +
      shader.fragmentShader
        .replace('#include <map_fragment>', shade)
        .replace(
          '#include <normal_fragment_maps>',
          `
          #include <normal_fragment_maps>
          normal=normalize(normal+mat3(viewMatrix)*vec3(wave,0.));`,
        )
        .replace(
          '#include <opaque_fragment>',
          `
          vec3 sunlight=reflectedLight.directDiffuse/max(diffuseColor.rgb,vec3(.006));
          outgoingLight+=sunlight*vec3(.91,1.06,1.24)*sparkle;
          #include <opaque_fragment>`,
        )
    // Apply the editor's cloud shadows and boundary dimming to the glints too.
    lighting.call(material, shader, renderer)
  }
  return material
}

export class Water {
  private readonly seconds = { value: 0 }
  private readonly texture = currentTexture()
  private readonly material: T.MeshLambertMaterial
  private readonly geometry = new T.BufferGeometry()
  private readonly mesh: T.Mesh<T.BufferGeometry, T.MeshLambertMaterial>
  private readonly current: T.BufferAttribute
  private readonly triangles: T.BufferAttribute

  constructor(
    scene: T.Scene,
    private readonly w: World,
    air?: Pick<Skies, 'apply'>,
  ) {
    this.material = streamMaterial(this.texture, this.seconds, air)
    this.mesh = new T.Mesh(this.geometry, this.material)
    const { cols, rows } = w,
      stride = cols + 1,
      n = stride * (rows + 1)
    const positions = new Float32Array(n * 3),
      normals = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) {
      positions[i * 3] = i % stride
      positions[i * 3 + 1] = Math.floor(i / stride)
      normals[i * 3 + 2] = 1
    }
    const Index = n < 65536 ? Uint16Array : Uint32Array
    this.triangles = new T.BufferAttribute(new Index(cols * rows * 6), 1).setUsage(T.DynamicDrawUsage)
    this.current = new T.BufferAttribute(new Float32Array(n * 4), 4).setUsage(T.DynamicDrawUsage)
    this.geometry.setIndex(this.triangles)
    this.geometry.setAttribute('position', new T.BufferAttribute(positions, 3))
    this.geometry.setAttribute('normal', new T.BufferAttribute(normals, 3))
    this.geometry.setAttribute('currentData', this.current)
    this.mesh.name = 'stream'
    this.mesh.receiveShadow = true
    this.mesh.renderOrder = -1
    this.rebuild()
    scene.add(this.mesh)
  }

  rebuild() {
    const { cols, rows, height: h } = this.w,
      stride = cols + 1
    const triangles = this.triangles.array
    let count = 0
    for (let y = 0; y <= rows; y++)
      for (let x = 0; x <= cols; x++) {
        const i = y * stride + x
        // Project a gentle southward current along the local bank. A small
        // easterly component also gives horizontal channels a stable direction.
        const dx = 0.5 * (h[x < cols ? i + 1 : i] - h[x > 0 ? i - 1 : i])
        const dy = 0.5 * (h[y < rows ? i + stride : i] - h[y > 0 ? i - stride : i])
        const slope2 = dx * dx + dy * dy
        const perpendicular = (0.18 * dx - dy) / (0.014 + slope2)
        const vx = 0.18 - dx * perpendicular,
          vy = -1 - dy * perpendicular
        const speed = 1 / Math.sqrt(vx * vx + vy * vy + 0.065)
        this.current.setXYZW(i, vx * speed, vy * speed, -h[i], Math.sqrt(slope2))
        if (x === cols || y === rows) continue
        const shared = h[i + 1] < 0 || h[i + stride] < 0
        if (shared || h[i] < 0) {
          triangles[count++] = i
          triangles[count++] = i + 1
          triangles[count++] = i + stride
        }
        if (shared || h[i + stride + 1] < 0) {
          triangles[count++] = i + stride
          triangles[count++] = i + 1
          triangles[count++] = i + stride + 1
        }
      }
    this.mesh.visible = count > 0
    this.geometry.setDrawRange(0, count)
    if (!count) return
    this.triangles.clearUpdateRanges()
    this.triangles.addUpdateRange(0, count)
    this.triangles.needsUpdate = true
    this.current.needsUpdate = true
  }

  update(time: number) {
    this.seconds.value = time
  }

  dispose() {
    this.mesh.removeFromParent()
    this.geometry.dispose()
    this.material.dispose()
    this.texture.dispose()
  }
}
