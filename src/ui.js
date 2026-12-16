import { getHealth, nurseryIssue, stressNames, stressHints } from './forest-health.js'
import { BUTTERFLY, CROW, RABBIT, EAGLE, SQUIRREL, PILOT_ZONE, wildlifeName, habitatStatus } from './ecology-rules.js'
import { weatherLabel, weatherAt, recentRain } from './weather.js'
// HUD, sheets (심기/도감/경영), toasts, planting banner.
import { SPECIES, STAGES } from './trees.js'
import { ZONES, PATHS, PLOT } from './world.js'
import { zonePull } from './park-plan.js'
import { MAX_SAVE_BYTES } from './save-files.js'
import {
  state, spec, zone, SEASONS, yearOf, dayOfSeason, GRADES, COMP_REWARDS,
  plantSeed, sellSeedling, fulfillOrder, orderStock, orderPayout, visitorCapacity, restoreForest, seasonOf,
  waterSeedling, waterAll, plantAllBeds, sellReady, seedlingPrice, attendanceWeek, premiumReady,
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
      ctx.actions.save()
    }
  document.querySelectorAll('#speed button').forEach(b => b.classList.toggle('on', Number(b.dataset.s) === state.speed))
  initSaveUI()
  initVisitorUI()
  $('nav-plant').onclick = () => toggleSheet('plant')
  $('nav-comp').onclick = () => toggleSheet('comp')
  $('nav-mgmt').onclick = () => toggleSheet('mgmt')
  $('nav-park').onclick = () => toggleSheet('park')
  $('sheet-close').onclick = closeSheet
  document.addEventListener('keydown',e=>{ if (e.key!=='Escape' || $('save-confirm').open) return; if (openKind) closeSheet(); else ctx.actions.stopFollow() })
  $('sheet-wrap').onclick = (e) => { if (e.target.id === 'sheet-wrap') closeSheet() }
  $('save-status').onclick = () => toggleSheet('save')
  $('plant-cancel').onclick = () => setPlaceMode(null)
}
export function closeSheet() {
  $('sheet-wrap').classList.remove('open','park-sheet')
  $('save-status').setAttribute('aria-expanded', 'false')
  openKind = null
  for (const b of document.querySelectorAll('#nav button')) b.classList.remove('on')
}
function toggleSheet(kind) {
  if (openKind === kind) return closeSheet()
  openKind = kind
  for (const b of document.querySelectorAll('#nav button')) b.classList.remove('on')
  $({ plant: 'nav-plant', comp: 'nav-comp', mgmt: 'nav-mgmt', park:'nav-park', save:'save-status' }[kind]).classList.add('on')
  $('save-status').setAttribute('aria-expanded', String(kind === 'save'))
  $('sheet-wrap').classList.toggle('park-sheet',kind==='park')
  $('sheet-body').scrollTop=0
  renderSheet()
  $('sheet-wrap').classList.add('open')
}
export function openCompendium() { if (openKind !== 'comp') toggleSheet('comp'); else renderSheet() }
export function rerenderIfOpen() { if (openKind) renderSheet() }
export function refreshForestSheets() { if (openKind === 'park' || openKind === 'mgmt') renderSheet() }

function renderSheet() {
  const body = $('sheet-body')
  if (openKind === 'plant') renderPlant(body)
  else if (openKind === 'comp') renderComp(body)
  else if (openKind === 'park') renderPark(body)
  else if (openKind === 'save') renderSave(body)
  else renderMgmt(body)
}

// ---------- visitor camera controls ----------
let followKey = ''
function initVisitorUI() {
  $('follow-button').onclick = () => ctx.actions.startFollow('third')
  $('follow-first').onclick = () => ctx.actions.startFollow('first')
  $('follow-third').onclick = () => ctx.actions.startFollow('third')
  $('follow-next').onclick = () => ctx.actions.startFollow(undefined, true)
  $('follow-stop').onclick = () => ctx.actions.stopFollow()
}
export function showVisitorFollow(view) {
  const key = view ? `${view.id}|${view.mode}|${view.canAdvance}` : ''
  if (key === followKey) return
  followKey = key
  $('follow-button').hidden = !!view
  $('follow-controls').hidden = !view
  if (!view) return
  $('follow-name').textContent = `방문객 ${view.id}번 따라가는 중`
  $('follow-first').setAttribute('aria-pressed', String(view.mode === 'first'))
  $('follow-third').setAttribute('aria-pressed', String(view.mode === 'third'))
  $('follow-next').disabled = !view.canAdvance
}

