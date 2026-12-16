import * as T from 'three'
import { buildModel } from './trees.js'
import { groundHeight } from './world-forest.js'

export function createParkMarker(scene, camera) {
  const ring = new T.Mesh(new T.RingGeometry(1.65,1.91,56),new T.MeshBasicMaterial({color:0xffcb68,transparent:true,opacity:.86,depthWrite:false,side:T.DoubleSide}))
  ring.rotation.x = -Math.PI/2
  ring.visible = false
  scene.add(ring)
  const point = new T.Vector3()
  const label = document.getElementById('park-marker')
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
  let current, ghost, started, height
  function clear() {
    if (ghost) {
      ghost.traverse(o => { if(o.isMesh) o.material.dispose() })
      scene.remove(ghost)
    }
    ghost=null; current=null; ring.visible=false; label.hidden=true
  }
  function show(p, species, isNew) {
    clear()
    current={...p,isNew}
    started=performance.now()
    const basis=buildModel(species,1)
    height=Math.max(2.2,basis.height)
    const y=groundHeight(p.x,p.z)
    if (!isNew) {
      ghost=basis.tree.clone(true)
      ghost.traverse(mesh => {
        if (!mesh.isMesh) return
        const original=mesh.material
        const tint = new T.Color(species.id==='cherry' || species.id==='apple' ? '#ffc2d9' : '#a5f6d4')
        const material=new T.MeshBasicMaterial({color:tint,map:original.map,alphaMap:original.alphaMap,alphaTest:original.alphaTest,side:original.side,transparent:true,opacity:.29,depthWrite:false,fog:false})
        material.onBeforeCompile=shader=>{
          shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>','#include <map_fragment>\n diffuseColor.rgb=diffuse;')
        }
        mesh.material=material
      })
      ghost.position.set(p.x,y,p.z)
      scene.add(ghost)
    }
    ring.position.set(p.x,y+.09,p.z)
    ring.visible=true
    label.dataset.planted=isNew?'yes':'no'
    label.textContent=isNew?`${species.ko} 이식 완료`:`${species.ko} · 추천 자리`
  }
  function update(now) {
    if (!current) return
    const elapsed=now-started
    if (current.isNew && elapsed>7200) return clear()
    const t=reduce?0:Math.sin(elapsed/350)*.14
    ring.scale.setScalar(1+t)
    ring.material.opacity=.76+t
    point.set(current.x,ring.position.y+height+.7,current.z).project(camera)
    label.hidden=point.z>1 || Math.abs(point.x)>1 || Math.abs(point.y)>1
    if (!label.hidden) {
      label.style.left=`${(point.x*.5+.5)*100}%`
      label.style.top=`${(-point.y*.5+.5)*100}%`
    }
  }
  return {show,clear,update,previewedZone:()=>current?.isNew ? undefined : current?.id}
}
