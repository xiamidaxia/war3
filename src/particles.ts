import * as T from 'three'
import type { Art } from './art'
import type { Atmosphere } from './atmosphere'

// The map's braziers, campfire and torches use MDX PRE2 emitters.
export function fireEffects(scene: T.Scene, art: Art, air: Atmosphere) {
  const updates: ((t: number) => void)[] = []
  for (const prop of art.world.objects) {
    if (!['LObz', 'LOtz', 'NOfp'].includes(prop.id)) continue
    const model = art.model(prop.key)
    for (const e of model.particleEmitters2) {
      const origin = new T.Vector3().fromArray(model.pivotPoints[e.objectId])
      origin.applyAxisAngle(new T.Vector3(0, 0, 1), prop.angle).multiplyScalar(prop.scale / 128)
      origin.add(new T.Vector3(prop.x, prop.y, prop.z))
      const count = Math.max(1, Math.round(e.lifeSpan * e.emissionRate))
      const geometry = new T.BufferGeometry()
      const positions = new T.Float32BufferAttribute(new Float32Array(count * 3), 3)
      const values = new T.Float32BufferAttribute(new Float32Array(count * 4), 4)
      const sizes = new T.Float32BufferAttribute(new Float32Array(count * 2), 2)
      geometry.setAttribute('position', positions)
      geometry.setAttribute('shade', values)
      geometry.setAttribute('sprite', sizes)
      const material = new T.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: e.filterMode === 1 ? T.AdditiveBlending : T.NormalBlending,
        uniforms: {
          atlas: { value: art.texture(model.textures[e.textureId].path) },
          cells: { value: new T.Vector2(e.columns, e.rows) },
          height: { value: innerHeight },
        },
        vertexShader: `
          uniform float height;
          attribute vec4 shade;
          attribute vec2 sprite;
          varying vec4 tint; varying float frame;
          void main(){
            tint=shade;frame=sprite.y;
            gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
            gl_PointSize=max(1.,height*projectionMatrix[1][1]*sprite.x/gl_Position.w);
          }`,
        fragmentShader: `
          uniform sampler2D atlas;uniform vec2 cells;
          varying vec4 tint; varying float frame;
          void main(){
            vec2 cell=vec2(mod(frame,cells.x),floor(frame/cells.x));
            gl_FragColor=texture2D(atlas,(cell+gl_PointCoord)/cells)*tint;
            #include <colorspace_fragment>
          }`,
      })
      const points = new T.Points(geometry, material)
      points.renderOrder = 5
      scene.add(points)
      updates.push((t) => {
        points.visible = air.vision.sees(prop)
        if (!points.visible) return
        material.uniforms.height.value = innerHeight * Math.min(1.65, devicePixelRatio)
        for (let i = 0; i < count; i++) {
          const age = (t / e.lifeSpan + i / count + prop.x) % 1
          const seed = i * 31.81 + prop.x
          const a = age < e.timeMiddle ? 0 : 1
          const f = a === 0 ? age / e.timeMiddle : (age - e.timeMiddle) / (1 - e.timeMiddle)
          const lerp = (v: ArrayLike<number>) => T.MathUtils.lerp(v[a], v[a + 1], f)
          const z = (e.speed * (1 + Math.sin(seed) * e.variation) * age * e.lifeSpan * prop.scale) / 128
          positions.setXYZ(
            i,
            origin.x + (Math.cos(seed) * e.width) / 256 + 0.04 * Math.sin(seed + t * 2) * age,
            origin.y + (Math.sin(seed) * e.length) / 256,
            origin.z + z,
          )
          const color = [0, 1, 2].map((j) => lerp(e.segmentColors.map((c) => c[j])))
          values.setXYZW(i, color[0], color[1], color[2], lerp(e.segmentAlphas) / 255)
          const [start, end] = e.headIntervals[a]
          sizes.setXY(
            i,
            (lerp(e.segmentScaling) * prop.scale) / 128,
            Math.floor(start + (end - start) * f) % (e.columns * e.rows),
          )
        }
        positions.needsUpdate = values.needsUpdate = sizes.needsUpdate = true
        geometry.computeBoundingSphere()
      })
    }
  }
  return (t: number) => updates.forEach((update) => update(t))
}