// ---------- save sheet ----------
const saveLabels = { saved: '자동 저장됨', error: '자동 저장 불가', invalid: '기존 저장 확인 필요', conflict: '다른 탭과 저장 충돌', test: '테스트 · 저장 안 함' }
let saveMessage = ''
export function showSaveStatus(status) {
  const indicator = $('save-status')
  if (indicator.dataset.status === status) return
  indicator.dataset.status = status
  $('save-label').textContent = saveLabels[status]
  if (openKind === 'save') $('save-detail').textContent = saveDescription(status)
}
function saveDescription(status) {
  if (status === 'error') return '브라우저가 저장을 허용하지 않거나 저장 공간이 부족합니다. 진행을 잃지 않으려면 파일로 내보내세요.'
  if (status === 'invalid') return '기존 저장을 읽을 수 없어 덮어쓰지 않았습니다. 저장 파일을 불러오거나 새 게임을 시작할 수 있습니다.'
  if (status === 'conflict') return '다른 탭이 저장을 바꿔 이 탭에서 덮어쓰지 않았습니다. 이 탭의 진행을 남기려면 파일로 내보낸 뒤 새로고침하세요.'
  if (status === 'test') return '테스트 플레이는 기존 게임 저장을 읽거나 바꾸지 않습니다.'
  return '이 브라우저에 자동 저장되며, 같은 브라우저에서 다시 열면 이어집니다.'
}
function setSaveMessage(text) {
  saveMessage = text
  if ($('save-message')) $('save-message').textContent = text
}
function exportCurrent() {
  try {
    ctx.actions.saveFiles.download()
    setSaveMessage('다운로드가 시작됐습니다. 파일 앱 또는 다운로드 폴더에서 확인하세요.')
  } catch {
    setSaveMessage('파일을 내보내지 못했습니다. 이 탭을 닫기 전에 다시 시도하세요.')
  }
}
function askSaveChange(data) {
  const reset = data === null
  $('save-confirm-title').textContent = reset ? '새 게임을 시작할까요?' : '이 저장 파일을 불러올까요?'
  $('save-confirm-copy').textContent = reset
    ? '이 브라우저의 현재 수목원 기록을 지우고 처음부터 시작합니다. 이미 내보낸 파일은 지워지지 않습니다.'
    : `${yearOf(data.day)}년차 · ${SEASONS[seasonOf(data.day)]} ${dayOfSeason(data.day)}일 · 자금 ${won(data.money)} · 나무 ${data.trees.length}그루. 현재 플레이는 이 기록으로 바뀝니다.`
  const commit = $('save-confirm-commit')
  commit.textContent = reset ? '초기화하고 시작' : '이 기록 불러오기'
  commit.classList.toggle('danger', reset)
  commit.onclick = () => {
    if (ctx.actions.saveFiles.replace(data)) return
    $('save-confirm').close()
    setSaveMessage('기록을 바꾸지 못했습니다. 다른 탭을 닫고 새로고침하거나 브라우저의 저장 설정을 확인하세요.')
  }
  $('save-confirm').showModal()
  $('save-confirm-cancel').focus()
}
function initSaveUI() {
  const input = $('save-input')
  input.onchange = async () => {
    const file = input.files[0]
    input.value = ''
    if (!file) return
    try {
      if (file.size > MAX_SAVE_BYTES) throw new Error('size')
      const data = ctx.actions.saveFiles.parse(await file.text())
      setSaveMessage('')
      if (!$('save-confirm').open) askSaveChange(data)
    } catch {
      setSaveMessage('수목원 저장 파일을 읽을 수 없습니다. 기존 플레이는 그대로입니다.')
    }
  }
  $('save-confirm-cancel').onclick = () => $('save-confirm').close()
  $('save-confirm-backup').onclick = () => { exportCurrent(); $('save-confirm').close() }
}
function renderSave(body) {
  $('sheet-title').textContent = '저장 관리'
  $('sheet-sub').textContent = ''
  const enabled = Boolean(ctx.actions.saveFiles)
  body.innerHTML = `<div class="save-panel">
    <div class="save-card"><h3>자동 저장</h3><p id="save-detail"></p></div>
    <div class="save-card"><h3>파일로 이어하기</h3><p>시크릿 창을 닫기 전이나 다른 기기로 옮기기 전에 파일을 받아 두세요.</p>
      <div class="save-actions"><button type="button" class="btn" id="save-export">저장 파일 내보내기</button>
      <button type="button" class="btn ghost" id="save-import">불러오기</button></div></div>
    <div class="save-card save-reset-card"><h3>새 게임</h3><p>현재 플레이를 지우고 처음부터 시작합니다.</p>
      <button type="button" class="btn ghost danger" id="save-reset">게임 초기화</button></div>
    <p id="save-message" role="status"></p>
  </div>`
  $('save-detail').textContent = saveDescription($('save-status').dataset.status)
  $('save-message').textContent = saveMessage
  for (const id of ['save-export', 'save-import', 'save-reset']) $(id).disabled = !enabled
  $('save-export').onclick = exportCurrent
  $('save-import').onclick = () => $('save-input').click()
  $('save-reset').onclick = () => askSaveChange(null)
}

