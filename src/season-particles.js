import * as T from 'three'

// Close-range accent layer. TreeGen still supplies the crown and coloration;
// this bounded particle pool gives its petals and autumn leaves motion.
export function createSeasonParticles(scene) {
  const c = document.createElement('canvas'); c.width = c.height = 32
  const ctx = c.getContext('2d'); ctx.fillStyle='#fff'; ctx.beginPath()
  ctx.moveTo(27,4); ctx.bezierCurveTo(28,26,8,29,7,20); ctx.bezierCurveTo(4,10,16,6,27,4); ctx.fill()
  const tex = new T.CanvasTexture(c); tex.colorSpace = T.SRGBColorSpace
  const n = 22, positions = new Float32Array(n * 3)
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position',new T.BufferAttribute(positions,3).setUsage(T.DynamicDrawUsage))
  const material = new T.PointsMaterial({ map:tex, color:0xf5a4c2, opacity:.76, size:.22, transparent:true, depthWrite:false })
  const obj = new T.Points(geometry,material); obj.visible=false; obj.frustumCulled=false; scene.add(obj)
  const seeds = Array.from({length:n},()=>[Math.random(),Math.random(),Math.random()])
  let t=0
  return (season, trees, x, z, dt) => {
    obj.visible = false
    if (season === 3) return
    const anchor = trees.find(tree => !tree.dead && tree.stage > 0 && (season !== 0 || tree.spec.id === 'cherry') && Math.hypot(tree.x-x,tree.z-z)<28)
    if (!anchor) return
    obj.visible = true; t += dt
    material.color.setHex(season===0?0xf5a4c2:season===1?0xf5e08b:0xd89a57)
    material.size = season===1?.08:.18
    const fall = season===1?.07:.16
    for (let i=0; i<n; i++) {
      const [a,b,d]=seeds[i], phase=(a+t*fall*(.8+.35*d))%1
      positions[i*3]=anchor.x+(b-.5)*6+Math.sin(t*.9+i)*1.2
      positions[i*3+1]=anchor.y+0.35+(1-phase)*5
      positions[i*3+2]=anchor.z+(d-.5)*5+Math.cos(t*.58+i)*1.2
    }
    geometry.attributes.position.needsUpdate=true
  }
}
