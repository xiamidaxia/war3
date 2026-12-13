import * as T from 'three'
import type { Atmosphere } from '../atmosphere'
import type { World } from '../data'
import { makePattern, noiseField, textureSize, type Pattern } from './surface-patterns'

export type GroundStyle = {
  pattern: Pattern
  // sRGB swatches for depressions, exposed patches and flecks.
  shade: number
  light: number
  accent: number
  span: number
  relief: number
  contrast: number
  tracks?: boolean
}
const style = (
  pattern: Pattern,
  shade: number,
  light: number,
  accent: number,
  span: number,
  relief = 1,
  contrast = 1,
): GroundStyle => ({ pattern, shade, light, accent, span, relief, contrast })

// Tuning is independent of the map format. A game can use its own terrain IDs
// and pass a separate dictionary to createGround without changing the shader.
export const surfaceLibrary = {
  meadow: style('sward', 0x174e3d, 0x65aa55, 0xa8bd63, 5.1, 0.95, 1.27),
  moss: style('sward', 0x0e3c35, 0x358448, 0x69a04f, 5.7, 1.02, 1.42),
  verge: style('sward', 0x32583a, 0x81994f, 0xa8ae63, 4.7, 0.91, 1.22),
  crop: style('sward', 0x837031, 0xd0b553, 0xe8ce70, 4.8, 0.9, 1.4),
  earth: { ...style('earth', 0x71594c, 0xbc9e7c, 0x999183, 5.6, 1, 1.03), tracks: true },
  mud: style('earth', 0x4b403d, 0x907560, 0x807970, 4.8, 1.1, 1.26),
  rock: style('slate', 0x514b47, 0xa49a88, 0x829397, 4.8, 1.12, 1.27),
  crag: style('slate', 0x4a4237, 0x998568, 0x9a8c74, 5.5, 1.3, 1.6),
  pavers: style('cobbles', 0x5d5850, 0xb5a891, 0x98998d, 4.2, 1.05, 1.33),
  flagged: style('cobbles', 0x858483, 0xc1b9a3, 0xb6ad9f, 5, 0.8, 1.1),
  snow: style('snow', 0xb7ccd9, 0xf5f8fa, 0xf4fcff, 4.5, 0.72, 0.66),
  frost: style('snow', 0x869f9b, 0xd7e4e6, 0xdfe9e4, 3.6, 0.77, 0.9),
  tundra: style('sward', 0x536548, 0x93a16d, 0xbcbb94, 3.6, 0.88, 1.18),
  ice: style('slate', 0x739cad, 0xafd3e0, 0xc8ecf1, 7, 0.7, 0.62),
  midnightIce: style('slate', 0x38536a, 0x7593a6, 0x9cb6c6, 6.8, 0.81, 0.96),
  winterEarth: style('earth', 0x675c52, 0xb09f8e, 0xaaa7a3, 4.5, 1, 1.16),
  shale: style('slate', 0x495063, 0x8ba0af, 0xb8b9b3, 4.7, 1.25, 1.32),
  darkPavers: style('cobbles', 0x384050, 0x747f8c, 0x8d9caa, 4.6, 0.87, 1.24),
}

const s = surfaceLibrary
export const terrainStyles: Readonly<Record<string, GroundStyle>> = {
  Lgrs: s.meadow,
  Lgrd: s.moss,
  Ldrt: s.earth,
  Ldro: s.mud,
  Ldrg: s.verge,
  Lrok: s.rock,
  Vgrs: s.meadow,
  Vgrt: s.moss,
  Vdrt: s.earth,
  Vdrr: s.mud,
  Vrck: s.rock,
  Vcrp: s.crop,
  Vcbp: s.pavers,
  Vstp: s.flagged,
  Yhdg: s.moss,
  Ysqd: s.flagged,
  Yrtl: s.pavers,
  Wdrt: s.winterEarth,
  Wdro: s.mud,
  Wsng: s.frost,
  Wrok: s.shale,
  Wgrs: s.tundra,
  Wsnw: s.snow,
  Idrt: s.winterEarth,
  Idtr: s.shale,
  Idki: s.midnightIce,
  Ibkb: s.darkPavers,
  Irbk: s.darkPavers,
  Itbk: s.flagged,
  Iice: s.ice,
  Ibsq: s.darkPavers,
  Isnw: s.snow,
}