// ---------- garden dashboard ----------
let selectedZone = 'A', nextDashboardUpdate = 0, metricsKey
const pullLabel = (p) => p.quiet ? '조용한 서식지' : `산책 매력 ×${zonePull(ctx.grove.trees,p.zone.id,seasonOf(state.day)).toFixed(2)}`
function parkMap() {
  const points=PATHS.trail.map(([x,z])=>`${x.toFixed(1)},${z.toFixed(1)}`).join(' ')
  const riskMarks=ctx.grove.trees.filter(t=>!t.dead&&t.risk).map(t=>`<g transform="translate(${t.x} ${t.z})"><circle r="3.5" fill="#a44e14" stroke="#fffdf4" stroke-width=".7"/><text y="2.1" text-anchor="middle" font-size="5.4" fill="#fffdf4" font-weight="800">!</text></g>`).join('')
  const snagMarks=ctx.grove.trees.filter(t=>t.dead).map(t=>`<circle cx="${t.x}" cy="${t.z}" r="2.8" fill="#66503c" stroke="#efe7d4" stroke-width=".6"/>`).join('')
  return `<svg viewBox="${-PLOT.w*.45} ${-PLOT.d*.39} ${PLOT.w*.9} ${PLOT.d*.8}" preserveAspectRatio="xMidYMid meet" class="park-map" role="img" aria-label="구역별 오늘 방문 동선. 색이 짙을수록 방문이 많습니다. 주황색 느낌표는 고사 위험, 갈색 점은 고목입니다.">
    <defs><pattern id="park-grid" width="8" height="8" patternUnits="userSpaceOnUse"><path d="M 0 8 L 0 0 8 0" fill="none" stroke="#bacbb4" stroke-width=".24"/></pattern></defs>
    <rect x="-500" y="-500" width="1000" height="1000" fill="url(#park-grid)"/>
    <polyline points="${points}" fill="none" stroke="#bfa579" stroke-width="1.8" stroke-linecap="round"/>
    ${ZONES.map(z=>{
      const {x0,z0,x1,z1}=z.rect, open=state.unlockedZones.includes(z.id), quiet=state.quietZones[z.id]
      const centerX=(x1+x0)/2,centerZ=(z1+z0)/2
      const fork=PATHS.trail.reduce((best,p)=>Math.abs(p[1]-centerZ)<Math.abs(best[1]-centerZ)?p:best)
      return `<g><rect data-zone-map="${z.id}" x="${x0}" y="${z0}" width="${x1-x0}" height="${z1-z0}" rx="3" fill="${open?'#33845c':'#9d9c89'}" fill-opacity="${z.id===selectedZone ? .44 : .2}" stroke="${z.id===selectedZone ? '#276644' : '#8a9f87'}" stroke-width="${z.id===selectedZone?1.8:.8}" ${!open?'stroke-dasharray="2 2"':''}/>
      ${open&&!quiet?`<path d="M ${fork[0]} ${fork[1]} L ${centerX} ${centerZ}" fill="none" stroke="#ac8a5c" stroke-width="1" stroke-dasharray="1.7 1.4"/>`:''}
      <text x="${centerX}" y="${centerZ-1}" text-anchor="middle" font-size="5.4" fill="#203e30" font-weight="700">${z.id} · ${z.ko}</text>
      <text data-zone-count="${z.id}" x="${centerX}" y="${centerZ+6.5}" text-anchor="middle" font-size="4.4" fill="#315341">${open ? quiet?'조용한 구역':'0회' : '미개방'}</text></g>`
    }).join('')}${riskMarks}${snagMarks}</svg>`
}
function chart(week,key,label) {
  const peak=Math.max(1,...week.map(d=>d[key]))
  const name=d=>`${yearOf(d.day)}년차 ${SEASONS[seasonOf(d.day)]} ${dayOfSeason(d.day)}일`
  const unit=key==='gate'?'원':'명'
  return `<div class="park-chart" role="img" aria-label="${label}: ${week.map(d=>`${name(d)} ${d[key].toLocaleString('ko-KR')}${unit}`).join(', ')}"><span>${label}</span><div class="bars" aria-hidden="true">${week.map(d=>`<i style="--bar:${d[key]/peak*100}%" title="${name(d)} · ${d[key].toLocaleString('ko-KR')}${unit}"></i>`).join('')}</div></div>`
}
export function refreshDashboard(now = performance.now()) {
  if (openKind!=='park' || now<nextDashboardUpdate) return
  nextDashboardUpdate=now+600
  const week=attendanceWeek(), today=week.at(-1), previous=week.at(-2)
  const cap=visitorCapacity(ctx.grove.trees)
  const key=JSON.stringify([week,cap])
  if (key===metricsKey) return
  metricsKey=key
  const fmt=(n)=>n>0?`+${n}`:`${n}`
  $('park-stats').innerHTML=`<div class="park-kpi"><span>오늘 입장</span><strong>${today.arrivals.toLocaleString('ko-KR')}<small>명</small></strong><em>${previous ? `어제 최종 대비 ${fmt(today.arrivals-previous.arrivals)}명` : '오늘부터 기록'}</em></div>
      <div class="park-kpi"><span>오늘 입장료 정산</span><strong>${today.gate.toLocaleString('ko-KR')}<small>원</small></strong><em>매점·기부 제외</em></div>
      <div class="park-kpi"><span>동시 방문 수요</span><strong>${cap}<small>명</small></strong><em>날씨·평판 반영</em></div>`
  $('park-charts').innerHTML=chart(week,'arrivals','입장객')+chart(week,'gate','입장료')
  const top=Math.max(1,...Object.values(today.zones))
  for (const z of ZONES.filter(z=>state.unlockedZones.includes(z.id) && !state.quietZones[z.id])) {
    const count=today.zones[z.id] || 0
    const el=$('sheet-body').querySelector(`[data-zone-count="${z.id}"]`)
    if (el) el.textContent=`${count}회`
    $('sheet-body').querySelector(`[data-zone-map="${z.id}"]`)?.setAttribute('fill-opacity',String(.18+count/top*.59))
  }
}
function treeCareSection() {
  const risky=ctx.grove.trees.filter(t=>!t.dead&&t.risk), snags=ctx.grove.trees.filter(t=>t.dead)
  if (!risky.length && !snags.length) return ''
  const today=Math.floor(state.day)
  const summary=[risky.length?`고사 위험 ${risky.length}그루`:'',snags.length?`고목 ${snags.length}그루`:''].filter(Boolean).join(' · ')
  return `<section class="park-section park-care"><header><b>수목 건강</b><span>${summary}</span></header>
    ${risky.map(t=>`<div class="care-row"><span><b>${t.spec.ko}</b> · ${zone(t.zoneId).ko} · 활력 ${Math.round(t.vitality ?? 100)}%</span><button type="button" class="btn ghost" data-care-tree="${t.id}" ${t.careDay===today?'disabled':''}>${t.careDay===today?'오늘 돌봄 완료':'돌봐 주기'}</button></div>`).join('')}
    ${snags.map(t=>`<div class="care-row"><span><b>${t.spec.ko} 고목</b> · ${zone(t.zoneId).ko}${t.keptHabitat?' · 서식지로 보존 중':''}</span><span class="care-actions">${t.keptHabitat?'':`<button type="button" class="btn ghost" data-keep-snag="${t.id}">서식지로 보존</button>`}<button type="button" class="btn ghost" data-clear-snag="${t.id}">고목 치우기</button></span></div>`).join('')}
    <p class="care-note">고사 위험이 뜨면 하루에 한 번 돌볼 수 있어요. 고목을 서식지로 남기거나, 치운 뒤 묘목장에서 키운 나무를 옮겨 심을 수 있어요.</p></section>`
}
function renderPark(body) {
  const plans=ctx.actions.currentPlan()
  const target=plans.find(p=>p.zone.id===selectedZone) || plans[0]
  selectedZone=target.zone.id
  const s=spec(target.suggested)
  const n=state.nursery.find(n=>n.spec.id===s?.id)
  $('sheet-title').textContent='수목원 현황'
  $('sheet-sub').textContent='오늘의 운영일지'
  const img=thumbs.get(s?.id)
  body.innerHTML=`<div class="park-panel"><div class="park-kpis" id="park-stats"></div>
    <section class="park-section"><header><b>최근 7일</b><span>오늘 · 오른쪽 끝</span></header><div class="park-charts" id="park-charts"></div></section>
    <section class="park-section park-overview"><header><b>오늘의 발길</b><span>구역 방문 횟수</span></header>${parkMap()}${ctx.grove.trees.some(t=>t.risk || t.dead)?'<p class="map-key"><span><i class="care-legend" aria-hidden="true">!</i> 고사 위험</span><span><i class="care-legend snag-legend" aria-hidden="true"></i> 고목</span></p>':''}
    <div class="park-tabs">${plans.map(p=>`<button type="button" aria-pressed="${p===target}" data-park-zone="${p.zone.id}">${p.zone.ko}</button>`).join('')}</div></section>
    <section class="park-target"><div class="park-target-portrait">${img?`<img alt="" src="${img}">`:'<span aria-hidden="true">✦</span>'}</div>
    <div class="park-target-copy"><em>${target.zone.ko} · ${target.local.length}그루 / ${target.types}종</em><b>${s?`${s.ko} 추천`:target.reason}</b><span>${s?target.reason+' · ':''}${s?(n?(n.growth>=2?'묘목 완성':'묘목장에서 키우는 중'):state.unlockedSpecies.includes(s.id)?'씨앗 준비 가능':'씨앗 개방 필요'):pullLabel(target)}</span></div>
    <div class="park-target-actions"><button type="button" class="btn ghost" id="park-preview">${s?'지도에서 실루엣 보기':'지도에서 보기'}</button>${s?'<button type="button" class="btn" id="park-grow">묘목장으로</button>':''}</div></section>${treeCareSection()}</div>`
  body.querySelectorAll('[data-park-zone]').forEach(b=>b.onclick=()=>{ selectedZone=b.dataset.parkZone; renderPark(body); body.querySelector('[aria-pressed="true"]')?.focus({preventScroll:true}) })
  body.querySelectorAll('[data-care-tree]').forEach(b=>b.onclick=()=>{ ctx.actions.careTree(Number(b.dataset.careTree)); rerenderIfOpen() })
  body.querySelectorAll('[data-keep-snag]').forEach(b=>b.onclick=()=>{ if (ctx.actions.keepSnag(Number(b.dataset.keepSnag))) rerenderIfOpen() })
  body.querySelectorAll('[data-clear-snag]').forEach(b=>b.onclick=()=>{ if (confirm('고목을 치울까요? 이 자리를 다시 심는 데 쓸 수 있어요.') && ctx.actions.clearSnag(Number(b.dataset.clearSnag))) closeSheet() })
  $('park-preview').onclick=()=>{ closeSheet(); ctx.actions.previewSite(selectedZone) }
  if (s) $('park-grow').onclick=()=>toggleSheet('plant')
  metricsKey=null; nextDashboardUpdate=0; refreshDashboard()
}

