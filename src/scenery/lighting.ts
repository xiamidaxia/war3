import * as T from 'three'
import type { World } from '../data'
import { pattern, surroundings } from './fields'
import { lawns, meadow, loadMeadow } from './meadow'
import { loadBranches } from './forest'
import { river } from './river'

export type Surface = 'lawn' | 'soil' | 'land' | 'object' | 'tree' | 'bark' | 'water' | 'foam' | 'grass'

export class Scenery {
  enabled = true
  readonly uniforms
  static async load(w: World) {
    const [grass, branches] = await Promise.all([loadMeadow(w.terrain), loadBranches(w)])
    return new Scenery(w, grass, branches)
  }
  constructor(
    w: World,
    readonly grass?: Awaited<ReturnType<typeof loadMeadow>>,
    readonly branches?: Awaited<ReturnType<typeof loadBranches>>,
  ) {
    this.uniforms = {
      grain: { value: pattern() },
      surroundings: { value: surroundings(w) },
      enhanced: { value: true },
      winter: { value: w.terrain.includes('Isnw') || w.terrain.includes('Wsnw') },
      moon: { value: 0 },
      breeze: { value: 0 },
      nearDetail: { value: 1 },
    }
  }
  prepare(shader: T.WebGLProgramParametersWithUniforms, kind: Surface, tile: string) {
    const varyings =
      kind === 'tree' ? 'varying vec2 crown;' : kind === 'water' ? 'varying float riverDepth;' : ''
    Object.assign(shader.uniforms, this.uniforms)
    shader.vertexShader =
      `
          ${varyings}
          ${kind === 'water' ? 'attribute float depthBelow;' : ''}
          varying vec3 sceneryPosition;
          uniform bool enhanced;
          uniform float breeze, nearDetail;
        ` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n' + vertexDetail(kind),
      )
    shader.fragmentShader = varyings + common + (kind === 'lawn' ? meadow : '') + shader.fragmentShader
    if (kind === 'lawn') {
      Object.assign(shader.uniforms, this.grass, { lawn: { value: new T.Vector4(...lawns.get(tile)!) } })
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <map_fragment>',
        `
          if (enhanced) {
            diffuseColor.rgb *= turfAt(sceneryPosition.xy);
            diffuseColor.a *= texture2D(map, vMapUv).a;
          } else {
            #include <map_fragment>
          }
        `,
      )
    }
    if (kind === 'grass' || kind === 'tree') {
      // Thin leaves transmit light. Bias both faces towards the open sky.
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <normal_fragment_maps>',
        `
        #include <normal_fragment_maps>
        normal=normalize(mix(normal, mat3(viewMatrix)*vec3(0.,0.,1.),${kind === 'grass' ? 0.76 : 0.38}));
      `,
      )
    }
    if (kind === 'soil') {
      // Displace within a single BLP atlas cell. The warp vanishes at the
      // edges so that adjacent cells never bleed into one another.
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <map_fragment>',
        `
            if (enhanced) {
              ivec2 atlas=textureSize(map,0);
              vec2 cells=vec2(atlas.x>atlas.y ? 8. : 4.,4.);
              vec2 local=fract(vMapUv*cells);
              vec2 mask=smoothstep(vec2(.01),vec2(.16),min(local,1.-local));
              vec2 warp=texture2D(grain,sceneryPosition.xy*.285).ba-.5;
              vec2 coord=vMapUv+warp*mask*.066*nearDetail/cells;
              diffuseColor*=texture2D(map,coord,.18);
            } else {
              #include <map_fragment>
            }
          `,
      )
    }
    if (kind === 'land' || kind === 'soil' || kind === 'lawn') {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <normal_fragment_maps>',
        `
            #include <normal_fragment_maps>
            if (enhanced) {
              vec2 bump=texture2D(grain,sceneryPosition.xy*.54).rg-.5;
              normal=normalize(normal+mat3(viewMatrix)*vec3(bump*.48*nearDetail,0.));
            }
          `,
      )
    }
  }
  illuminate(sun: T.DirectionalLight, sky: T.HemisphereLight, night: boolean) {
    const hd = this.enabled
    const daylight = this.uniforms.winter.value ? 0xfff7f0 : 0xffe6b6
    sky.color.setHex(hd ? 0xd8ecff : 0xfffaff)
    sky.groundColor.setHex(hd ? 0xb5b4ac : 0xada8cd)
    sky.intensity = hd ? 1.66 : 1.94
    sun.color.setHex(hd ? (night ? 0xb3ddff : daylight) : 0xfff7dc)
    sun.intensity = hd ? 3.32 : 1.95
    sun.shadow.radius = hd ? 3.5 : 2
    if (hd) sun.position.set(11, 17, 18)
    else sun.position.set(-15, 7, 22)
    sun.position.add(sun.target.position)
  }
  update(time: number, night: boolean, overview: boolean, distance: number) {
    const u = this.uniforms
    u.enhanced.value = this.enabled
    u.breeze.value = time
    u.moon.value = night ? 1 : 0
    u.nearDetail.value = overview ? 0 : 1 - T.MathUtils.smoothstep(distance, 21, 33)
  }
}

