// The same planner supplies the dashboard marker and the automatic transplant.
const themes = {
  A: [ ['봄꽃이 필요해요', ['cherry','apple']], ['산책로에 그늘이 필요해요', ['oak','birch','gum']], ['겨울에도 푸른 길을 만들어요', ['pine','spruce']] ],
  B: [ ['가을빛이 필요해요', ['maple','rmaple','ash']], ['물가에 봄꽃을 더해요', ['cherry','apple']], ['연못가에 그늘을 더해요', ['birch','oak','gum']] ],
  C: [ ['사계절 푸른 전망을 만들어요', ['spruce','pine']], ['전망대에 가을빛을 더해요', ['ash','rmaple','maple']], ['정원에 꽃을 더해요', ['apple','cherry']] ],
}
export const treesInZone = (trees, id) => trees.filter(t => t.zoneId === id)
export function zonePull(trees, id, season) {
  const local = treesInZone(trees, id)
  const kinds = new Set(local.map(t => t.spec.id)).size
  const seasonalIds = [['cherry','apple'], ['oak','birch','gum'], ['maple','rmaple','ash'], ['pine','spruce']][season]
  const seasonal = new Set(local.filter(t => t.stage >= 1 && seasonalIds.includes(t.spec.id)).map(t => t.spec.id)).size
  return 1 + Math.min(1.2, kinds * 0.24) + Math.min(.75, Math.sqrt(local.length) * .23) + Math.min(.55, seasonal * .32)
}
const gap = (a, b) => Math.hypot(a.x-b.x, a.z-b.z)
function segmentGap(p, a, b) {
  const dx=b.x-a.x, dz=b.z-a.z
  const t=Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.z-a.z)*dz)/(dx*dx+dz*dz || 1)))
  return gap(p,{x:a.x+t*dx,z:a.z+t*dz})
}
function nextSite(zone, trees, trail, obstacles, radius) {
  const {x0,z0,x1,z1} = zone.rect
  const center={x:(x0+x1)/2,z:(z0+z1)/2}
  const route = trail.map(([x,z])=>({x,z}))
  const fork = route.reduce((a,b)=>Math.abs(a.z-center.z)<Math.abs(b.z-center.z)?a:b,route[0] || center)
  const spacing=Math.max(5, Math.min(8,radius*.09))
  let best=null
  for (let z=z0+spacing*.6; z<=z1-spacing*.6; z+=spacing)
    for (let x=x0+spacing*.6; x<=x1-spacing*.6; x+=spacing) {
      const p={x,z}
      if (Math.hypot(x,z)>radius*.99 || gap(p,center)<3.8) continue
      const pathDist=Math.min(segmentGap(p,fork,center),...route.slice(1).map((b,i)=>segmentGap(p,route[i],b)))
      if (pathDist<3.5 || obstacles.some(o=>gap(p,o)<5) || trees.some(t=>gap(p,t)<spacing)) continue
      const score=Math.abs(pathDist-6)*1.8+gap(p,center)*.12
      if (!best || score<best.score) best={x,z,score}
    }
  return best
}
export function parkPlan({ zones, trees, trail, obstacles, radius, unlockedZones, unlockedSpecies, species, quietZones }) {
  return zones.filter(z=>unlockedZones.includes(z.id)).map(z=>{
    const local=treesInZone(trees,z.id), types=new Set(local.map(t=>t.spec.id))
    const site=nextSite(z,trees,trail,obstacles,radius)
    const unmet=themes[z.id].findIndex(([,ids])=>!ids.some(id=>types.has(id)))
    const [reason, ids]=unmet<0 ? ['수종을 더 다양하게',species.map(s=>s.id)] : themes[z.id][unmet]
    const options=ids.filter(id=>!types.has(id))
    const suggested=options.find(id=>unlockedSpecies.includes(id)) || options[0]
    return { zone:z, site, suggested:site ? suggested : undefined, reason:site && suggested ? reason : site ? '모든 수종이 자라고 있어요' : '옮겨 심을 빈자리가 없어요', local, types:types.size, theme:unmet, quiet:!!quietZones[z.id] }
  })
}
export function selectTransplant(plan, specId) {
  const priority = p => Number(p.suggested === specId) * 50 + Number(!p.local.some(t=>t.spec.id===specId))*16 + Number(!p.quiet)*4 - p.local.length*.45
  return plan.filter(p=>p.site).sort((a,b)=>priority(b)-priority(a) || a.site.score-b.site.score)[0]
}