// ---------- nursery ----------
const choiceSlot = (slot)=>state.nursery.find(n=>n.slot===Number(slot))
function renderPlant(body) {
  const goals=ctx.actions.currentPlan(), choices=goals.filter(p=>p.suggested)
  const first=choices.find(p=>p.zone.id===selectedZone) || choices[0]
  const highlighted=id=>choices.some(p=>p.suggested===id)
  const firstSpec=spec(first?.suggested)
  const open=state.unlockedSpecies.includes(firstSpec?.id)
  const goalMarkup=firstSpec?`<div class="nursery-goal"><span><b>${first.zone.ko} 추천 · ${firstSpec.ko}</b><small>${first.reason}</small></span>
    ${!open?`<button type="button" class="btn ghost" id="nursery-unlock" ${state.money<firstSpec.cost?'disabled':''}>개방 ${won(firstSpec.cost)}</button>`:`<button type="button" class="btn ghost" data-grow="${firstSpec.id}">씨앗 심기 ${won(Math.round(firstSpec.cost*.35))}</button>`}</div>`:''
  $('sheet-title').textContent = '묘목장'
  $('sheet-sub').textContent = `보유 ${won(state.money)}`
  const nurseryCards=state.nursery.map(n=>{
    const ready=n.growth>=2
    const progress=Math.min(100,Math.floor(n.growth*50))
    const issue=nurseryIssue(n,seasonOf(state.day),weatherAt(state.day).kind==='rain')
    return `<div class="nursery-card ${highlighted(n.spec.id)?'need-seed':''}">
      <img alt="" src="${thumbs.get(n.spec.id)}"><div class="nursery-info"><b>${n.spec.ko}</b><span>${GRADES[n.grade]} · ${ready?'완성':'성장 '+progress+'%'}</span>${!ready?`<progress max="100" value="${progress}" aria-label="성장률"></progress>`:''}${issue?`<small>${stressNames[issue]}</small>`:''}</div>
      <div class="nursery-actions">${ready?`<button type="button" class="btn ghost" data-nsell="${n.slot}">판매 ${won(seedlingPrice(n))}</button><button type="button" class="btn" data-transplant="${n.slot}" ${goals.some(p=>p.site)?'':'disabled'}>수목원에 심기</button>`:`<button type="button" class="btn ghost" data-nwater="${n.slot}">물 주기</button>`}</div></div>`
  }).join('')
  const seedCards = SPECIES.filter(s=>state.unlockedSpecies.includes(s.id)).sort((a,b)=>Number(highlighted(b.id))-Number(highlighted(a.id))).map(s=>{
    const seedCost=Math.round(s.cost*.35)
    return `<div class="card ${highlighted(s.id)?'need-seed':''}"><img alt="" src="${thumbs.get(s.id)}"><div class="nm">${s.ko}</div><div class="lat">${highlighted(s.id)?'✦ 수목원 추천':s.hint}</div>
      <button class="btn ghost seed-action" data-grow="${s.id}">씨앗 ${won(seedCost)}</button>
      <button class="btn ghost seed-action" data-seed-all="${s.id}">빈 상자에 모두</button></div>`
  }).join('')
  body.innerHTML=`${goalMarkup}<p class="nursery-empty">판매하면 바로 수입을 얻고, 관람 구역에 다양한 수종을 심으면 손님이 늘어납니다.</p><h3 class="nursery-heading">키우는 묘목 <span>${state.nursery.length} / ${ctx.beds.length}</span></h3>
    <div class="nursery-list">${nurseryCards || '<p class="nursery-empty">아래에서 씨앗을 골라 묘목을 키워 보세요.</p>'}</div>
    <h3 class="nursery-heading">씨앗 주머니</h3><div class="cards">${seedCards}</div>`
  const unlock=$('nursery-unlock')
  if (unlock) unlock.onclick=()=>{
    if (state.money<firstSpec.cost || state.unlockedSpecies.includes(firstSpec.id)) return
    state.money-=firstSpec.cost; state.unlockedSpecies.push(firstSpec.id)
    toast(`${firstSpec.ko} 씨앗을 개방했습니다`); ctx.actions.save(); rerenderIfOpen()
  }
  const after=()=>{ctx.actions.refreshNursery(); ctx.actions.save(); rerenderIfOpen()}
  body.querySelectorAll('[data-grow]').forEach(b=>b.onclick=()=>{
    const slot=ctx.beds.findIndex((_,i)=>!choiceSlot(i))
    if (slot<0) return toast('묘목장이 가득 찼습니다')
    const n=plantSeed(slot,b.dataset.grow)
    if (!n) return toast('자금이 부족합니다')
    toast(`묘목장에 ${n.spec.ko} 씨앗을 심었습니다`); after()
  })
  body.querySelectorAll('[data-seed-all]').forEach(b=>b.onclick=()=>{
    const s=spec(b.dataset.seedAll), count=plantAllBeds(s.id,ctx.beds.length)
    if (!count) return toast(state.nursery.length>=ctx.beds.length?'묘목장이 가득 찼습니다':'자금이 부족합니다')
    toast(`${s.ko} 씨앗 ${count}개를 심었습니다`); after()
  })
  body.querySelectorAll('[data-nwater]').forEach(b=>b.onclick=()=>{
    const n=choiceSlot(b.dataset.nwater)
    if (!n) return
    waterSeedling(n); toast(`${n.spec.ko} 묘목에 물을 줬습니다`); after()
  })
  body.querySelectorAll('[data-nsell]').forEach(b=>b.onclick=()=>{
    const n=choiceSlot(b.dataset.nsell)
    if (!n || n.growth<2) return
    const p=sellSeedling(n); toast(`${n.spec.ko} 묘목 판매 +${won(p)}`); after()
  })
  body.querySelectorAll('[data-transplant]').forEach(b=>b.onclick=()=>{
    if (ctx.actions.plantFromNursery(choiceSlot(b.dataset.transplant))) closeSheet()
  })
}
export function rerenderNursery() { if (openKind==='plant') renderPlant($('sheet-body')); else if(openKind==='park') renderPark($('sheet-body')) }

