import './styles.css';
import {createCityScene, type CityMode, type CityView} from './city/scene';
import type {CityData, Point2} from './city/types';
import {planBundExploration,freshExploration,readExploration,startExploration,currentStop,advanceExploration,type ExplorationPlan,type ExplorationProgress} from './city/exploration.ts';
import {nextLightingMode,lightingLabel} from './city/lighting-mode.ts';
import type {LightingMode} from './city/look.ts';
import type{ParkData}from'./city/park-types.ts';

const app = document.querySelector<HTMLDivElement>('#app');
if (!app) throw new Error('页面缺少应用容器');
app.innerHTML = `
  <aside class="sidebar">
    <a class="brand" href="#" aria-label="上海 GTA 首页"><span class="brand-symbol">沪</span><span>SHANGHAI<span class="brand-sub">OPEN CITY / GTA SH</span></span></a>
    <div class="edition"><span class="signal-dot"></span>街区与江岸 · v0.10</div>
    <h1>沿江而行<span>黄浦江两岸</span></h1>
    <p class="intro">从外滩到陆家嘴，沿江看见上海。</p>
    <div class="mode-switch" aria-label="控制模式">
      <button id="observe-mode" type="button" aria-pressed="true" disabled>城市浏览</button>
      <button id="drive-mode" type="button" aria-pressed="false" disabled>开始驾驶</button>
      <button id="walk-mode" type="button" aria-pressed="false" disabled>下车步行</button>
    </div>
    <section class="lighting-panel" aria-label="城市光影"><div class="lighting-presets"><button id="light-day" type="button" aria-pressed="true" disabled>白天</button><button id="light-dusk" type="button" aria-pressed="false" disabled>黄昏</button><button id="light-night" type="button" aria-pressed="false" disabled>夜景</button></div><button id="night-focus" type="button" disabled>沿街建筑 <span>↗</span></button><small id="architecture-count">正在展开城市建筑…</small></section>
    <div class="sidebar-content"><section class="search-section" aria-labelledby="search-label">
      <label id="search-label" for="place-search">寻找街道与地标</label>
      <div class="search-box"><span aria-hidden="true">⌕</span><input id="place-search" type="search" placeholder="例如：外滩、中山东一路" autocomplete="off" disabled></div>
      <div id="search-results" class="search-results" hidden></div>
    </section>
    <section class="mission-card" aria-labelledby="mission-title"><div class="mission-heading"><h2 id="mission-title">沿江初行</h2><span id="mission-progress">0 / 3</span></div><p id="mission-description">步行记录三个沿江视点，给这座城市留一段自己的脚印。</p><p id="mission-distance">正在寻找安全的沿江点位…</p><div class="mission-actions"><button id="mission-start" type="button" disabled>开始探索</button><button id="mission-focus" type="button" disabled>查看视点</button><button id="mission-interact" type="button" hidden disabled>记录视点 <kbd>E</kbd></button></div><button id="mission-restart" class="mission-restart" type="button" hidden>重新探索</button><small id="mission-save">进度保存在当前浏览器</small></section>
    <section class="life-card" aria-labelledby="life-title"><h2 id="life-title">走近江畔</h2><p id="life-status">正在展开滨江步道…</p><div class="life-actions"><button id="promenade-focus" type="button" disabled>浏览步道 ↗</button><button id="city-life" type="button" aria-pressed="true" disabled>行人开启</button></div></section>
    <section class="life-card" aria-labelledby="district-title"><h2 id="district-title">街区与江岸</h2><p id="district-status">正在展开街区细节…</p><div class="life-actions"><button id="waterfront-focus" type="button" disabled>看江面倒影 ↗</button><button id="terrain-focus" type="button" disabled>浏览绿地 ↗</button></div><div class="life-actions"><button id="district-details" type="button" aria-pressed="true" disabled>精细街景开启</button><button id="district-retry" type="button" hidden>重试细节</button></div><small id="environment-status"></small></section>
    <section id="elevation-card" class="life-card" aria-labelledby="elevation-title" hidden><h2 id="elevation-title">驶上南北高架</h2><p>从重庆南路驶入，经过复兴公园东侧，再沿南侧匝道回到地面。</p><div class="life-actions"><button id="elevation-focus" type="button" disabled>浏览高架 ↗</button><button id="ramp-arrive" type="button" disabled>到匝道起点</button></div><p id="elevation-status">桥面标高为估算 · 停车后可快速到达</p></section>
    <section id="park-card" class="life-card" aria-labelledby="park-title" hidden><h2 id="park-title">复兴公园</h2><p>从黄浦江畔，走进城市里的法式园林。</p><div class="life-actions"><button id="park-focus" type="button" disabled>浏览公园 ↗</button><button id="park-arrive" type="button" disabled>到公园入口</button></div><p id="park-features"></p><div id="park-points" class="places"></div></section>
    <section class="places-section" aria-labelledby="places-title"><div class="section-heading"><h2 id="places-title">城市坐标</h2><span>OSM</span></div><div id="places" class="places"><p class="muted">正在读取地图中的真实名称…</p></div></section>
    <section class="map-section" aria-labelledby="map-title"><div class="section-heading"><h2 id="map-title">城区概览</h2><span>N ↑</span></div><canvas id="mini-map" aria-label="上海核心区域地图，点击定位浏览视角" width="520" height="360"></canvas><p class="map-note">橙点：当前角色 · 白点：停车位置 · 金圈：视点</p></section>
    </div><div class="data-summary"><div><strong id="building-count">—</strong><span>建筑对象</span></div><div><strong id="road-count">—</strong><span>道路片段</span></div><div><strong id="water-count">—</strong><span>水域</span></div></div>
    <footer class="sidebar-footer"><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap contributors · ODbL</a><button id="details-button" type="button">数据与版本说明 ↗</button></footer>
  </aside>
  <main class="world-panel">
    <canvas id="render-canvas" tabindex="0" aria-label="可浏览、驾驶和步行探索的上海城市"></canvas>
    <div class="world-header"><div class="world-tag"><span class="signal-dot"></span><span id="world-status">正在展开上海地图</span></div><div class="header-actions"><button id="vehicle-action" type="button" disabled><span id="vehicle-action-label">下车步行</span> <kbd>F</kbd></button><button id="lighting-button" type="button" disabled><span id="lighting-label">切换黄昏</span> <kbd>L</kbd></button><button id="overview-button" type="button" disabled>两岸全景</button><button id="reset-button" type="button" disabled>回到起点 <kbd>R</kbd></button><button id="repair-view" type="button">恢复画面</button></div></div>
    <div class="location-card"><span id="view-label">城市浏览</span><strong id="road-name">黄浦江核心两岸</strong><span id="position-label">WGS84 → UTM 51N · 实际米制坐标</span></div>
    <div class="speed-card" hidden><strong id="speed-value">0</strong><span>KM/H</span></div>
    <div class="walking-card" hidden><strong id="walking-status">步行探索</strong><span id="vehicle-distance"></span></div>
    <div id="mission-prompt" class="mission-prompt" hidden>按 E 记录沿江视点</div>
    <div class="world-bottom"><p id="control-help">拖拽旋转 · 滚轮缩放 · 点击地图定位</p><span>SHANGHAI / 城市漫游</span></div>
    <div id="loading-cover" class="loading-cover"><div class="loading-card"><span class="loading-mark">SH / 10</span><h2 id="loading-title">正在展开黄浦江两岸</h2><p id="loading-message">载入道路、建筑轮廓与真实水域…</p><div class="loading-line"></div><button id="retry-button" type="button" hidden>重新载入</button></div></div>
    <div id="toast" class="toast" role="status" hidden></div>
  </main>
  <dialog id="data-dialog"><button id="close-dialog" class="dialog-close" type="button" aria-label="关闭数据说明">×</button><p class="edition">DATA / PROVENANCE</p><h2>真实数据，明确边界。</h2><p>城市主体来自 OSM 轮廓，四座地标采用有来源的参考重建；立面、车辆和街景是程序化美术，建筑立面与环境光照采用参考风格的独立实现，完整高还原与交通模拟仍在推进。</p><dl id="source-details"></dl><ul id="limitations"></ul><p class="dialog-footnote">楼高标记区分 OSM 高度、楼层推算和类型估算。数据快照时间不等于每个建筑的测绘日期。</p></dialog>
`;

