import * as T from 'three'
import { type World, elevation } from '../data'
import { type Draft, randomAt, deck } from './world'

// One point batch for lantern bloom, dust in shafts of sunlight and small
// fireflies at dusk. All spots are anchored in the level and depth tested.
export class Ambience {
  private spots = new T.BufferGeometry()
  private uniforms = {
    seconds: { value: 0 },
    focal: { value: 0 },
    dusk: { value: 0 },
    strength: { value: 1 },
  }
  constructor(scene: T.Scene) {
    const mat = new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      uniforms: this.uniforms,
      vertexShader: `
        uniform float seconds,focal,dusk,strength;
        attribute float radius;
        varying vec4 lightTint;
        void main(){
          vec3 p=position;
          float k=dot(p.xy,vec2(37.73,11.35));
          float t=seconds*.83+k;
          bool lamp=radius>0.;
          float flicker=sin(t*1.07+sin(t*.36)+cos(k)*.43);
          if(!lamp)p+=vec3(cos(t*.39)*.62,sin(t*.61)*.42,sin(t)*.24);
          vec4 viewPos=modelViewMatrix*vec4(p,1.);
          gl_Position=projectionMatrix*viewPos;
          float size=focal*abs(radius)/max(-viewPos.z,.1);
          gl_PointSize=clamp(size,1.,190.);
          float pulse=(.86+.07*sin(t*3.5)+.07*flicker);
          float fade=1.-smoothstep(24.,49.,-viewPos.z);
          if(lamp)lightTint=vec4(1.,.52,.13,(.41+.59*dusk)*pulse*fade);
          else lightTint=vec4(1.,.86,.44,fade*strength*(.26+.59*dusk)*pow(.5+.5*flicker,2.));
        }`,
      fragmentShader: `
        varying vec4 lightTint;
        void main(){
          float r=length(gl_PointCoord-.5)*2.;
          float a=pow(max(0.,1.-r),3.)*.72 + exp(-r*r*122.);
          gl_FragColor=vec4(lightTint.rgb,lightTint.a*a);
        }`,
    })
    const points = new T.Points(this.spots, mat)
    points.frustumCulled = false
    points.renderOrder = 1
    scene.add(points)
  }
  rebuild(w: World, d: Draft) {
    // The maximum count is bounded by the import limits. Reuse buffers over brush edits.
    if (!this.spots.hasAttribute('radius')) {
      this.spots.setAttribute('position', new T.BufferAttribute(new Float32Array(3500 * 3), 3))
      this.spots.setAttribute('radius', new T.BufferAttribute(new Float32Array(3500), 1))
    }
    const pos = this.spots.getAttribute('position'),
      r = this.spots.getAttribute('radius')
    let n = 0
    for (const o of d.items) {
      const cs = Math.cos(o.angle),
        sn = Math.sin(o.angle)
      const place = (x: number, y: number, z: number, radius: number) => {
        pos.setXYZ(n, o.x + cs * x - sn * y, o.y + sn * x + cs * y, z)
        r.setX(n++, radius)
      }
      if (o.kind === 'bridge') {
        const { base, slope } = deck(w, o)
        const reach = o.size * 0.5 - Math.min(0.225, o.size * 0.124)
        for (const s of [-1, 1]) place(reach * s, 0.752 * s, base + slope * reach * s + 1.04, 1.58)
      } else if (o.kind === 'lodge') {
        place(0.04 * o.size, -0.93 * o.size, elevation(w, o.x, o.y) + 0.5 * o.size, 1.67 * o.size)
      } else if (
        o.kind === 'flowers' ||
        o.kind === 'reed' ||
        (o.kind === 'tree' && randomAt(o.y, o.x) < 0.43)
      ) {
        place(0.94, 0.74, elevation(w, o.x, o.y, true) + 0.44 + randomAt(o.x, o.y) * 0.77, -0.14)
      }
    }
    this.spots.setDrawRange(0, n)
    pos.needsUpdate = r.needsUpdate = true
  }
  update(t: number, height: number, phase: number, checking: boolean) {
    this.uniforms.seconds.value = t
    this.uniforms.focal.value = height * 1.49
    this.uniforms.dusk.value = phase * 0.5
    this.uniforms.strength.value = checking ? 0.12 : 1
  }
}