// ---------- facility placement mode ----------
let placeTarget = null
const PLACE_LABEL = { shop: '매점을 놓을 자리를 누르세요 (산책로 근처, 6,000원)', cafe: '카페를 놓을 자리를 누르세요 (산책로 근처, 15,000원)' }
export function setPlaceMode(kind) {
  placeTarget = kind
  const b = $('plant-banner')
  if (kind) { ctx.actions.stopFollow(); ctx.actions.clearSitePreview(); $('plant-label').textContent = PLACE_LABEL[kind]; b.classList.add('on') }
  else b.classList.remove('on')
}
export function getPlaceTarget() { return placeTarget }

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
      <p>${state.wildlife.some(x => x.id === BUTTERFLY) ? '다음 서식지 힌트: 조용한 구역에 서로 다른 성목 두 종, 또는 성목과 보존한 고목이 있으면 맑은 날 까마귀가 찾아옵니다.' : `${zone(PILOT_ZONE).ko}에 어린나무 이상 벚나무가 있으면 맑은 봄날 나비가 찾아옵니다.`}</p></div>`
  body.innerHTML = `${wildlife}<div class="mrow"><h3>수집 보상</h3>${rewardRows}</div><div class="comp-grid">` + SPECIES.map((s) => {
    const found = state.discovered.includes(s.id)
    const count = ctx.grove.trees.filter((t) => t.spec.id === s.id && !t.dead).length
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
    const stock = orderStock(o), have = stock.length
    return `<div class="mrow"><h3>주문: ${s.ko} ${GRADES[o.grade]} × ${o.qty} <span class="val">${have >= o.qty ? '총 ' + won(orderPayout(o,stock)) : '보너스 ' + won(o.reward)}</span></h3>
      <p>남은 기한 ${Math.ceil(o.daysLeft)}일 · 완성 ${have}/${o.qty}</p>
      <button class="btn" data-order="${i}" ${have >= o.qty ? '' : 'disabled'}>납품</button></div>`
  }).join('')
  const sellRows = state.nursery.length
    ? state.nursery.map((n, i) => {
        const price = seedlingPrice(n)
        return `<div class="mrow"><div class="rowline"><h3>${n.spec.ko} · ${GRADES[n.grade]}</h3>
          <span><button class="btn ghost" data-water="${i}" ${n.moist > 0.95 ? 'disabled' : ''}>물 주기</button>
          <button class="btn ghost" data-sell="${i}" ${n.growth < 2 ? 'disabled' : ''}>${n.growth < 2 ? '완성 후 판매' : won(price)+'에 판매'}</button></span></div>
          <p>수분 ${Math.round(n.moist * 100)}% · 성장 ${Math.round(n.growth / 2 * 100)}%</p>
          ${(() => { const issue=nurseryIssue(n,seasonOf(state.day),weatherAt(state.day).kind==='rain'); return issue ? `<p class="stress-note">${stressNames[issue]} · ${issue==='drought'?'물을 주세요.':'다른 수종을 섞어 심으면 회복합니다.'}</p>` : '' })()}</div>`
      }).join('')
    : '<p style="font:400 12px \'Noto Sans KR\';color:var(--ink-soft);padding:8px 2px">묘목장이 비어 있습니다.</p>'
  body.innerHTML = `
    <div class="mrow"><div class="rowline"><h3>자동 위임</h3><button class="tgl ${state.auto.on ? 'on' : ''}" id="m-auto"><i></i></button></div>
      <p>선택한 일만 맡깁니다.</p>
      <div class="rowline" style="margin-top:6px"><span style="font:500 12.5px 'Noto Sans KR'">물 주기</span><button class="tgl ${state.auto.water ? 'on' : ''}" id="m-auto-water"><i></i></button></div>
      <div class="rowline" style="margin-top:6px"><span style="font:500 12.5px 'Noto Sans KR'">주문·수목원에 필요한 씨앗 심기</span><button class="tgl ${state.auto.plant ? 'on' : ''}" id="m-auto-plant"><i></i></button></div>
      <div class="rowline" style="margin-top:6px"><span style="font:500 12.5px 'Noto Sans KR'">꽉 차면 여유 최고급 묘목 판매</span><button class="tgl ${state.auto.sell ? 'on' : ''}" id="m-auto-sell"><i></i></button></div></div>

    <div class="mrow" id="habitat-summary"><h3>서식지 관리</h3>
      <p>다람쥐는 여름과 가을의 조용한 참나무·소나무 숲에서 찾아보세요.</p>
      <p>계절 관찰: 맑은 가을 4~9일에는 하늘을, 겨울에 눈이 쌓이면 산책로 주변 발자국을 살펴보세요.</p>
      <p>조용한 구역에는 손님이 새로 들르지 않고 산책로만 지나갑니다. 수목이 모이면 새가 찾아옵니다.</p>
      ${ZONES.filter(z => state.unlockedZones.includes(z.id)).map(z => {
        const h = habitatStatus(ctx.grove.trees, z.id, state.quietZones[z.id], recentRain(state.day)), health=getHealth(state,z.id)
        return `<div class="habitat-zone"><div class="rowline"><strong>${z.ko}</strong><button class="btn ghost" data-quiet="${z.id}" aria-pressed="${h.quiet}">${h.quiet ? '조용한 구역 해제' : '조용한 구역 지정'}</button></div><p>성목 ${h.mature.length}그루${h.snags.length ? ` · 보존 고목 ${h.snags.length}그루` : ''} · ${h.diversity}종 · 습도 ${h.moisture}% · 숲 건강 ${health.score}%</p>
          ${health.issue ? `<p class="stress-note">${stressNames[health.issue]} · ${stressHints[health.issue]}</p><button class="btn ghost" data-restore-forest="${z.id}" ${health.careDay===Math.floor(state.day)?'disabled':''}>${{drought:'물 주기',insects:'피해 관리',storm:'산책로 정리',fire:'복원 작업'}[health.issue]}</button>` : ''}</div>`
      }).join('')}
    </div>
    <div class="mrow"><h3>입장료 <span class="val">${won(state.admission)}</span></h3>
      <input type="range" id="m-adm" min="0" max="5000" step="250" value="${state.admission}">
      <p>동시 입장 한도 ${cap}명 · 입장할 때 요금을 받습니다. 관람 구역에 다양한 수종을 심으면 더 자주 찾아옵니다. 비·눈이나 높은 입장료에는 손님이 줄어듭니다.</p>
      <p>최근 방문객 만족도 ${state.satAvg == null ? '–' : Math.round(state.satAvg) + '%'} — 만족한 손님이 평판을 올리고 더 많이 씁니다.</p></div>

    <div class="mrow"><h3>하늘 정원(C) 프리미엄 티켓 <span class="val">${won(state.premiumTicket)}</span></h3>
      <input type="range" id="m-prem" min="0" max="8000" step="500" value="${state.premiumTicket}" ${state.unlockedZones.includes('C') ? '' : 'disabled'}>
      <p>${state.unlockedZones.includes('C') ? (premiumReady(ctx.grove.trees) ? '정원을 찾는 손님만 추가 요금을 냅니다. 티켓이 비쌀수록 들르는 손님이 줄어요.' : '건강한 나무를 2그루 이상 심으면 하늘 정원에 손님이 찾아옵니다.') : 'C 구역 개방 후 설정할 수 있습니다.'}</p></div>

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
    if (!restoreForest(btn.dataset.restoreForest, ctx.grove.trees)) return
    ctx.actions.save(); toast('숲이 회복되고 있습니다'); rerenderIfOpen()
  })
  body.querySelectorAll('[data-quiet]').forEach(btn => btn.onclick = () => {
    const id = btn.dataset.quiet
    state.quietZones[id] = !state.quietZones[id]
    ctx.actions.save()
    rerenderIfOpen()
  })
  $('m-auto').onclick = () => { state.auto.on = !state.auto.on; ctx.actions.save(); toast(state.auto.on ? '자동 위임을 켰습니다' : '자동 위임을 껐습니다'); rerenderIfOpen() }
  for (const [id, key] of [['m-auto-water', 'water'], ['m-auto-plant', 'plant'], ['m-auto-sell', 'sell']])
    $(id).onclick = () => { state.auto[key] = !state.auto[key]; ctx.actions.save(); rerenderIfOpen() }
  $('m-water-all').onclick = () => {
    const c = waterAll()
    if (c) ctx.actions.save()
    toast(c ? `묘목 ${c}개에 물을 줬습니다` : '모든 묘목의 수분이 충분합니다')
    rerenderIfOpen()
  }
  $('m-sell-ready').onclick = () => {
    const { count, total } = sellReady()
    if (count) {
      toast(`완성 묘목 ${count}개 판매 +${won(total)}`)
      ctx.actions.refreshNursery(); ctx.actions.save(); rerenderIfOpen()
    } else toast('주문에 필요 없는 완성 묘목이 없습니다')
  }
  $('m-adm').oninput = (e) => { state.admission = Number(e.target.value); ctx.actions.save(); rerenderIfOpen() }
  const prem = $('m-prem')
  if (prem) prem.oninput = (e) => { state.premiumTicket = Number(e.target.value); ctx.actions.save(); rerenderIfOpen() }
  $('m-shop').onclick = () => { closeSheet(); setPlaceMode('shop') }
  $('m-cafe').onclick = () => { closeSheet(); setPlaceMode('cafe') }
  body.querySelectorAll('[data-box]').forEach((b) => b.onclick = () => {
    state.money -= 2000; state.donationBoxes[b.dataset.box] = true
    ctx.actions.addDonationBox(b.dataset.box); ctx.actions.save(); toast('기부함을 놓았습니다'); rerenderIfOpen()
  })
  body.querySelectorAll('[data-zone]').forEach((b) => b.onclick = () => {
    const z = zone(b.dataset.zone)
    state.money -= z.cost; state.unlockedZones.push(z.id)
    ctx.actions.unlockZone(z.id); ctx.actions.save(); toast(`${z.ko}을(를) 개방했습니다`); rerenderIfOpen()
  })
  body.querySelectorAll('[data-unlock]').forEach((b) => b.onclick = () => {
    const s = spec(b.dataset.unlock)
    state.money -= s.cost; state.unlockedSpecies.push(s.id)
    ctx.actions.save()
    toast(`${s.ko} 씨앗을 개방했습니다`); rerenderIfOpen()
  })
  body.querySelectorAll('[data-water]').forEach((b) => b.onclick = () => {
    const n = state.nursery[Number(b.dataset.water)]
    if (!n) return
    waterSeedling(n)
    ctx.actions.save()
    toast(`${n.spec.ko} 묘목에 물을 줬습니다`)
    rerenderIfOpen()
  })
  body.querySelectorAll('[data-sell]').forEach((b) => b.onclick = () => {
    const n = state.nursery[Number(b.dataset.sell)]
    if (!n) return
    const p = sellSeedling(n)
    if (!p) return
    toast(`${n.spec.ko} 묘목 판매 +${won(p)}`)
    ctx.actions.refreshNursery(); ctx.actions.save(); rerenderIfOpen()
  })
  body.querySelectorAll('[data-order]').forEach((b) => b.onclick = () => {
    const o = state.orders[Number(b.dataset.order)]
    if (!o) return
    const r = fulfillOrder(o)
    if (r) { toast(`주문 납품 완료 +${won(r)}`); ctx.actions.refreshNursery(); ctx.actions.save(); rerenderIfOpen() }
  })
}