const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const canvas = $<HTMLCanvasElement>('#render-canvas');
const miniMap = $<HTMLCanvasElement>('#mini-map');
const search = $<HTMLInputElement>('#place-search');
const dialog = $<HTMLDialogElement>('#data-dialog');
const results = $('#search-results');
const loading = $('#loading-cover');
const retry = $<HTMLButtonElement>('#retry-button');
let city: CityData | null = null;
let park:ParkData|null=null;
let view: CityView | null = null;
let abort: AbortController | null = null;
let generation = 0;
let graphicsLost=false;
let restoreTimer:ReturnType<typeof setTimeout>|undefined;
let toastTimer: ReturnType<typeof setTimeout> | undefined;
const mapBase = document.createElement('canvas');
mapBase.width = miniMap.width; mapBase.height = miniMap.height;
let searchItems: Array<{name: string; x: number; z: number; kind: string}> = [];
const SAVE_KEY='gta-shanghai-exploration-v1';
let explorationPlan:ExplorationPlan|null=null,explorationProgress:ExplorationProgress|null=null;
let retainedProgress:ExplorationProgress|null=null;
let storageAvailable=true;

function saveExploration(){
  if(!explorationProgress)return;
  try{localStorage.setItem(SAVE_KEY,JSON.stringify(explorationProgress));storageAvailable=true;}
  catch{if(storageAvailable)notify('当前浏览器暂时无法保存，仍可在本页继续探索。');storageAvailable=false;}
}
function initialiseExploration(){
  if(!city||!view)return;
  const currentView=view;explorationPlan=planBundExploration(city,(x,z)=>!currentView.canStand(x,z));
  if(!explorationPlan){explorationProgress=null;$('#mission-description').textContent='当前数据没有足够连续的安全视点，仍可自由浏览与步行。';return;}
  let saved:string|null=null;let parsed:unknown=null;
  try{saved=localStorage.getItem(SAVE_KEY);}catch{storageAvailable=false;}
  try{parsed=JSON.parse(saved??'null');}catch{parsed=null;}
  explorationProgress=readExploration(retainedProgress?.planId===explorationPlan.id?retainedProgress:parsed,explorationPlan);$('#mission-title').textContent=explorationPlan.title;
  refreshDestination();updateExploration();
}
function refreshDestination(){const stop=explorationPlan&&explorationProgress?.started?currentStop(explorationPlan,explorationProgress):null;view?.setDestination(stop);}
function beginExploration(){
  if(!explorationPlan||!explorationProgress)return;
  explorationProgress=startExploration(explorationProgress);saveExploration();refreshDestination();updateExploration();canvas.focus();notify('停车按 F 下车，步行到金色视点后按 E 记录。');
}
function recordExploration(){
  if(graphicsLost||!view||!view.getState().ready||!explorationPlan||!explorationProgress)return;
  const state=view.getState();const result=advanceExploration(explorationPlan,explorationProgress,{...state,y:state.walker.y});
  if(result.advanced){explorationProgress=result.progress;saveExploration();refreshDestination();}
  notify(result.message);updateExploration();
}
function updateExploration(){
  const enabled=!!(view&&explorationPlan&&explorationProgress);$<HTMLButtonElement>('#mission-start').disabled=!enabled;$<HTMLButtonElement>('#mission-focus').disabled=!enabled;
  if(!enabled)return;
  const plan=explorationPlan!,progress=explorationProgress!,state=view!.getState(),stop=currentStop(plan,progress);
  const distance=stop?Math.hypot(stop.x-state.x,stop.z-state.z):0;const canRecord=!!stop&&progress.started&&state.mode==='walk'&&Math.abs(state.walker.y-.075)<=.4&&distance<=stop.radius;
  $('#mission-progress').textContent=`${progress.completed.length} / ${plan.stops.length}`;
  $('#mission-description').textContent=stop?(progress.started?`${stop.title} · ${stop.description}`:plan.description):'三个视点都已记录，继续自由探索这座城市。';
  $('#mission-distance').textContent=stop?`下一视点 ${Math.round(distance)} 米${state.mode==='walk'?'':' · 下车步行后记录'}`:'沿江初行已完成';
  $('#mission-start').hidden=progress.started;$('#mission-interact').hidden=!progress.started||!stop;$<HTMLButtonElement>('#mission-interact').disabled=!canRecord;
  $<HTMLButtonElement>('#mission-focus').disabled=!stop;$('#mission-restart').hidden=!!stop;
  $('#mission-save').textContent=storageAvailable?'进度保存在当前浏览器':'进度暂存于本次页面';
  $('#mission-prompt').hidden=!canRecord||dialog.open;$('#mission-prompt').textContent=stop?`按 E · 记录${stop.title}`:'';
}

