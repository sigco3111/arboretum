import { test } from 'node:test'
import assert from 'node:assert/strict'
import { state, spec, plantSeed, tick, seedlingPrice, sellSeedling, fulfillOrder, orderPayout, visitorCapacity, visitorInterval, visitorVisit, premiumReady, premiumDemand, collectAdmission, attendanceWeek, autoTick, resetAutoPlantClock } from './src/sim.js'
import { parseSaveFile } from './src/save-files.js'
import { snapshot, newOrder } from './src/sim.js'
import { selectNurserySeed } from './src/park-plan.js'
const initial = structuredClone(state)
const reset = () => Object.assign(state, structuredClone(initial))
const tree = (id, zoneId = 'A') => ({spec:spec(id), zoneId, stage:1})

test('a seed cannot be flipped; sale and transplant both start with a fully grown tree', () => {
  reset()
  const n = plantSeed(0,'oak'), afterSeed = state.money
  const o = {specId:'oak', qty:1, grade:0, reward:100, daysLeft:11}
  state.orders.push(o)
  assert.equal(sellSeedling(n),0)
  assert.equal(fulfillOrder(o),0)
  assert.equal(state.money,afterSeed)
  for(let i=0;i<141;i++) { n.moist=1; tick(.05,[]) }
  assert.equal(n.growth,2); assert.equal(n.grade,2)
  const payout=orderPayout(o)
  assert.equal(fulfillOrder(o),payout)
  assert.equal(state.money,afterSeed+payout)
  assert.equal(fulfillOrder(o),0)
  assert.equal(seedlingPrice(n),1920)
})

test('cash arrives at the gate, and checkout adds no second base fee', () => {
  reset(); collectAdmission(1000)
  assert.equal(state.money,6000)
  assert.equal(attendanceWeek()[0].gate,1000)
  assert.equal(attendanceWeek()[0].arrivals,1)
  assert.ok(plantSeed(0,'oak'))
  assert.equal(visitorVisit([],['A'],'clear').spend,0)
  assert.equal(visitorVisit([],['C'],'clear').spend,2000)
  assert.equal(visitorVisit([],['C'],'clear').gate,2000)
})

test('public diversity earns higher attendance than duplicates; quiet trees do not attract visitors', () => {
  reset()
  const empty=visitorCapacity([],'clear'), one=visitorCapacity([tree('oak')],'clear')
  const varied=[tree('oak'),tree('birch'),tree('pine'),tree('cherry')]
  const cap=visitorCapacity(varied,'clear')
  assert.ok(empty===1 && one>empty && cap>visitorCapacity(varied.map(()=>tree('oak')),'clear'))
  assert.ok(visitorInterval(cap,'clear',.5)<visitorInterval(empty,'clear',.5))
  assert.ok(visitorCapacity(varied,'rain')<cap)
  state.quietZones.A=true
  assert.equal(visitorCapacity(varied,'clear'),empty)
  const normalIncomeRate=state.admission/visitorInterval(empty,'clear',.5)
  state.admission=5000
  assert.ok(state.admission/visitorInterval(empty,'clear',.5) < normalIncomeRate)
})

test('automation keeps recommended stock, avoids unfillable orders and keeps a cash reserve', () => {
  reset(); resetAutoPlantClock()
  const plan=[{site:{}, suggested:'oak', local:[], zone:{id:'A',ko:'참나무 광장'}}]
  const beds=[{}, {}]
  state.auto.on=true; state.auto.plant=false
  const oak=plantSeed(0,'oak'), pine=plantSeed(1,'pine')
  for(const n of [oak,pine]) {n.grade=2; n.growth=2}
  autoTick(()=>plan,beds); assert.deepEqual(state.nursery,[oak])
  const select=(order)=>selectNurserySeed({plan:[],orders:[order],nursery:[], unlocked:[spec('oak')],money:5000,season:0})
  const order={specId:'oak',grade:2,qty:1,daysLeft:6}
  assert.equal(select(order),null)
  assert.equal(select({...order,daysLeft:11})?.spec.id,'oak')
  state.auto.plant=true; state.money=1000; state.nursery=[]
  autoTick(()=>plan,beds); assert.equal(state.money,685); assert.equal(state.nursery[0].spec.id,'birch')
})


test('new 11-day orders and remaining legacy 6-day orders survive save export/import', () => {
  reset()
  const fresh=newOrder(state.day), legacy={...newOrder(state.day),daysLeft:6}
  state.orders.push(fresh,legacy)
  const payload={format:'arboretum-save',version:1,data:snapshot({trees:[]})}
  const parsed=parseSaveFile(JSON.stringify(payload),8,100)
  assert.deepEqual(parsed.orders,[fresh,legacy])
  fresh.daysLeft=12
  assert.throws(()=>parseSaveFile(JSON.stringify(payload),8,100),/data/)
})


test('a premium visit needs living trees, responds to price and keeps the agreed surcharge', () => {
  reset(); state.unlockedZones.push('C')
  const first=tree('oak','C'), second=tree('cherry','C')
  assert.equal(premiumDemand([first]),0)
  assert.equal(premiumReady([first,{...second,dead:true}]),false)
  assert.equal(premiumReady([first,{...second,risk:true}]),false)
  const demand=premiumDemand([first,second])
  assert.ok(demand>0)
  state.premiumTicket=8000
  assert.ok(premiumDemand([first,second]) < demand)
  assert.equal(visitorVisit([first,second],['C'],'clear',2000).gate,2000)
  assert.equal(visitorVisit([first,second],['A'],'clear',2000).gate,0)
})
