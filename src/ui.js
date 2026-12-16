import { getHealth, nurseryIssue, stressNames, stressHints } from './forest-health.js'
import { BUTTERFLY, CROW, RABBIT, EAGLE, SQUIRREL, PILOT_ZONE, wildlifeName, habitatStatus } from './ecology-rules.js'
import { weatherLabel, weatherAt, recentRain } from './weather.js'
// HUD, sheets (심기/도감/경영), toasts, planting banner.
import { SPECIES, STAGES } from './trees.js'
import { ZONES } from './world.js'
import {
  state, spec, zone, SEASONS, yearOf, dayOfSeason, GRADES, COMP_REWARDS,
  plantSeed, sellSeedling, fulfillOrder, visitorCapacity, restoreForest, seasonOf,
  waterSeedling, waterAll, plantAllBeds, sellReady,
} from './sim.js'

const $ = (id) => document.getElementById(id)
const won = (n) => n.toLocaleString('ko-KR') + '원'

export const thumbs = new Map() // specId -> dataURL (mature model snapshot)

export function toast(msg) {
  const el = document.createElement('div')
  el.className = 'toast'
  el.textContent = msg
  $('toasts').appendChild(el)
  setTimeout(() => el.remove(), 2700)
}

export function updateHUD(grove, visitors, weather) {
  $('st-date').textContent = `${yearOf(state.day)}년차 · ${SEASONS[Math.floor(state.day / 10) % 4]} ${dayOfSeason(state.day)}일 · ${weatherLabel[weather.kind]}`
  $('st-money').textContent = won(state.money)
  $('st-visitors').textContent = visitors
  $('st-rep').textContent = Math.round(state.reputation)
}

// ---------- sheet plumbing ----------
let openKind = null
let ctx = null // {grove, beds, actions}
export function initUI(context) {
  ctx = context
  for (const btn of document.querySelectorAll('#speed button'))
    btn.onclick = () => {
      state.speed = Number(btn.dataset.s)
      document.querySelectorAll('#speed button').forEach((b) => b.classList.toggle('on', b === btn))
    }
  $('nav-plant').onclick = () => toggleSheet('plant')
  $('nav-comp').onclick = () => toggleSheet('comp')
  $('nav-mgmt').onclick = () => toggleSheet('mgmt')
  $('sheet-wrap').onclick = (e) => { if (e.target.id === 'sheet-wrap') closeSheet() }
  $('plant-cancel').onclick = () => { setPlantMode(null); setPlaceMode(null) }
}
export function closeSheet() {
  $('sheet-wrap').classList.remove('open')
  openKind = null
  for (const b of document.querySelectorAll('#nav button')) b.classList.remove('on')
}
function toggleSheet(kind) {
  if (openKind === kind) return closeSheet()
  openKind = kind
  for (const b of document.querySelectorAll('#nav button')) b.classList.remove('on')
  $({ plant: 'nav-plant', comp: 'nav-comp', mgmt: 'nav-mgmt' }[kind]).classList.add('on')
  renderSheet()
  $('sheet-wrap').classList.add('open')
}
export function openCompendium() { if (openKind !== 'comp') toggleSheet('comp'); else renderSheet() }
export function rerenderIfOpen() { if (openKind) renderSheet() }

function renderSheet() {
  const body = $('sheet-body')
  if (openKind === 'plant') renderPlant(body)
  else if (openKind === 'comp') renderComp(body)
  else renderMgmt(body)
}