type GroundData = Pick<World, 'cols' | 'rows' | 'terrain' | 'tile' | 'height' | 'waterHeights' | 'wet'>

// Fit a centre line to each neighbourhood of painted road. Project the
// centroid onto its short axis. A vector (rather than a signed distance)
// interpolates continuously even when the path turns back on itself.
function traceRoads(w: GroundData, roads: boolean[], field: T.BufferAttribute) {
  const { cols, rows, tile } = w,
    stride = cols + 1
  field.array.fill(0)
  for (let y = 0; y <= rows; y++)
    for (let x = 0; x <= cols; x++) {
      const i = y * stride + x
      // Extend the distance one vertex beyond the shoulder so a rut never
      // doubles back when its direction is interpolated into the grass.
      const road = roads[tile[i]]
      if (
        !road &&
        !(
          (y > 0 && roads[tile[i - stride]]) ||
          (y < rows && roads[tile[i + stride]]) ||
          (x > 0 && roads[tile[i - 1]]) ||
          (x < cols && roads[tile[i + 1]])
        )
      )
        continue
      let weight = 0,
        cx = 0,
        cy = 0,
        xx = 0,
        yy = 0,
        xy = 0
      for (let b = Math.max(0, y - 3); b <= Math.min(rows, y + 3); b++)
        for (let a = Math.max(0, x - 3); a <= Math.min(cols, x + 3); a++) {
          if (!roads[tile[b * stride + a]]) continue
          const dx = a - x,
            dy = b - y,
            k = Math.max(0, 1 - (dx * dx + dy * dy) / 13)
          weight += k
          cx += dx * k
          cy += dy * k
          xx += dx * dx * k
          yy += dy * dy * k
          xy += dx * dy * k
        }
      if (weight < 3.8) continue
      cx /= weight
      cy /= weight
      xx = xx / weight - cx * cx
      yy = yy / weight - cy * cy
      xy = xy / weight - cx * cy
      const diff = xx - yy,
        separation = Math.sqrt(diff * diff + 4 * xy * xy)
      const confidence = T.MathUtils.smoothstep(separation / (xx + yy), 0.25, 0.74)
      if (!confidence) continue
      field.setXYZ(
        i,
        0.5 * (cx - (diff * cx + 2 * xy * cy) / separation),
        0.5 * (cy + (diff * cy - 2 * xy * cx) / separation),
        road ? confidence : 0,
      )
    }
  field.needsUpdate = true
}

function repeating<Tex extends T.DataTexture | T.DataArrayTexture>(tex: Tex) {
  tex.wrapS = tex.wrapT = T.RepeatWrapping
  tex.generateMipmaps = true
  tex.minFilter = T.LinearMipmapLinearFilter
  tex.magFilter = T.LinearFilter
  tex.anisotropy = 2
  tex.needsUpdate = true
  return tex
}