// The classic materials already output sRGB. Shape their painted colours here,
// before either the exploration mask or distance fog is applied.
const common = /* glsl */ `
  uniform bool enhanced, winter;
  uniform vec2 worldSize;
  uniform float moon, breeze, nearDetail;
  uniform sampler2D grain, surroundings;
  varying vec3 sceneryPosition;
  vec3 painted(vec3 c, vec2 p, float shade, bool original) {
    float cloud=texture2D(grain, p*.041+vec2(.003,-.0015)*breeze).b;
    float sunPatch=smoothstep(.29,.67,cloud);
    float moss=texture2D(grain,p*.146).b;
    float green=winter || !original ? 0. : smoothstep(.028,.16,c.g-max(c.r,c.b));
    float luma=dot(c,vec3(.24,.64,.12));
    // Shift the saturated green of the summer tiles towards sunlit olive
    // and blue-green. Leave grey stone and the winter biome neutral.
    vec3 herb=vec3(.41+.49*moss,1.01+.13*moss,.55-.18*moss)*luma;
    herb+=vec3(.125,.057,-.042)*smoothstep(.36,.67,luma);
    c=mix(c,herb,green*.79);
    vec3 sun=winter ? vec3(1.06,1.075,1.09) : vec3(1.23,1.13,.97);
    c*=mix(vec3(.86,.93,1.02),sun,sunPatch);
    c*=.91+.19*moss;
    return c*(1.-.45*shade)+vec3(.018,.044,.07)*shade;
  }
`

function vertexDetail(kind: Surface) {
  if (kind === 'tree')
    return /* glsl */ `
    #ifdef USE_INSTANCING
      vec2 root=instanceMatrix[3].xy;
      crown=vec2(smoothstep(.52,2.22,position.z),fract(sin(dot(root,vec2(13.13,7.31)))*3589.));
      if(enhanced){
        transformed.xy+=vec2(crown.y-.5,sin(root.x*6.5+root.y)*.4)*.21*crown.x;
        float gust=sin(breeze*1.4+root.x*1.6+root.y*.7)+.45*sin(breeze*2.3+root.y*2.);
        transformed.x+=gust*.036*crown.x*crown.x*nearDetail;
      }
    #endif
  `
  if (kind === 'grass')
    return /* glsl */ `
    vec2 root=instanceMatrix[3].xy;
    float gust=sin(breeze*1.8+root.x*1.6+root.y*.7)+.48*sin(breeze*3.1+root.y*3.);
    transformed.x+=gust*.16*position.z*position.z;
    transformed*=nearDetail;
  `
  if (kind === 'water') return 'riverDepth=depthBelow;'
  return ''
}

const ground = (lawn: boolean) => /* glsl */ `
          float legacy=texture2D(shadowField,mapCoord).r;
          float shade=max(legacy*.93,field.r);
          c=painted(c,p,shade,${!lawn});
          float breakup=texture2D(grain,p*.52).b;
          c*=.91+.18*breakup;
          float bed=dot(c,vec3(.24,.64,.12));
          c=mix(c,vec3(.61,.88,.86)*bed,field.a*.89);
`

const canopy = /* glsl */ `
          float top=crown.x;
          c*=mix(vec3(.55,.69,.81),vec3(1.13,1.14,1.04),top);
          c+=vec3(.018,.039,.066)*(1.-top);
          if(winter) {
            float frost=smoothstep(.28,.57,c.g+.11*top+.06*(crown.y-.5));
            c=mix(c,vec3(.72,.87,1.)*(.49+.38*top+.39*c.g),frost);
          } else {
            float sun=texture2D(grain,p*.055+vec2(.003,-.0015)*breeze).b;
            float leafLight=dot(c,vec3(.22,.64,.14));
            c=mix(c,vec3(leafLight),.21);
            c*=mix(vec3(.69,.77,.91),vec3(.97,.93,.92),smoothstep(.2,.78,sun));
            c*=mix(vec3(.83,.91,.98),vec3(1.1,1.,.89),crown.y);
          }
`

const bark = /* glsl */ `
          vec2 grainUV=p*.82+vec2(.03,.07)*sceneryPosition.z;
          vec4 grooves=texture2D(grain,grainUV);
          float ridges=smoothstep(.26,.72,grooves.a+.3*(grooves.r-.5));
          c*=mix(vec3(.41,.5,.62),vec3(1.16,1.13,1.08),ridges);
          c*=mix(.55,1.,smoothstep(.28,.65,grooves.b));
          if(winter) c=mix(c,vec3(.25,.34,.41),.28);
`

function surfaceColour(kind: Surface) {
  if (kind === 'water') return river
  if (kind === 'foam')
    return /* glsl */ `
        c=mix(vec3(.61,.87,.92),vec3(.32,.65,.88),moon);
        gl_FragColor.a*=.43;
  `
  const albedo = {
    object: 'c=c*1.025+vec3(.013,.019,.027);',
    tree: canopy,
    bark,
    lawn: ground(true),
    grass: ground(false),
    land: ground(false),
    soil: ground(false),
  }[kind]
  return /* glsl */ `
        ${albedo}
        // Cool ambient fill under the canopy, a warmer key in the open.
        float dark=1.-smoothstep(.02,.44,dot(c,vec3(.24,.64,.12)));
        c+=vec3(.018,.044,.079)*dark;
        vec3 evening=c*vec3(.48,.70,.96)+vec3(.018,.042,.12);
        c=mix(c,evening,moon);
        c+=fire*(.26+.74*moon)*vec3(.63,.23,.032);
  `
}

export function lighting(kind: Surface) {
  return /* glsl */ `
    if(enhanced) {
      vec2 p=sceneryPosition.xy;
      vec4 field=texture2D(surroundings,mapCoord);
      float fire=field.g*smoothstep(.5,1.,visibility)*(.92+.055*sin(5.7*breeze+p.x)+.025*sin(9.1*breeze));
      ${surfaceColour(kind)}
      float farMist=smoothstep(15.,29.,gl_FragCoord.z/gl_FragCoord.w)*nearDetail;
      c=mix(c,mix(vec3(.76,.82,.80),vec3(.24,.37,.58),moon),.22*farMist);
    }
  `
}