// ---------- 심기 ----------
function renderPlant(body) {
  $('sheet-title').textContent = '심기'
  $('sheet-sub').textContent = `보유 ${won(state.money)}`
  const nurseryCards = state.nursery.map((n, i) => {
    const ready = n.growth >= 2
    return `<div class="card" data-nursery="${i}">
      ${thumbs.get(n.spec.id) ? `<img src="${thumbs.get(n.spec.id)}">` : '<div style="height:56px"></div>'}
      <div class="nm">${n.spec.ko}</div>
      <div class="lat">${GRADES[n.grade]} · ${ready ? '완성' : STAGES[Math.floor(n.growth)] + ' ' + Math.round((n.growth % 1) * 100) + '%'}</div>
      <div class="cost">${ready ? '정원에 옮겨심기' : '키우는 중'}</div>
    </div>`
  }).join('')
  const seedCards = SPECIES.filter((s) => state.unlockedSpecies.includes(s.id)).map((s) => {
    const seedCost = Math.round(s.cost * 0.35)
    return `<div class="card" data-seed="${s.id}">
      ${thumbs.get(s.id) ? `<img src="${thumbs.get(s.id)}">` : '<div style="height:56px"></div>'}
      <div class="nm">${s.ko}</div>
      <div class="lat">${s.hint}</div>
      <div class="cost">씨앗 ${won(seedCost)}</div>
      <button class="btn ghost" data-seed-all="${s.id}" style="margin-top:6px;font-size:11px;padding:4px 8px">빈 상자에 모두 심기</button>
    </div>`
  }).join('')
  body.innerHTML = `
    <p style="font:500 12px 'Noto Sans KR';color:var(--ink-soft);margin-bottom:8px">묘목장 (자란 묘목을 눌러 정원에 옮겨심기)</p>
    <div class="cards" style="margin-bottom:14px">${nurseryCards || '<p style="grid-column:1/-1;font:400 12px \'Noto Sans KR\';color:var(--ink-soft);padding:10px 0">비어 있습니다. 아래에서 씨앗을 골라 묘목장에 심으세요.</p>'}</div>
    <p style="font:500 12px 'Noto Sans KR';color:var(--ink-soft);margin-bottom:8px">씨앗 주머니 (묘목장 빈 상자에 자동으로 심김)</p>
    <div class="cards">${seedCards}</div>`
  body.querySelectorAll('[data-seed]').forEach((el) => {
    el.onclick = () => {
      const s = spec(el.dataset.seed)
      const freeBed = ctx.beds.findIndex((_, i) => !state.nursery.some((n) => n.slot === i))
      if (freeBed < 0) return toast('묘목장이 가득 찼습니다')
      if (plantSeed(freeBed, s.id)) {
        toast(`묘목장에 ${s.ko} 씨앗을 심었습니다`)
        ctx.actions.refreshNursery()
        rerenderIfOpen()
      } else toast('자금이 부족합니다')
    }
  })
  body.querySelectorAll('[data-seed-all]').forEach((el) => {
    el.onclick = (e) => {
      e.stopPropagation()
      const s = spec(el.dataset.seedAll)
      const n = plantAllBeds(s.id, ctx.beds.length)
      if (n > 0) {
        toast(`${s.ko} 씨앗 ${n}개를 모두 심었습니다`)
        ctx.actions.refreshNursery()
        rerenderIfOpen()
      } else toast(state.nursery.length >= ctx.beds.length ? '묘목장이 가득 찼습니다' : '자금이 부족합니다')
    }
  })
  body.querySelectorAll('[data-nursery]').forEach((el) => {
    el.onclick = () => {
      const n = state.nursery[Number(el.dataset.nursery)]
      if (!n) return
      if (n.growth < 2) return toast('아직 자라는 중입니다')
      closeSheet()
      setPlantMode(n)
    }
  })
}

// ---------- planting mode ----------
let plantTarget = null
export function setPlantMode(n) {
  plantTarget = n
  const b = $('plant-banner')
  if (n) {
    $('plant-label').textContent = `${n.spec.ko} · ${GRADES[n.grade]} — 심을 구역을 누르세요`
    b.classList.add('on')
  } else b.classList.remove('on')
}
export function getPlantTarget() { return plantTarget }

