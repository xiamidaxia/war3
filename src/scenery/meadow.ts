import * as T from 'three'

// Each entry describes the mix of tall grass, UV frequency, snow and worn soil.
// Use a shared shader so each map needs just two additional albedo textures.
export const lawns = new Map<string, [number, number, number, number]>([
  ['Lgrs', [0.19, 1.12, 0, 0]],
  ['Lgrd', [0.89, 0.91, 0, 0]],
  ['Ldrg', [0.36, 1.22, 0, 0.58]],
  ['Yhdg', [0.06, 1.62, 0, 0]],
  ['Vgrs', [0.11, 1.3, 0, 0.08]],
  ['Vgrt', [0.78, 0.84, 0, 0]],
  ['Wgrs', [0.72, 1.05, 0.12, 0]],
  ['Wsng', [0.48, 1.17, 0.64, 0]],
])

export async function loadMeadow(terrain: string[]) {
  if (!terrain.some((id) => lawns.has(id))) return
  const loader = new T.TextureLoader()
  const [tall, short] = await Promise.all([
    loader.loadAsync(new URL('./meadow.png', import.meta.url).href),
    loader.loadAsync(new URL('./turf.png', import.meta.url).href),
  ])
  for (const texture of [tall, short]) {
    texture.colorSpace = T.SRGBColorSpace
    texture.wrapS = texture.wrapT = T.MirroredRepeatWrapping
    texture.anisotropy = 4
  }
  return { tallGrass: { value: tall }, shortGrass: { value: short } }
}

// Sample continuously across tile edges. Offset and rotate the two fields
// independently to hide mirrored repeats. BLP contributes only mask coverage.
export const meadow = /* glsl */ `
  uniform sampler2D tallGrass, shortGrass;
  uniform vec4 lawn;
  vec3 turfAt(vec2 p) {
    vec2 mottling=texture2D(grain,p*.077).ba;
    vec2 drift=vec2(mottling.x,texture2D(grain,p.yx*.052).b)-.5;
    vec2 uv=(p+drift*.46)*lawn.y*1.28;
    vec3 tall=texture2D(tallGrass,mat2(.94,.342,-.342,.94)*uv*.087).rgb;
    vec3 shortCut=texture2D(shortGrass,mat2(.835,-.55,.55,.835)*uv*.104).rgb;
    float density=smoothstep(.06,.94,lawn.x+drift.x*.91+(mottling.y-.5)*.2);
    tall*=vec3(.71,.72,1.96);
    shortCut*=vec3(.54,.68,1.9);
    vec3 turf=mix(shortCut,tall,density);
    turf*=mix(vec3(.65,.84,1.07),vec3(1.17,1.10,.79),smoothstep(.24,.76,mottling.x));
    turf=mix(turf,vec3(dot(turf,vec3(.24,.64,.12))),.106);
    float broken=drift.y*.94+drift.x*.56+(mottling.y-.5)*.36;
    float wear=smoothstep(.19,.81,lawn.w+broken)*step(.01,lawn.w);
    turf=mix(turf,vec3(.27,.14,.048)*(.58+1.9*shortCut.g),wear);
    float snow=smoothstep(.14,.76,lawn.z-broken)*step(.01,lawn.z);
    if(winter) turf=mix(turf,vec3(.083,.145,.168)*(.45+3.3*turf.g),.77);
    return mix(turf,vec3(.55,.69,.78)*(.74+.83*shortCut.g),snow);
  }
`