// The indexed mesh shares the simulation's lower-right to upper-left diagonal.
// Each cell stores its four material choices in a single texel. Blending them
// in one opaque pass gives every surface the same lighting, depth and shadows.
export function groundGrid(w: GroundData, roads: boolean[] = []) {
  const { cols, rows } = w
  const stride = cols + 1,
    n = (rows + 1) * stride
  const xyz = new Float32Array(n * 3),
    water = new Float32Array(n * 2)
  const codes = new Uint8Array(cols * rows * 4)
  const indices: number[] = []
  for (let y = 0; y <= rows; y++)
    for (let x = 0; x <= cols; x++) {
      const i = y * stride + x
      xyz[i * 3] = x
      xyz[i * 3 + 1] = y
      if (x === cols || y === rows) continue
      indices.push(i, i + 1, i + stride, i + stride, i + 1, i + stride + 1)
    }
  const geometry = new T.BufferGeometry()
  const position = new T.BufferAttribute(xyz, 3).setUsage(T.DynamicDrawUsage)
  const shore = new T.BufferAttribute(water, 2).setUsage(T.DynamicDrawUsage)
  geometry.setAttribute('position', position)
  geometry.setAttribute('shoreData', shore)
  const tracks = new T.BufferAttribute(new Float32Array(n * 3), 3).setUsage(T.DynamicDrawUsage)
  geometry.setAttribute('trailData', tracks)
  geometry.setAttribute(
    'normal',
    new T.BufferAttribute(new Float32Array(n * 3), 3).setUsage(T.DynamicDrawUsage),
  )
  geometry.setIndex(indices)
  const bounds = (geometry.boundingBox = new T.Box3())
  const sphere = (geometry.boundingSphere = new T.Sphere())

  // Editing and undo may replace the world's arrays. Read them anew while
  // keeping the mesh, GPU buffers and material layers alive across strokes.
  function refresh() {
    let moved = bounds.isEmpty(),
      shoreChanged = false,
      painted = false
    let low = Infinity,
      high = -Infinity
    for (let i = 0; i < n; i++) {
      const z = w.height[i],
        depth = Math.fround(w.waterHeights[i] - z),
        wet = w.wet[i] ? 1 : 0
      low = Math.min(low, z)
      high = Math.max(high, z)
      if (xyz[3 * i + 2] !== z) {
        moved = true
        xyz[3 * i + 2] = z
      }
      if (water[2 * i] !== depth || water[2 * i + 1] !== wet) {
        shoreChanged = true
        water[2 * i] = depth
        water[2 * i + 1] = wet
      }
    }
    if (moved) {
      position.needsUpdate = true
      geometry.computeVertexNormals()
      bounds.min.set(0, 0, low)
      bounds.max.set(cols, rows, high)
      bounds.getBoundingSphere(sphere)
    }
    if (shoreChanged) shore.needsUpdate = true
    const t = w.tile
    for (let y = 0; y < rows; y++)
      for (let x = 0; x < cols; x++) {
        const i = y * stride + x,
          j = 4 * (y * cols + x)
        if (
          codes[j] === t[i] &&
          codes[j + 1] === t[i + 1] &&
          codes[j + 2] === t[i + stride] &&
          codes[j + 3] === t[i + stride + 1]
        )
          continue
        painted = true
        codes[j] = t[i]
        codes[j + 1] = t[i + 1]
        codes[j + 2] = t[i + stride]
        codes[j + 3] = t[i + stride + 1]
      }
    if ((painted || tracks.version === 0) && roads.some(Boolean)) traceRoads(w, roads, tracks)
    return painted
  }
  refresh()
  return { geometry, codes, refresh }
}

const declarations = /* glsl */ `
  varying vec3 vGroundPlace;
  varying vec3 vTrail;
  varying vec2 vGroundWater;
  uniform sampler2D groundNoise, groundCodes;
  uniform highp sampler2DArray groundBrush;
  uniform vec4 groundShade[GROUND_STYLES], groundLight[GROUND_STYLES], groundAccent[GROUND_STYLES];
  uniform float groundPattern[GROUND_STYLES];
  uniform float groundGrassLayer;

  void shadePatch(int id, float weight, vec2 coord, vec2 gradX, vec2 gradY, float tone, float grit,
                  inout vec3 color, inout vec2 bump){
    float span=groundShade[id].w;
    float layer=groundPattern[id];
    mat2 turn=mat2(.8,.6,-.6,.8);
    vec4 detail=textureGrad(groundBrush,vec3(coord/span,layer),gradX/span,gradY/span);
    vec4 secondary=textureGrad(groundBrush,vec3(turn*coord*(1.71/span)+vec2(.15,.68),layer),
                          turn*gradX*(1.71/span),turn*gradY*(1.71/span));
    vec2 slope=(detail.ba-.5)*.94+(secondary.ba-.5)*turn*.28;
    bump+=weight*groundAccent[id].w*slope;
    vec3 pigment=mix(groundShade[id].rgb,groundLight[id].rgb,tone);
    pigment=mix(pigment,groundAccent[id].rgb,detail.g*.73+secondary.g*.13);
    float relief=dot(vec2(detail.r,secondary.r)-.48,vec2(.91,.28));
    color+=weight*pigment*max(.24,1.+groundLight[id].w*(relief+grit));
  }
`