// ---------- facility placement mode (매점/카페 위치를 탭으로 지정) ----------
let placeTarget = null
const PLACE_LABEL = { shop: '매점을 놓을 자리를 누르세요 (산책로 근처, 6,000원)', cafe: '카페를 놓을 자리를 누르세요 (산책로 근처, 15,000원)' }
export function setPlaceMode(kind) {
  placeTarget = kind
  const b = $('plant-banner')
  if (kind) { $('plant-label').textContent = PLACE_LABEL[kind]; b.classList.add('on') }
  else if (!plantTarget) b.classList.remove('on')
}
export function getPlaceTarget() { return placeTarget }
export function tryPlantAt(x, z) {
  if (!plantTarget) return false
  const zn = ctx.actions.zoneAt(x, z)
  if (!zn) { toast('심을 수 있는 구역이 아닙니다'); return true }
  ctx.actions.plantFromNursery(plantTarget, zn, x, z)
  plantTarget = null
  $('plant-banner').classList.remove('on')
  return true
}

// ---------- 도감 ----------
function renderComp(body) {
  $('sheet-title').textContent = '수목 도감'
  const done = state.compRewards.includes(10)
  $('sheet-sub').textContent = `${state.discovered.length} / ${SPECIES.length}종${done ? " · 칭호 '수목원장'" : ''}`
  const rewardRows = COMP_REWARDS.map((r) => {
    const got = state.compRewards.includes(r.n)
    return `<div class="rowline" style="margin-top:4px;opacity:${got ? 0.55 : 1}">
      <span style="font:500 12.5px 'Noto Sans KR'">${got ? '✓ ' : ''}${r.label}</span>
      <span style="font:500 12px 'Noto Sans KR';color:var(--ink-soft)">${won(r.money)}${r.rep ? ` · 평판 +${r.rep}` : ''}${r.title ? ` · 칭호 '${r.title}'` : ''}</span></div>`
  }).join('')
  const wildlife = `<div class="mrow wildlife-log"><h3>생태 도감 <span class="val">${state.wildlife.length} / 5</span></h3>
      ${[BUTTERFLY, CROW, EAGLE, RABBIT, SQUIRREL].map(id => { const obs = state.wildlife.find(item => item.id === id); return `<p>${obs ? `✓ ${wildlifeName[id]} · ${zone(obs.zoneId).ko}에서 관찰` : `미발견 · ${wildlifeName[id]}`}</p>` }).join('')}
      <p>${state.wildlife.some(x => x.id === BUTTERFLY) ? '다음 서식지 힌트: 서로 다른 성목 두 종을 키우고 경영에서 조용한 구역으로 지정하면, 맑은 날 까마귀가 찾아옵니다.' : `${zone(PILOT_ZONE).ko}에 어린나무 이상 벚나무가 있으면 맑은 봄날 나비가 찾아옵니다.`}</p></div>`
  body.innerHTML = `${wildlife}<div class="mrow"><h3>수집 보상</h3>${rewardRows}</div><div class="comp-grid">` + SPECIES.map((s) => {
    const found = state.discovered.includes(s.id)
    const count = ctx.grove.trees.filter((t) => t.spec.id === s.id).length
    if (!found)
      return `<div class="comp-item unknown"><div class="sil">?</div><div class="nm">미발견</div><div class="meta">${state.unlockedSpecies.includes(s.id) ? s.hint : '씨앗 상점에서 개방'}</div></div>`
    return `<div class="comp-item">
      ${thumbs.get(s.id) ? `<img src="${thumbs.get(s.id)}">` : ''}
      <div class="nm">${s.ko}</div>
      <div class="meta">${s.name}</div>
      <div class="meta">정원 ${count}그루</div>
    </div>`
  }).join('') + `</div><p class="meta"><a href="./licenses/ecology-squirrel.txt" target="_blank" rel="noopener">에셋 출처: 다람쥐 · Simon Graff (CC BY 3.0)</a></p>`
}