function notify(message: string) {
  const element = $('#toast'); element.textContent = message; element.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { element.hidden = true; }, 3500);
}
function setMode(mode: CityMode) { view?.setMode(mode); canvas.focus(); updateHud(); }
function selectLighting(mode:LightingMode){if(!view)return;view.setLighting(mode);canvas.focus({preventScroll:true});updateHud();}
function toggleLighting(){if(view)selectLighting(nextLightingMode(view.getState().lighting));}
function focus(x: number, z: number, radius = 1050) { if(graphicsLost||!view?.getState().ready)return;view.focus(x, z, radius); search.value = ''; results.hidden = true; updateHud(); }
function validateData(value: unknown): asserts value is CityData {
  const data = value as CityData;
  if (!data || data.schemaVersion !== 1 || !data.meta?.source || !data.spawn || !Array.isArray(data.roads) || !Array.isArray(data.buildings) || !Array.isArray(data.water) || !Array.isArray(data.green) || !Array.isArray(data.landmarks)) throw new Error('城市数据格式不正确，请重新运行地图处理脚本。');
  if (!data.roads.length || !data.buildings.length || !data.water.length) throw new Error('城市数据缺少道路、建筑或水域，未通过基础完整性检查。');
  if (!data.meta.heightSources || typeof data.meta.heightSources !== 'object') throw new Error('城市数据缺少高度来源统计。');
  if (!Array.isArray(data.meta.limitations) || !Array.isArray(data.meta.originWgs84)) throw new Error('城市数据缺少坐标和处理说明。');
  const b = data.meta.bounds;
  if (!b || ![b.minX,b.maxX,b.minZ,b.maxZ,data.spawn.x,data.spawn.z,data.spawn.yaw].every(Number.isFinite) || b.minX >= b.maxX || b.minZ >= b.maxZ) throw new Error('城市坐标范围无效。');
}
function mapTransform() {
  if (!city) throw new Error('地图尚未载入');
  const bounds = city.meta.bounds, pad = 14;
  const scale = Math.min((miniMap.width-pad*2)/(bounds.maxX-bounds.minX), (miniMap.height-pad*2)/(bounds.maxZ-bounds.minZ));
  const offsetX = (miniMap.width-(bounds.maxX-bounds.minX)*scale)/2;
  const offsetY = (miniMap.height-(bounds.maxZ-bounds.minZ)*scale)/2;
  return {scale,offsetX,offsetY,bounds,point: ([x,z]: Point2): Point2 => [offsetX+(x-bounds.minX)*scale,offsetY+(bounds.maxZ-z)*scale]};
}
function makeMap() {
  if (!city) return;
  const context = mapBase.getContext('2d')!; const transform = mapTransform();
  context.fillStyle = '#14242c'; context.fillRect(0,0,mapBase.width,mapBase.height);
  const polygon = (rings: Point2[][], color: string) => {
    context.beginPath(); for (const ring of rings) { ring.forEach((p,i) => { const [x,y]=transform.point(p); if(i===0)context.moveTo(x,y);else context.lineTo(x,y); }); context.closePath(); }
    context.fillStyle=color; context.fill('evenodd');
  };
  city.green.forEach(area => polygon(area.rings,'#304039'));
  city.water.forEach(area => polygon(area.rings,'#276b78'));
  context.strokeStyle='#789092';context.lineWidth=.7;
  for (const road of city.roads) { if(road.tunnel)continue;context.beginPath();road.points.forEach((p,i)=>{const[x,y]=transform.point(p);if(i===0)context.moveTo(x,y);else context.lineTo(x,y);});context.stroke(); }
  if(park){polygon(park.boundary.rings,'#3b7964');context.strokeStyle='#badad1';context.lineWidth=.8;for(const path of park.walkways.paths){context.beginPath();path.points.forEach((p,i)=>{const[x,y]=transform.point(p);if(i===0)context.moveTo(x,y);else context.lineTo(x,y);});context.stroke();}const[x,y]=transform.point([park.focus.x,park.focus.z]);context.fillStyle='#e5eee5';context.font='14px sans-serif';context.fillText('复兴公园',x+5,y-8);}
}
function drawMap() {
  if (!city || !view) return;
  const context=miniMap.getContext('2d')!; context.drawImage(mapBase,0,0);
  const state=view.getState();const[x,y]=mapTransform().point([state.x,state.z]);
  if(state.controlMode==='walk'){const[cx,cy]=mapTransform().point([state.vehiclePosition.x,state.vehiclePosition.z]);context.fillStyle='#e5ece5';context.fillRect(cx-2,cy-2,4,4);}
  const stop=explorationPlan&&explorationProgress?.started?currentStop(explorationPlan,explorationProgress):null;
  if(stop){const[tx,ty]=mapTransform().point([stop.x,stop.z]);context.strokeStyle='#f0ca79';context.lineWidth=2;context.beginPath();context.arc(tx,ty,6,0,Math.PI*2);context.stroke();}
  context.save();context.translate(x,y);context.rotate(state.yaw);context.fillStyle='#f3aa76';context.beginPath();context.moveTo(0,-6);context.lineTo(4,4);context.lineTo(0,2);context.lineTo(-4,4);context.closePath();context.fill();context.restore();
}
function fillDetails() {
  if (!city) return;
  const details = $('#source-details'); details.replaceChildren();
  for (const [label,value] of [ ['数据源',city.meta.source.attribution],['快照',city.meta.source.snapshot],['建筑高度来源',Object.entries(city.meta.heightSources).map(([key,n])=>`${({osm_height:'OSM 高度',levels_estimate:'楼层推算',type_estimate:'类型估算'} as Record<string,string>)[key]??key} ${n.toLocaleString('zh-CN')}`).join(' / ')],['坐标','EPSG:32651 · 原点 '+city.meta.originWgs84.join(', ')],['SHA256',city.meta.source.sha256] ]) { const row=document.createElement('div');const dt=document.createElement('dt');dt.textContent=label;const dd=document.createElement('dd');dd.textContent=value;row.append(dt,dd);details.append(row); }
  const limitations=$('#limitations');limitations.replaceChildren();
  const notes=['建筑细节按街区加载，远处仍保留基础建筑；站牌和候车设施沿OSM来源位置作安全适配。上海绿地起伏来自30米DSM的保守处理，道路和已有地标保持基准，不是街道测绘。黄浦江波纹及路边湿斑为游戏美术。','复兴公园边界、步道、水景和园内地标位置来自同一 OSM 数据；树椅和花卉为注明来源的程序补充。到公园入口是显式快速到达操作，浏览地图不移动角色。','建筑轮廓来自 OSM；有明确标签的高度直接采用，其余按楼层或建筑类型估算。OSM 标签本身也未经本项目测绘核验。','四座地标的总高采用公开来源；横向尺寸、细部比例、幕墙和材质为参考重建估计，尚非完整实景复刻。新增立面材质、阳台、雨篷与屋顶设备为游戏美术，不代表逐栋实测细节。','道路标线、灯位和通用窗格属于程序化美术补充，不是逐项测绘结果。新增步道中心线来自同一 OSM 快照，缺少宽度标签时采用估计。树椅包含 OSM 点位及程序布置，外滩近景设施为程序美术。','高架与匝道沿 OSM 道路连接生成连续高度；每层约6米为美术估计，坡度上限8%，均非实测标高。车辆和人物随桥面高度运动；隧道与地下驾驶尚未实现。','人物为原创轻量模型，步道上有少量环境行人，采用简化往返和避让；沿江视点属于游戏任务。目前尚无车流。','地图范围是本阶段选定的研究矩形，不代表行政区边界。'];
  for(const text of notes){const li=document.createElement('li');li.textContent=text;limitations.append(li);}
}
function makePlaceButton(item: {name:string;x:number;z:number;kind?:string}) {
  const button=document.createElement('button');button.type='button';button.className='place-button';
  const name=document.createElement('span');name.textContent=item.name;const hint=document.createElement('span');hint.className='place-hint';hint.textContent=item.kind??'浏览 ↗';button.append(name,hint);button.addEventListener('click',()=>focus(item.x,item.z));return button;
}
function populatePlaces() {
  if(!city)return;
  const roadNames=new Set<string>();searchItems=city.landmarks.map(p=>({...p,kind:'地标'}));
  for(const road of city.roads){if(!road.name||roadNames.has(road.name)||!road.points.length)continue;roadNames.add(road.name);const[x,z]=road.points[Math.floor(road.points.length/2)];searchItems.push({name:road.name,x,z,kind:'道路'});}
  const list=$('#places');list.replaceChildren();
  const preferred=[...city.landmarks].sort((a,b)=>Number(/上海中心|东方明珠|金茂|环球金融|外滩|豫园|人民广场/.test(b.name))-Number(/上海中心|东方明珠|金茂|环球金融|外滩|豫园|人民广场/.test(a.name)));
  const chosen=preferred.slice(0,8);for(const place of chosen)list.append(makePlaceButton(place));
  if(!chosen.length){const note=document.createElement('p');note.className='muted';note.textContent='可搜索道路名称，或点击概览地图定位。';list.append(note);}
}
function updateHud() {
  if(!view)return;const state=view.getState();const driving=state.mode==='drive',walking=state.mode==='walk';
  $<HTMLButtonElement>('#park-focus').disabled=!park||!state.ready;$<HTMLButtonElement>('#park-arrive').disabled=!park||!state.ready;
  document.documentElement.dataset.lighting=state.lighting;
  for(const mode of ['day','dusk','night'] as const){$<HTMLButtonElement>(`#light-${mode}`).disabled=false;$(`#light-${mode}`).setAttribute('aria-pressed',String(state.lighting===mode));}
  $<HTMLButtonElement>('#night-focus').disabled=!state.architecture.focus;
  $('#architecture-count').textContent=`${state.architecture.buildings} 栋近景细节 · 8 类立面`;
  const districts=state.streaming.stats;
  $('#district-status').textContent=state.streaming.available?`已展开 ${state.architecture.buildings} 栋近景建筑${districts?.loading?' · 继续载入中':''}${districts?.failed?' · 部分细节可重试':''}`:'基础街区已展开，细节资源暂不可用';
  $<HTMLButtonElement>('#waterfront-focus').disabled=!state.ready;$<HTMLButtonElement>('#terrain-focus').disabled=!state.ready||!state.terrain.available;
  $<HTMLButtonElement>('#district-details').disabled=!state.ready||!state.streaming.available;$('#district-details').setAttribute('aria-pressed',String(state.streaming.enabled));$('#district-details').textContent=state.streaming.enabled?'精细街景开启':'精细街景关闭';$('#district-retry').hidden=!districts?.failed;
  $('#environment-status').textContent=`${state.terrain.available?'绿地地势已展开 · ':''}江面实时倒影${state.streetLife.stats?` · 附近 ${state.streetLife.stats.visibleSites} 处街景设施`:''}`;
  $<HTMLButtonElement>('#promenade-focus').disabled=!state.walkways.focus;
  $<HTMLButtonElement>('#city-life').disabled=!state.pedestrians.total;
  $('#city-life').setAttribute('aria-pressed',String(state.pedestrians.enabled));$('#city-life').textContent=state.pedestrians.enabled?'行人开启':'行人暂停';
  $('#life-status').textContent=state.walkways.available?'沿着石板步道，看看江畔日常。':'步道补充内容暂不可用，仍可自由游览城市。';
  $('#observe-mode').setAttribute('aria-pressed',String(state.mode==='observe'));$('#drive-mode').setAttribute('aria-pressed',String(driving));$('#walk-mode').setAttribute('aria-pressed',String(walking));
  $('.speed-card').hidden=!driving;$('.walking-card').hidden=!walking;$('#speed-value').textContent=Math.round(Math.abs(state.speed)*3.6).toString();$('#view-label').textContent=driving?'驾驶模式':walking?'步行探索':'城市浏览';
  $('#vehicle-action-label').textContent=state.controlMode==='drive'?'下车步行':'上车驾驶';$('#walking-status').textContent=state.speed>3?'沿江奔跑':state.speed>.1?'步行探索':'驻足片刻';$('#vehicle-distance').textContent=state.interaction.canEnter?'按 F 上车':`车辆 ${Math.round(state.interaction.vehicleDistance)} 米`;
  $('#road-name').textContent=(state.mode!=='observe'?state.roadName:state.viewName)||'黄浦江核心两岸';$('#control-help').textContent=driving?'WASD 驾驶 · 空格刹车 · F 下车 · R 归位 · L 光照':walking?'WASD 步行 · Shift 跑步 · 拖拽视角 · F 上车 · E 记录':'拖拽旋转 · 滚轮缩放 · 点击地图定位 · L 光照 · C 返回操控';
  $('#lighting-label').textContent=`切换${lightingLabel(nextLightingMode(state.lighting))}`;$('#lighting-button').dataset.mode=state.lighting;
  if(graphicsLost)return;
  if(state.ready){loading.hidden=true;$('#world-status').textContent=`上海 · 地标 ${state.landmarks.loaded}/4 · ${lightingLabel(state.lighting)}`;}
  else {loading.hidden=false;$('#loading-message').textContent=state.graphics.message;const failed=state.graphics.status==='failed';loading.classList.toggle('failed',failed);retry.hidden=!failed;$('#loading-title').textContent=failed?'城市画面尚未正常显示':'正在准备城市画面';}
  $<HTMLButtonElement>('#elevation-focus').disabled=!state.ready;$<HTMLButtonElement>('#ramp-arrive').disabled=!state.ready;
  $('#elevation-status').textContent=state.mode==='drive'?`路面高度 ${(state.vehiclePosition.y-.075).toFixed(1)} 米 · 坡度 ${(Math.tan(state.vehiclePosition.pitch)*100).toFixed(1)}% · 标高估算`:'桥面标高为估算 · 停车后可快速到达';
  drawMap();updateExploration();
}
async function boot() {
  if(explorationProgress)retainedProgress={...explorationProgress,completed:[...explorationProgress.completed]};
  clearTimeout(restoreTimer);graphicsLost=false;
  const current=++generation;abort?.abort();abort=new AbortController();view?.dispose();view=null;city=null;park=null;$('#park-card').hidden=true;$('#elevation-card').hidden=true;loading.hidden=false;retry.hidden=true;
  $('#loading-title').textContent='正在展开黄浦江两岸';$('#loading-message').textContent='载入道路、建筑轮廓与真实水域…';loading.classList.remove('failed');canvas.dataset.engineReady='false';
  try {
    const response=await fetch('/city/shanghai.json',{signal:abort.signal,cache:'no-cache'});if(!response.ok)throw new Error('地图文件尚未生成。请先运行 prepare-city.cmd。');
    const data:unknown=await response.json();validateData(data);if(current!==generation)return;city=data;
    $('#building-count').textContent=city.buildings.length.toLocaleString('zh-CN');$('#road-count').textContent=city.roads.length.toLocaleString('zh-CN');$('#water-count').textContent=city.water.length.toLocaleString('zh-CN');
    $('#loading-message').textContent='正在组装城市、人物与沿江探索…';const created=await createCityScene(canvas,data,abort.signal,notify);if(current!==generation){created.dispose();return;}view=created;
    park=view.getPark();if(park){city.landmarks=[...city.landmarks.filter(p=>p.id!==park!.boundary.id),{id:park.boundary.id,name:'复兴公园',x:park.focus.x,z:park.focus.z}];$('#park-card').hidden=false;$('#park-features').textContent=`约 ${(park.meta.areaSquareMetres/10000).toFixed(1)} 公顷 · 荷花池、花坛与林荫步道`;const sites=$('#park-points');sites.replaceChildren();for(const point of park.points.filter(p=>p.kind!=='entrance').sort((a,b)=>Number(/荷花池|沉床花坛|大草坪|玫瑰园/.test(b.name))-Number(/荷花池|沉床花坛|大草坪|玫瑰园/.test(a.name))).slice(0,4))sites.append(makePlaceButton({...point,kind:'园内坐标'}));}
    $('#elevation-card').hidden=!view.getState().elevation.demo;
    initialiseExploration();makeMap();populatePlaces();fillDetails();search.disabled=false;for(const id of ['#observe-mode','#drive-mode','#walk-mode','#overview-button','#reset-button','#lighting-button','#vehicle-action'])$<HTMLButtonElement>(id).disabled=false;
    updateHud();
  }catch(error){if(current!==generation||(error instanceof DOMException&&error.name==='AbortError'))return;view?.dispose();view=null;city=null;explorationPlan=null;explorationProgress=null;search.disabled=true;for(const id of ['#observe-mode','#drive-mode','#walk-mode','#overview-button','#reset-button','#lighting-button','#vehicle-action','#mission-start','#mission-focus','#mission-interact'])$<HTMLButtonElement>(id).disabled=true;loading.hidden=false;loading.classList.add('failed');$('#loading-title').textContent='上海地图暂时未能展开';$('#loading-message').textContent=error instanceof Error?error.message:String(error);retry.hidden=false;console.error(error);}
}
const listeners: Array<()=>void>=[];
function listen<T extends EventTarget>(target:T,type:string,listener:EventListener){target.addEventListener(type,listener);listeners.push(()=>target.removeEventListener(type,listener));}
listen($('#observe-mode'),'click',()=>setMode('observe'));
listen($('#drive-mode'),'click',()=>setMode('drive'));
listen($('#walk-mode'),'click',()=>setMode('walk'));
listen($('#vehicle-action'),'click',()=>{view?.toggleVehicle();canvas.focus();updateHud();});
listen($('#mission-start'),'click',beginExploration);
listen($('#mission-interact'),'click',()=>{recordExploration();canvas.focus();});
listen($('#mission-focus'),'click',()=>{if(explorationPlan&&explorationProgress){const stop=currentStop(explorationPlan,explorationProgress);if(stop)focus(stop.x,stop.z,130);}});
listen($('#mission-restart'),'click',()=>{if(explorationPlan){explorationProgress=freshExploration(explorationPlan);saveExploration();refreshDestination();updateExploration();}});
listen($('#lighting-button'),'click',toggleLighting);
for(const mode of ['day','dusk','night'] as const)listen($(`#light-${mode}`),'click',()=>selectLighting(mode));
listen($('#night-focus'),'click',()=>{view?.focusArchitecture();canvas.focus();updateHud();});
listen($('#repair-view'),'click',()=>void boot());
listen(canvas,'webglcontextlost',event=>{
  event.preventDefault();graphicsLost=true;loading.hidden=false;loading.classList.add('failed');$('#loading-title').textContent='正在恢复城市画面';$('#loading-message').textContent='图形上下文中断，恢复后会重新建立建筑和材质。探索记录保留。';retry.hidden=false;
});
listen(canvas,'webglcontextrestored',()=>{restoreTimer=setTimeout(()=>void boot(),0);});
listen($('#city-life'),'click',()=>{if(view){view.setCityLife(!view.getState().pedestrians.enabled);canvas.focus();updateHud();}});
listen($('#promenade-focus'),'click',()=>{view?.focusWalkways();canvas.focus();updateHud();});
listen($('#waterfront-focus'),'click',()=>{view?.focusWaterfront();canvas.focus();updateHud();});
listen($('#terrain-focus'),'click',()=>{view?.focusTerrain();canvas.focus();updateHud();});
listen($('#district-details'),'click',()=>{if(view)view.setDistrictDetails(!view.getState().streaming.enabled);canvas.focus();updateHud();});
listen($('#district-retry'),'click',()=>{view?.retryDistrictDetails();canvas.focus();updateHud();});
listen($('#elevation-focus'),'click',()=>{view?.focusElevatedRoad();canvas.focus();updateHud();});
listen($('#ramp-arrive'),'click',()=>{if(view?.travelToRamp())notify('已到重庆南路匝道起点。WASD 驶上南北高架，沿路南行可下桥；R 回外滩。');canvas.focus();updateHud();});
listen($('#park-focus'),'click',()=>{if(park)focus(park.focus.x,park.focus.z,park.focus.radius);canvas.focus();});
listen($('#park-arrive'),'click',()=>{if(view?.travelToPark())notify('已到复兴公园入口。WASD 步行，R 返回外滩起点；探索记录保留。');canvas.focus();updateHud();});
listen($('#overview-button'),'click',()=>{if(city){const b=city.meta.bounds;focus((b.minX+b.maxX)/2,(b.minZ+b.maxZ)/2,Math.max(b.maxX-b.minX,b.maxZ-b.minZ)*.85);}});
listen($('#reset-button'),'click',()=>{view?.resetVehicle();notify('已回到起始道路，探索记录保留');canvas.focus();});
listen($('#details-button'),'click',()=>{view?.setMode('observe');updateHud();dialog.showModal();});listen($('#close-dialog'),'click',()=>dialog.close());listen(retry,'click',()=>void boot());
listen(search,'input',()=>{const query=search.value.trim().toLocaleLowerCase();results.replaceChildren();results.hidden=!query;if(!query)return;const matches=searchItems.filter(p=>p.name.toLocaleLowerCase().includes(query)).slice(0,10);for(const item of matches)results.append(makePlaceButton(item));if(!matches.length){const p=document.createElement('p');p.textContent='当前数据中没有这个名称，可尝试道路名称。';results.append(p);}});
listen(miniMap,'click',event=>{if(!city)return;const e=event as MouseEvent;const rect=miniMap.getBoundingClientRect();const px=(e.clientX-rect.left)/rect.width*miniMap.width,py=(e.clientY-rect.top)/rect.height*miniMap.height;const t=mapTransform();focus(t.bounds.minX+(px-t.offsetX)/t.scale,t.bounds.maxZ-(py-t.offsetY)/t.scale,1600);});
listen(window,'keydown',event=>{const e=event as KeyboardEvent;if(graphicsLost||e.repeat||dialog.open||(e.target instanceof HTMLElement&&e.target.closest('input,textarea,select,[contenteditable=true]')))return;if(e.code==='KeyC'){e.preventDefault();const state=view?.getState();if(state)setMode(state.mode==='observe'?state.controlMode:'observe');}if(e.code==='KeyL'){e.preventDefault();toggleLighting();}if(e.code==='KeyE'){e.preventDefault();recordExploration();}});
const timer=setInterval(updateHud,100);
Object.defineProperty(window,'__GTA_SH__',{configurable:true,value:{get ready(){return !graphicsLost&&(view?.getState().ready??false);},get state(){return view?.getState()??null;},get counts(){return city?.meta.counts??null;},get source(){return city?.meta.source??null;},get spawn(){return city?.spawn??null;},get exploration(){return {plan:explorationPlan,progress:explorationProgress,next:explorationPlan&&explorationProgress?currentStop(explorationPlan,explorationProgress):null,storageAvailable,storageKey:SAVE_KEY};},setMode,reset(){view?.resetVehicle();}}});
const cleanup=()=>{generation++;clearTimeout(restoreTimer);abort?.abort();view?.dispose();clearInterval(timer);clearTimeout(toastTimer);listeners.forEach(remove=>remove());delete(window as Window&{__GTA_SH__?:unknown}).__GTA_SH__;};
window.addEventListener('beforeunload',cleanup,{once:true});if(import.meta.hot)import.meta.hot.dispose(()=>{window.removeEventListener('beforeunload',cleanup);cleanup();});
document.documentElement.dataset.lighting='day';void boot();