const paint = /* glsl */ `
  vec2 groundXY=vGroundPlace.xy;
  vec4 wash=texture2D(groundNoise,groundXY*.073);
  vec4 grain=texture2D(groundNoise,groundXY*.317+vec2(.2,.3));
  // A low-frequency warp, a second orientation and unrelated scales keep the
  // brush marks stable while panning, but hide regular texture repetitions.
  vec2 coord=groundXY+(wash.xy-.5)*.64+(grain.xy-.5)*.11;
  vec2 gradX=dFdx(coord),gradY=dFdy(coord);
  float tone=smoothstep(.23,.79,dot(wash.rgb,vec3(.36,.28,.13))+
                       dot(grain.rgb,vec3(.12,.08,.03)));
  float grit=(grain.a-.5)*.072;
  vec3 pigment=vec3(0.);
  vec2 bump=vec2(0.);
  ivec4 ids=ivec4(round(255.*texture2D(groundCodes,groundXY/vec2(textureSize(groundCodes,0)))));
  if(all(equal(ids,ids.xxxx))){
    shadePatch(ids.x,1.,coord,gradX,gradY,tone,grit,pigment,bump);
  }else{
    // Distort boundaries continuously along shared edges. The perturbation
    // perpendicular to an edge vanishes at that edge, even at three-way joins.
    vec2 st=fract(groundXY);
    vec2 bend=(wash.zw-.5)*vec2(.39,.28)+(grain.zw-.5)*.33+(grain.xy-.5)*.32;
    vec2 f=smoothstep(vec2(.19),vec2(.81),st+bend*4.*st*(1.-st));
    vec4 weights=vec4(1.-f.x,f.x,1.-f.x,f.x)*vec4(1.-f.y,1.-f.y,f.y,f.y);
    // Let actual brush tips break through the grass/dirt transition,
    // including on diagonal paths and where three materials meet.
    vec4 turf=vec4(equal(vec4(groundPattern[ids.x],groundPattern[ids.y],
                              groundPattern[ids.z],groundPattern[ids.w]),vec4(groundGrassLayer)));
    float lush=dot(turf,weights);
    if(lush>.001 && lush<.999){
      vec2 tips=textureGrad(groundBrush,vec3(coord/5.1,groundGrassLayer),gradX/5.1,gradY/5.1).rg;
      float cover=(tips.r-.46)*1.48+tips.g*.31+(grain.b-.5)*.52;
      float fringe=smoothstep(.13,.87,lush+cover*4.*lush*(1.-lush));
      weights*=mix(vec4((1.-fringe)/(1.-lush)),vec4(fringe/lush),turf);
      grit-=.31*fringe*(1.-fringe);
    }
    for(int k=0;k<4;k++){
      if(weights[k]<=0.)continue;
      for(int j=k+1;j<4;j++){
        if(ids[j]==ids[k]){
          weights[k]+=weights[j];
          weights[j]=0.;
        }
      }
      shadePatch(ids[k],weights[k],coord,gradX,gradY,tone,grit,pigment,bump);
    }
  }
  // Twin, intermittent wheel marks, with a raised lip on compact soil.
  float lane=length(vTrail.xy)+.073*(grain.b-.5)+.106*(grain.g-.5);
  float rut=abs(lane-.385);
  float traffic=smoothstep(.42,.98,vTrail.z)*smoothstep(.23,.66,.66*grain.r+.34*wash.g);
  float trough=1.-smoothstep(.01,.094,rut);
  float ridge=1.-smoothstep(.0,.059,abs(rut-.101));
  pigment*=1.+traffic*(.115*ridge-.235*trough);
  bump+=normalize(vTrail.xy+vec2(.0001,.0002))*traffic*(lane-.385)*trough*1.9;
  // Expose striated bedrock where sculpted slopes become impassable.
  // Project along both vertical axes so steep walls retain their texel scale.
  vec3 terrainN=normalize(vNormal*mat3(viewMatrix));
  float steep=smoothstep(.17,.37,1.-terrainN.z+.075*(grain.b-.5))*
              smoothstep(.08,.58,vGroundPlace.z);
  if(steep>.001 && cliffLayer>=0.){
    vec2 cut=(wash.xy-.5)*.46+(grain.xy-.5)*.15;
    vec2 ux=vec2(coord.x,vGroundPlace.z*1.45)+cut;
    vec2 uy=vec2(coord.y,vGroundPlace.z*1.45)+cut;
    vec4 rockX=textureGrad(groundBrush,vec3(ux*.34,cliffLayer),gradX*.34,gradY*.34);
    vec4 rockY=textureGrad(groundBrush,vec3(uy*.34,cliffLayer),gradX*.34,gradY*.34);
    vec4 face=mix(rockX,rockY,smoothstep(.22,.75,abs(terrainN.x)));
    float strata=fract((vGroundPlace.z+grain.g*.076+wash.g*.4)*2.7);
    vec3 stone=mix(vec3(.044,.059,.083),vec3(.306,.317,.29),.54*face.r+.36*grain.z+.10*tone);
    stone*=.84+.33*wash.r+.18*strata-.34*(1.-smoothstep(.012,.085,strata));
    pigment=mix(pigment,stone,steep);
    bump=mix(bump,face.ba-.5,steep);
  }
  float depth=vGroundWater.x+(grain.b-.5)*.18;
  float bank=smoothstep(.0,.5,vGroundWater.y);
  float damp=bank*smoothstep(-.33,-.02,depth);
  float silt=bank*smoothstep(-.10,.35,depth);
  pigment=mix(pigment,mix(vec3(.12,.099,.091),vec3(.33,.29,.234),tone),silt*.48);
  diffuseColor.rgb*=pigment*mix(vec3(1.),vec3(.54,.71,.82),damp);
`