// ---------- 경영 ----------
function renderMgmt(body) {
  $('sheet-title').textContent = '경영'
  $('sheet-sub').textContent = `누적 수입 ${won(state.totalEarned)}`
  const cap = visitorCapacity(ctx.grove.trees)
  const orderRows = state.orders.map((o, i) => {
    const s = spec(o.specId)
    const have = state.nursery.filter((n) => n.spec.id === o.specId && n.grade >= o.grade).length
    return `<div class="mrow"><h3>주문: ${s.ko} ${GRADES[o.grade]} × ${o.qty} <span class="val">${won(o.reward)}</span></h3>
      <p>남은 기한 ${Math.ceil(o.daysLeft)}일 · 보유 ${have}/${o.qty}</p>
      <button class="btn" data-order="${i}" ${have >= o.qty ? '' : 'disabled'}>납품</button></div>`
  }).join('')
  const sellRows = state.nursery.length
    ? state.nursery.map((n, i) => {
        const price = Math.round(n.spec.cost * 0.5 * [1, 1.8, 3.2][n.grade])
        return `<div class="mrow"><div class="rowline"><h3>${n.spec.ko} · ${GRADES[n.grade]}</h3>
          <span><button class="btn ghost" data-water="${i}" ${n.moist > 0.95 ? 'disabled' : ''}>물 주기</button>
          <button class="btn ghost" data-sell="${i}">${won(price)}에 판매</button></span></div>
          <p>수분 ${Math.round(n.moist * 100)}% · 성장 ${Math.round(n.growth / 2 * 100)}%</p>
          ${(() => { const issue=nurseryIssue(n,seasonOf(state.day),weatherAt(state.day).kind==='rain'); return issue ? `<p class="stress-note">${stressNames[issue]} · ${issue==='drought'?'물을 주세요.':'다른 수종을 섞어 심으면 회복합니다.'}</p>` : '' })()}</div>`
      }).join('')
    : '<p style="font:400 12px \'Noto Sans KR\';color:var(--ink-soft);padding:8px 2px">묘목장이 비어 있습니다.</p>'
  body.innerHTML = `
    <div class="mrow"><div class="rowline"><h3>자동 위임</h3><button class="tgl ${state.auto.on ? 'on' : ''}" id="m-auto"><i></i></button></div>
      <p>선택한 일만 맡깁니다.</p>
      <div class="rowline" style="margin-top:6px"><span style="font:500 12.5px 'Noto Sans KR'">물 주기</span><button class="tgl ${state.auto.water ? 'on' : ''}" id="m-auto-water"><i></i></button></div>
      <div class="rowline" style="margin-top:6px"><span style="font:500 12.5px 'Noto Sans KR'">여유 자금으로 씨앗 심기</span><button class="tgl ${state.auto.plant ? 'on' : ''}" id="m-auto-plant"><i></i></button></div>
      <div class="rowline" style="margin-top:6px"><span style="font:500 12.5px 'Noto Sans KR'">꽉 차면 최고급 묘목 판매</span><button class="tgl ${state.auto.sell ? 'on' : ''}" id="m-auto-sell"><i></i></button></div></div>

    <div class="mrow" id="habitat-summary"><h3>서식지 관리</h3>
      <p>다람쥐는 여름과 가을의 조용한 참나무·소나무 숲에서 찾아보세요.</p>
      <p>계절 관찰: 맑은 가을 4~9일에는 하늘을, 겨울에 눈이 쌓이면 산책로 주변 발자국을 살펴보세요.</p>
      <p>조용한 구역에는 손님이 새로 들르지 않고 산책로만 지나갑니다. 수목이 모이면 새가 찾아옵니다.</p>
      ${ZONES.filter(z => state.unlockedZones.includes(z.id)).map(z => {
        const h = habitatStatus(ctx.grove.trees, z.id, state.quietZones[z.id], recentRain(state.day)), health=getHealth(state,z.id)
        return `<div class="habitat-zone"><div class="rowline"><strong>${z.ko}</strong><button class="btn ghost" data-quiet="${z.id}" aria-pressed="${h.quiet}">${h.quiet ? '조용한 구역 해제' : '조용한 구역 지정'}</button></div><p>성목 ${h.mature.length}그루 · ${h.diversity}종 · 습도 ${h.moisture}% · 숲 건강 ${health.score}%</p>
          ${health.issue ? `<p class="stress-note">${stressNames[health.issue]} · ${stressHints[health.issue]}</p><button class="btn ghost" data-restore-forest="${z.id}" ${health.careDay===Math.floor(state.day)?'disabled':''}>${{drought:'물 주기',insects:'피해 관리',storm:'산책로 정리',fire:'복원 작업'}[health.issue]}</button>` : ''}</div>`
      }).join('')}
    </div>
    <div class="mrow"><h3>입장료 <span class="val">${won(state.admission)}</span></h3>
      <input type="range" id="m-adm" min="0" max="5000" step="250" value="${state.admission}">
      <p>예상 방문객 약 ${cap}명/일 — 비쌀수록 줄어듭니다. 평판과 수종 다양성이 손님을 부릅니다. 비와 눈에는 손님이 줄어듭니다.</p>
      <p>최근 방문객 만족도 ${state.satAvg == null ? '–' : Math.round(state.satAvg) + '%'} — 만족한 손님이 평판을 올리고 더 많이 씁니다.</p></div>

    <div class="mrow"><h3>하늘 정원(C) 프리미엄 티켓 <span class="val">${won(state.premiumTicket)}</span></h3>
      <input type="range" id="m-prem" min="0" max="8000" step="500" value="${state.premiumTicket}" ${state.unlockedZones.includes('C') ? '' : 'disabled'}>
      <p>${state.unlockedZones.includes('C') ? 'C 구역 입장에 추가로 받습니다.' : 'C 구역 개방 후 설정할 수 있습니다.'}</p></div>

    <div class="mrow"><h3>시설</h3>
      <p>놓을 자리를 직접 고릅니다. 매점: 방문객 15% 증가, 도감 수집이 많을수록 기념품 매출 증가 · 카페: 20% 증가, 비 오는 날엔 손님 한 사람당 카페 지출 증가</p>
      <button class="btn" id="m-shop" ${state.buildings.shop || state.money < 6000 ? 'disabled' : ''}>매점 짓기 ${won(6000)}</button>
      <button class="btn" id="m-cafe" ${state.buildings.cafe || state.money < 15000 ? 'disabled' : ''}>카페 짓기 ${won(15000)}</button></div>

    <div class="mrow"><h3>기부함</h3><p>구역에 놓으면 손님이 매력만큼 기부합니다 (구역당 2,000원)</p>
      ${ZONES.map((z) => `<div class="rowline" style="margin-top:6px"><span style="font:500 12.5px 'Noto Sans KR'">${z.ko}</span>
        <button class="btn ghost" data-box="${z.id}" ${state.donationBoxes[z.id] || state.money < 2000 || !state.unlockedZones.includes(z.id) ? 'disabled' : ''}>${state.donationBoxes[z.id] ? '설치됨' : won(2000)}</button></div>`).join('')}</div>

    <div class="mrow"><h3>구역 개방</h3>
      ${ZONES.filter((z) => !state.unlockedZones.includes(z.id)).map((z) => `<button class="btn" data-zone="${z.id}" ${state.money < z.cost ? 'disabled' : ''}>${z.ko} 개방 ${won(z.cost)}</button>`).join(' ') || '<p>모든 구역이 열렸습니다.</p>'}</div>

    <div class="mrow"><h3>씨앗 개방</h3>
      ${SPECIES.filter((s) => !state.unlockedSpecies.includes(s.id)).map((s) => `<button class="btn ghost" data-unlock="${s.id}" style="margin:4px 4px 0 0" ${state.money < s.cost ? 'disabled' : ''}>${s.ko} ${won(s.cost)}</button>`).join('') || '<p>모든 씨앗을 개방했습니다.</p>'}</div>

    <div class="mrow"><h3>묘목 주문 게시판</h3>${orderRows || '<p>새 주문을 기다리는 중입니다.</p>'}</div>
    <div class="mrow"><h3>묘목 관리</h3>
      <div style="margin-bottom:8px">
        <button class="btn ghost" id="m-water-all" ${state.nursery.length ? '' : 'disabled'}>모두 물 주기</button>
        <button class="btn ghost" id="m-sell-ready" ${state.nursery.some((n) => n.growth >= 2) ? '' : 'disabled'}>완성 묘목 모두 판매</button>
      </div>${sellRows}</div>
  `
  body.querySelectorAll('[data-restore-forest]').forEach(btn => btn.onclick = () => {
    if (!restoreForest(btn.dataset.restoreForest)) return
    ctx.actions.save(); toast('숲이 회복되고 있습니다'); rerenderIfOpen()
  })
  body.querySelectorAll('[data-quiet]').forEach(btn => btn.onclick = () => {
    const id = btn.dataset.quiet
    state.quietZones[id] = !state.quietZones[id]
    ctx.actions.save()
    rerenderIfOpen()
  })
  $('m-auto').onclick = () => { state.auto.on = !state.auto.on; toast(state.auto.on ? '자동 위임을 켰습니다' : '자동 위임을 껐습니다'); rerenderIfOpen() }
  for (const [id, key] of [['m-auto-water', 'water'], ['m-auto-plant', 'plant'], ['m-auto-sell', 'sell']])
    $(id).onclick = () => { state.auto[key] = !state.auto[key]; rerenderIfOpen() }
  $('m-water-all').onclick = () => {
    const c = waterAll()
    toast(c ? `묘목 ${c}개에 물을 줬습니다` : '모든 묘목의 수분이 충분합니다')
    rerenderIfOpen()
  }
  $('m-sell-ready').onclick = () => {
    const { count, total } = sellReady()
    if (count) {
      toast(`완성 묘목 ${count}개 판매 +${won(total)}`)
      ctx.actions.refreshNursery(); rerenderIfOpen()
    } else toast('주문에 필요 없는 완성 묘목이 없습니다')
  }
  $('m-adm').oninput = (e) => { state.admission = Number(e.target.value); rerenderIfOpen() }
  const prem = $('m-prem')
  if (prem) prem.oninput = (e) => { state.premiumTicket = Number(e.target.value); rerenderIfOpen() }
  $('m-shop').onclick = () => { closeSheet(); setPlaceMode('shop') }
  $('m-cafe').onclick = () => { closeSheet(); setPlaceMode('cafe') }
  body.querySelectorAll('[data-box]').forEach((b) => b.onclick = () => {
    state.money -= 2000; state.donationBoxes[b.dataset.box] = true
    ctx.actions.addDonationBox(b.dataset.box); toast('기부함을 놓았습니다'); rerenderIfOpen()
  })
  body.querySelectorAll('[data-zone]').forEach((b) => b.onclick = () => {
    const z = zone(b.dataset.zone)
    state.money -= z.cost; state.unlockedZones.push(z.id)
    ctx.actions.unlockZone(z.id); toast(`${z.ko}을(를) 개방했습니다`); rerenderIfOpen()
  })
  body.querySelectorAll('[data-unlock]').forEach((b) => b.onclick = () => {
    const s = spec(b.dataset.unlock)
    state.money -= s.cost; state.unlockedSpecies.push(s.id)
    toast(`${s.ko} 씨앗을 개방했습니다`); rerenderIfOpen()
  })
  body.querySelectorAll('[data-water]').forEach((b) => b.onclick = () => {
    const n = state.nursery[Number(b.dataset.water)]
    if (!n) return
    waterSeedling(n)
    toast(`${n.spec.ko} 묘목에 물을 줬습니다`)
    rerenderIfOpen()
  })
  body.querySelectorAll('[data-sell]').forEach((b) => b.onclick = () => {
    const n = state.nursery[Number(b.dataset.sell)]
    if (!n) return
    const p = sellSeedling(n)
    toast(`${n.spec.ko} 묘목 판매 +${won(p)}`)
    ctx.actions.refreshNursery(); rerenderIfOpen()
  })
  body.querySelectorAll('[data-order]').forEach((b) => b.onclick = () => {
    const o = state.orders[Number(b.dataset.order)]
    if (!o) return
    const r = fulfillOrder(o)
    if (r) { toast(`주문 납품 완료 +${won(r)}`); ctx.actions.refreshNursery(); rerenderIfOpen() }
  })
}
