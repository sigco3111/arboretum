import * as T from 'three'

// Recycle a bounded pool around the camera target. No geometry or texture
// allocation per frame, and no per-drop shadows or collisions.
export function buildWeatherView(scene) {
  const count = 520
  const seeds = Array.from({ length: count }, () => [Math.random(), Math.random(), Math.random(), Math.random()])
  const pos = new Float32Array(count * 3), streak = new Float32Array(count * 6)
  const snowGeometry = new T.BufferGeometry(), rainGeometry = new T.BufferGeometry()
  snowGeometry.setAttribute('position', new T.BufferAttribute(pos, 3).setUsage(T.DynamicDrawUsage))
  rainGeometry.setAttribute('position', new T.BufferAttribute(streak, 3).setUsage(T.DynamicDrawUsage))
  const snow = new T.Points(snowGeometry, new T.PointsMaterial({color: 0xf6fbff, size: 0.31, transparent:true, opacity:0.8, depthWrite:false}))
  const rain = new T.LineSegments(rainGeometry, new T.LineBasicMaterial({color: 0xb8d6ed, transparent:true, opacity:0.53, depthWrite:false}))
  snow.frustumCulled = rain.frustumCulled = false
  scene.add(snow,rain)
  const sky = new T.Color(), clear = new T.Color(0xd5e4eb), storm = new T.Color(0x91a8b7), winter = new T.Color(0xc3d3df)
  let time = 0
  return (weather, dt, x, z, y) => {
    time += dt
    rain.visible = weather.kind === 'rain'; snow.visible = weather.kind === 'snow'
    sky.copy(rain.visible ? storm : snow.visible ? winter : clear)
    scene.background.copy(sky); scene.fog.color.copy(sky)
    if (!rain.visible && !snow.visible) return
    for (let i=0; i<count; i++) {
      const [u,v,w,r] = seeds[i], rate = rain.visible ? 0.52 : 0.074
      const phase = (w + time * rate * (0.78 + 0.44*r)) % 1
      const px = x + (u-0.5)*100 + (rain.visible ? 7*phase : 2*Math.sin(time+r*8))
      const pz = z + (v-0.5)*100
      const py = y + 38 - 45*phase
      if (rain.visible) { const j=i*6; streak[j]=px; streak[j+1]=py; streak[j+2]=pz; streak[j+3]=px-0.28; streak[j+4]=py+1.45; streak[j+5]=pz+0.04 }
      else { pos[i*3]=px; pos[i*3+1]=py; pos[i*3+2]=pz }
    }
    ;(rain.visible ? rainGeometry : snowGeometry).attributes.position.needsUpdate = true
  }
}