const swatch = (rgb: number, w: number) => {
  const color = new T.Color(rgb)
  return new T.Vector4(color.r, color.g, color.b, w)
}

/** Call the returned updater after brush strokes on the same grid and palette. */
export function createGround(
  scene: T.Object3D,
  world: GroundData,
  air: Pick<Atmosphere, 'apply'>,
  styles: Readonly<Record<string, GroundStyle>> = terrainStyles,
): () => void {
  const palette = world.terrain.map((id) => styles[id] ?? s.earth)
  const kinds = [...new Set(palette.map((p) => p.pattern))]
  const noise = noiseField()
  const noiseMap = repeating(new T.DataTexture(noise, textureSize, textureSize))
  const data = new Uint8Array(textureSize * textureSize * 4 * kinds.length)
  kinds.forEach((kind, layer) =>
    data.set(makePattern(kind, noise), layer * textureSize * textureSize * 4),
  )
  const brushes = repeating(new T.DataArrayTexture(data, textureSize, textureSize, kinds.length))
  const { geometry, codes, refresh } = groundGrid(
    world,
    palette.map((p) => !!p.tracks),
  )
  const codeMap = new T.DataTexture(codes, world.cols, world.rows)
  codeMap.needsUpdate = true
  const mat = new T.MeshLambertMaterial()
  air.apply(mat, 'land')
  const base = mat.onBeforeCompile
  const key = mat.customProgramCacheKey()
  mat.customProgramCacheKey = () => key + '/ground/' + palette.length
  mat.onBeforeCompile = (shader, renderer) => {
    base.call(mat, shader, renderer)
    Object.assign(shader.uniforms, {
      groundBrush: { value: brushes },
      groundNoise: { value: noiseMap },
      groundCodes: { value: codeMap },
      groundShade: { value: palette.map((p) => swatch(p.shade, p.span)) },
      groundLight: { value: palette.map((p) => swatch(p.light, p.contrast)) },
      groundAccent: { value: palette.map((p) => swatch(p.accent, p.relief)) },
      groundPattern: { value: palette.map((p) => kinds.indexOf(p.pattern)) },
      cliffLayer: { value: kinds.indexOf('slate') },
      groundGrassLayer: { value: kinds.indexOf('sward') },
    })
    shader.vertexShader =
      'attribute vec2 shoreData; attribute vec3 trailData; varying vec3 vGroundPlace, vTrail; varying vec2 vGroundWater;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
      vGroundPlace=transformed;
      vTrail=trailData;
      vGroundWater=shoreData;`,
      )
    shader.fragmentShader =
      'uniform float cliffLayer;\n#define GROUND_STYLES ' +
      palette.length +
      '\n' +
      declarations +
      shader.fragmentShader.replace('#include <map_fragment>', paint).replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        normal=normalize(normal+mat3(viewMatrix)*vec3(bump,0.));`,
      )
  }
  mat.addEventListener('dispose', () => {
    codeMap.dispose()
    noiseMap.dispose()
    brushes.dispose()
  })
  const ground = new T.Mesh(geometry, mat)
  ground.name = 'ground'
  ground.castShadow = ground.receiveShadow = true
  scene.add(ground)
  return () => {
    if (refresh()) codeMap.needsUpdate = true
  }
}
