import { test } from 'node:test'
import assert from 'node:assert/strict'
import { careForest, careTree, tickForestHealth } from './src/forest-health.js'
import { crowHabitat, habitatStatus } from './src/ecology-rules.js'
import { parkPlan, zonePull } from './src/park-plan.js'
import { snapshot, spec } from './src/sim.js'
import { parseSaveFile } from './src/save-files.js'

const tree = (id='oak', zoneId='A') => ({ spec:spec(id), stage:2, zoneId, x:0, z:0, plantedDay:0 })
const game = () => ({ lastEcologyDay:-1, unlockedZones:['A'], forestHealth:{} })
const day = (state, trees, d, events = []) => { state.day=d; tickForestHealth(state, trees, d, events); return events }

test('ordinary weather and pests recover without killing young or mature trees', () => {
  const state=game(), trees=[tree(), tree(), {...tree(),stage:0}]
  const events=[]
  for(let d=0;d<57;d++) day(state,trees,d,events)
  assert.equal(events.length,0)
  assert.ok(trees.every(t=>t.vitality>=65 && !t.risk && !t.dead))
})

test('fire warns about one tree, gives time to tend, and does not wipe out the stand', () => {
  const state=game(), trees=[tree('oak'),tree('birch'),tree('pine')]
  const [warning] = day(state,trees,57)
  assert.equal(warning.type,'risk')
  const injured=warning.rec
  assert.ok(injured.risk && !injured.dead)
  assert.equal(day(state,trees,57).length,0)
  assert.equal(day(state,trees,58).length,0)
  assert.equal(day(state,trees,59).length,0)
  assert.equal(day(state,trees,60).length,0)
  assert.equal(day(state,trees,61)[0].type,'dead')
  assert.equal(trees.filter(t=>t.dead).length,1)
  assert.equal(injured.vitality,0)
})

test('individual and stand care rescue endangered trees', () => {
  for(const care of ['tree','stand']) {
    const state=game(), trees=[tree('oak'),tree('birch')]
    const [{rec}] = day(state,trees,57)
    assert.ok(care==='tree' ? careTree(state,rec) : careForest(state,'A',trees))
    assert.equal(care==='tree' ? careTree(state,rec) : careForest(state,'A',trees), false)
    for(let d=58;d<=66;d++) day(state,trees,d)
    assert.ok(!rec.risk && !rec.dead)
    assert.equal(rec.vitality,100)
  }
})

test('standing snags occupy useful planting sites, exclude living diversity and can shelter wildlife', () => {
  const zones=[{id:'A',rect:{x0:-22,z0:-9,x1:-6,z1:9}}]
  const plan=trees=>parkPlan({ zones, trees, trail:[[0,-20],[0,20]], obstacles:[],radius:50,unlockedZones:['A'],unlockedSpecies:['oak','birch'],species:[spec('oak'),spec('birch')],quietZones:{} })[0]
  const spot=plan([]).site
  assert.ok(spot)
  const snag={...tree('oak'),x:spot.x,z:spot.z,dead:true}
  assert.equal(zonePull([snag],'A',0),1)
  const occupied=plan([snag]); assert.notDeepEqual(occupied.site,spot); assert.equal(occupied.types,0)
  const birch=tree('birch')
  assert.equal(crowHabitat([snag,birch],['A'],{A:true},'clear',false),undefined)
  snag.keptHabitat=true
  assert.equal(habitatStatus([snag,birch],'A',true,false).mature.length,1)
  assert.equal(crowHabitat([snag,birch],['A'],{A:true},'clear',false),snag)
  assert.deepEqual(plan([]).site,spot)
})

test('old save rows and new risk/habitat states survive export-import', () => {
  const format = data => JSON.stringify({ format:'arboretum-save', version:1, data })
  const data=snapshot({trees:[{...tree('oak'),risk:true,vitality:36}, {...tree('birch'),dead:true,deadDay:60,keptHabitat:true,vitality:0}]})
  assert.deepEqual(parseSaveFile(format(data),8,100).trees,data.trees)
  data.trees=[{spec:'oak',stage:2,x:0,z:0,zoneId:'A',plantedDay:0}]
  assert.deepEqual(parseSaveFile(format(data),8,100).trees,data.trees)
  data.trees[0].vitality = -2
  assert.throws(()=>parseSaveFile(format(data),8,100),/data/)
})


test('a lone tree takes no lethal fire hit; one last-day care saves a warning tree', () => {
  const single=game(), lone=[tree()]
  assert.equal(day(single,lone,57).length,0)
  for(let d=58;d<=62;d++) day(single,lone,d)
  assert.ok(!lone[0].dead && !lone[0].risk)
  const state=game(), trees=[tree('oak'),tree('pine')]
  const [{rec}]=day(state,trees,57)
  for(let d=58;d<=60;d++) day(state,trees,d)
  assert.equal(rec.vitality,12)
  assert.ok(careTree(state,rec)); assert.ok(!rec.risk)
  day(state,trees,61); assert.ok(!rec.dead)
})
