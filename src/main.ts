import './styles.css';
import {createCityScene, type CityMode, type CityView} from './city/scene';
import type {CityData, Point2} from './city/types';

const app = document.querySelector<HTMLDivElement>('#app');
if (!app) throw new Error('页面缺少应用容器');
app.innerHTML = `
  <aside class="sidebar">
    <a class="brand" href="#" aria-label="上海 GTA 首页"><span class="brand-symbol">沪</span><span>SHANGHAI<span class="brand-sub">OPEN CITY / GTA SH</span></span></a>
    <div class="edition"><span class="signal-dot"></span>地标与街景 · 第二阶段</div>
    <h1>沿江而行<span>黄浦江两岸</span></h1>
    <p class="intro">从外滩到陆家嘴，沿江看见上海。</p>
    <div class="mode-switch" aria-label="控制模式">
      <button id="observe-mode" type="button" aria-pressed="true" disabled>城市浏览</button>
      <button id="drive-mode" type="button" aria-pressed="false" disabled>开始驾驶</button>
    </div>
    <div class="sidebar-content"><section class="search-section" aria-labelledby="search-label">
      <label id="search-label" for="place-search">寻找街道与地标</label>
      <div class="search-box"><span aria-hidden="true">⌕</span><input id="place-search" type="search" placeholder="例如：外滩、中山东一路" autocomplete="off" disabled></div>
      <div id="search-results" class="search-results" hidden></div>
    </section>
    <section class="places-section" aria-labelledby="places-title"><div class="section-heading"><h2 id="places-title">沿岸坐标</h2><span>OSM</span></div><div id="places" class="places"><p class="muted">正在读取地图中的真实名称…</p></div></section>
    <section class="map-section" aria-labelledby="map-title"><div class="section-heading"><h2 id="map-title">城区概览</h2><span>N ↑</span></div><canvas id="mini-map" aria-label="上海核心区域地图，点击定位浏览视角" width="520" height="360"></canvas><p class="map-note">点击地图定位 · 橙点为车辆</p></section>
    </div><div class="data-summary"><div><strong id="building-count">—</strong><span>建筑对象</span></div><div><strong id="road-count">—</strong><span>道路片段</span></div><div><strong id="water-count">—</strong><span>水域</span></div></div>
    <footer class="sidebar-footer"><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap contributors · ODbL</a><button id="details-button" type="button">数据与版本说明 ↗</button></footer>
  </aside>
  <main class="world-panel">
    <canvas id="render-canvas" tabindex="0" aria-label="可浏览和驾驶的上海城市白模"></canvas>
    <div class="world-header"><div class="world-tag"><span class="signal-dot"></span><span id="world-status">正在展开上海地图</span></div><div class="header-actions"><button id="lighting-button" type="button" disabled><span id="lighting-label">切换黄昏</span> <kbd>L</kbd></button><button id="overview-button" type="button" disabled>两岸全景</button><button id="reset-button" type="button" disabled>车辆归位 <kbd>R</kbd></button></div></div>
    <div class="location-card"><span id="view-label">城市浏览</span><strong id="road-name">黄浦江核心两岸</strong><span id="position-label">WGS84 → UTM 51N · 实际米制坐标</span></div>
    <div class="speed-card" hidden><strong id="speed-value">0</strong><span>KM/H</span></div>
    <div class="world-bottom"><p id="control-help">拖拽旋转 · 滚轮缩放 · 点击地图定位</p><span>参考地标 / 程序街景</span></div>
    <div id="loading-cover" class="loading-cover"><div class="loading-card"><span class="loading-mark">SH / 02</span><h2 id="loading-title">正在展开黄浦江两岸</h2><p id="loading-message">载入道路、建筑轮廓与真实水域…</p><div class="loading-line"></div><button id="retry-button" type="button" hidden>重新载入</button></div></div>
    <div id="toast" class="toast" role="status" hidden></div>
  </main>
  <dialog id="data-dialog"><button id="close-dialog" class="dialog-close" type="button" aria-label="关闭数据说明">×</button><p class="edition">DATA / PROVENANCE</p><h2>真实数据，明确边界。</h2><p>城市主体来自 OSM 轮廓，四座地标采用有来源的参考重建；立面、车辆和街景是程序化美术，完整高还原与交通模拟仍在推进。</p><dl id="source-details"></dl><ul id="limitations"></ul><p class="dialog-footnote">楼高标记区分 OSM 高度、楼层推算和类型估算。数据快照时间不等于每个建筑的测绘日期。</p></dialog>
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
let view: CityView | null = null;
let abort: AbortController | null = null;
let generation = 0;
let toastTimer: ReturnType<typeof setTimeout> | undefined;
const mapBase = document.createElement('canvas');
mapBase.width = miniMap.width; mapBase.height = miniMap.height;
let searchItems: Array<{name: string; x: number; z: number; kind: string}> = [];

function notify(message: string) {
  const element = $('#toast'); element.textContent = message; element.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { element.hidden = true; }, 3500);
}
function setMode(mode: CityMode) { view?.setMode(mode); canvas.focus(); updateHud(); }
function toggleLighting(){if(!view)return;view.setLighting(view.getState().lighting==='day'?'dusk':'day');if(view.getState().mode==='drive')canvas.focus({preventScroll:true});updateHud();}
function focus(x: number, z: number, radius = 1050) { view?.focus(x, z, radius); search.value = ''; results.hidden = true; updateHud(); }
function validateData(value: unknown): asserts value is CityData {
  const data = value as CityData;
  if (!data || data.schemaVersion !== 1 || !data.meta?.source || !data.spawn || !Array.isArray(data.roads) || !Array.isArray(data.buildings) || !Array.isArray(data.water) || !Array.isArray(data.green) || !Array.isArray(data.landmarks)) throw new Error('城市数据格式不正确，请重新运行地图处理脚本。');
  if (!data.roads.length || !data.buildings.length || !data.water.length) throw new Error('城市数据缺少道路、建筑或水域，未通过基础完整性检查。');
  if (!data.meta.heightSources || typeof data.meta.heightSources !== 'object') throw new Error('城市数据缺少高度来源统计。');
  if (!Array.isArray(data.meta.limitations) || !Array.isArray(data.meta.originWgs84)) throw new Error('城市数据缺少坐标和处理说明。');
  const b = data.meta.bounds;
  if (!b || ![b.minX,b.maxX,b.minZ,b.maxZ,data.spawn.x,data.spawn.z].every(Number.isFinite) || b.minX >= b.maxX || b.minZ >= b.maxZ) throw new Error('城市坐标范围无效。');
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
}
function drawMap() {
  if (!city || !view) return;
  const context=miniMap.getContext('2d')!; context.drawImage(mapBase,0,0);
  const state=view.getState();const[x,y]=mapTransform().point([state.x,state.z]);
  context.save();context.translate(x,y);context.rotate(state.yaw);context.fillStyle='#f3aa76';context.beginPath();context.moveTo(0,-6);context.lineTo(4,4);context.lineTo(0,2);context.lineTo(-4,4);context.closePath();context.fill();context.restore();
}
function fillDetails() {
  if (!city) return;
  const details = $('#source-details'); details.replaceChildren();
  for (const [label,value] of [ ['数据源',city.meta.source.attribution],['快照',city.meta.source.snapshot],['建筑高度来源',Object.entries(city.meta.heightSources).map(([key,n])=>`${({osm_height:'OSM 高度',levels_estimate:'楼层推算',type_estimate:'类型估算'} as Record<string,string>)[key]??key} ${n.toLocaleString('zh-CN')}`).join(' / ')],['坐标','EPSG:32651 · 原点 '+city.meta.originWgs84.join(', ')],['SHA256',city.meta.source.sha256] ]) { const row=document.createElement('div');const dt=document.createElement('dt');dt.textContent=label;const dd=document.createElement('dd');dd.textContent=value;row.append(dt,dd);details.append(row); }
  const limitations=$('#limitations');limitations.replaceChildren();
  const notes=['建筑轮廓来自 OSM；有明确标签的高度直接采用，其余按楼层或建筑类型估算。OSM 标签本身也未经本项目测绘核验。','四座地标的总高采用公开来源；横向尺寸、细部比例、幕墙和材质为参考重建估计，尚非完整实景复刻。','道路标线、灯位和通用窗格属于程序化美术补充，不是逐项测绘结果。','道路与桥梁当前采用平面示意，隧道不显示；真实立交高差与地下驾驶尚未实现。','驾驶采用简化的二维碰撞；当前没有车流、人群和任务系统。','地图范围是本阶段选定的研究矩形，不代表行政区边界。'];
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
  const chosen=preferred.slice(0,6);for(const place of chosen)list.append(makePlaceButton(place));
  if(!chosen.length){const note=document.createElement('p');note.className='muted';note.textContent='可搜索道路名称，或点击概览地图定位。';list.append(note);}
}
function updateHud() {
  if(!view)return;const state=view.getState();const driving=state.mode==='drive';
  $('#observe-mode').setAttribute('aria-pressed',String(!driving));$('#drive-mode').setAttribute('aria-pressed',String(driving));
  $('.speed-card').hidden=!driving;$('#speed-value').textContent=Math.round(Math.abs(state.speed)*3.6).toString();$('#view-label').textContent=driving?'驾驶模式':'城市浏览';
  $('#road-name').textContent=(driving?state.roadName:state.viewName)||'黄浦江核心两岸';$('#control-help').textContent=driving?'WASD / 方向键驾驶 · 空格刹车 · R 归位 · L 光照 · C 浏览':'拖拽旋转 · 滚轮缩放 · 点击地图定位 · L 光照 · C 驾驶';
  $('#lighting-label').textContent=state.lighting==='day'?'切换黄昏':'切换白天';$('#lighting-button').dataset.mode=state.lighting;
  if(state.ready){loading.hidden=true;$('#world-status').textContent=`上海 · 地标 ${state.landmarks.loaded}/4 · ${state.lighting==='day'?'白天':'黄昏'}`;}
  drawMap();
}
async function boot() {
  const current=++generation;abort?.abort();abort=new AbortController();view?.dispose();view=null;city=null;loading.hidden=false;retry.hidden=true;
  $('#loading-title').textContent='正在展开黄浦江两岸';$('#loading-message').textContent='载入道路、建筑轮廓与真实水域…';loading.classList.remove('failed');canvas.dataset.engineReady='false';
  try {
    const response=await fetch('/city/shanghai.json',{signal:abort.signal,cache:'no-cache'});if(!response.ok)throw new Error('地图文件尚未生成。请先运行 prepare-city.cmd。');
    const data:unknown=await response.json();validateData(data);if(current!==generation)return;city=data;
    $('#building-count').textContent=city.buildings.length.toLocaleString('zh-CN');$('#road-count').textContent=city.roads.length.toLocaleString('zh-CN');$('#water-count').textContent=city.water.length.toLocaleString('zh-CN');
    $('#loading-message').textContent='正在组装城市、参考地标与沿江街景…';const created=await createCityScene(canvas,data,abort.signal);if(current!==generation){created.dispose();return;}view=created;
    makeMap();populatePlaces();fillDetails();search.disabled=false;for(const id of ['#observe-mode','#drive-mode','#overview-button','#reset-button','#lighting-button'])$<HTMLButtonElement>(id).disabled=false;
    updateHud();
  }catch(error){if(current!==generation||(error instanceof DOMException&&error.name==='AbortError'))return;view?.dispose();view=null;city=null;search.disabled=true;for(const id of ['#observe-mode','#drive-mode','#overview-button','#reset-button','#lighting-button'])$<HTMLButtonElement>(id).disabled=true;loading.hidden=false;loading.classList.add('failed');$('#loading-title').textContent='上海地图暂时未能展开';$('#loading-message').textContent=error instanceof Error?error.message:String(error);retry.hidden=false;console.error(error);}
}
const listeners: Array<()=>void>=[];
function listen<T extends EventTarget>(target:T,type:string,listener:EventListener){target.addEventListener(type,listener);listeners.push(()=>target.removeEventListener(type,listener));}
listen($('#observe-mode'),'click',()=>setMode('observe'));
listen($('#drive-mode'),'click',()=>setMode('drive'));
listen($('#lighting-button'),'click',toggleLighting);
listen($('#overview-button'),'click',()=>{if(city){const b=city.meta.bounds;focus((b.minX+b.maxX)/2,(b.minZ+b.maxZ)/2,Math.max(b.maxX-b.minX,b.maxZ-b.minZ)*.85);}});
listen($('#reset-button'),'click',()=>{view?.resetVehicle();notify('车辆已回到起始道路');canvas.focus();});
listen($('#details-button'),'click',()=>{view?.setMode('observe');updateHud();dialog.showModal();});listen($('#close-dialog'),'click',()=>dialog.close());listen(retry,'click',()=>void boot());
listen(search,'input',()=>{const query=search.value.trim().toLocaleLowerCase();results.replaceChildren();results.hidden=!query;if(!query)return;const matches=searchItems.filter(p=>p.name.toLocaleLowerCase().includes(query)).slice(0,10);for(const item of matches)results.append(makePlaceButton(item));if(!matches.length){const p=document.createElement('p');p.textContent='当前数据中没有这个名称，可尝试道路名称。';results.append(p);}});
listen(miniMap,'click',event=>{if(!city)return;const e=event as MouseEvent;const rect=miniMap.getBoundingClientRect();const px=(e.clientX-rect.left)/rect.width*miniMap.width,py=(e.clientY-rect.top)/rect.height*miniMap.height;const t=mapTransform();focus(t.bounds.minX+(px-t.offsetX)/t.scale,t.bounds.maxZ-(py-t.offsetY)/t.scale,1600);});
listen(window,'keydown',event=>{const e=event as KeyboardEvent;if(e.repeat||dialog.open||(e.target instanceof HTMLElement&&e.target.closest('input,textarea,select,[contenteditable=true]')))return;if(e.code==='KeyC'){e.preventDefault();setMode(view?.getState().mode==='drive'?'observe':'drive');}if(e.code==='KeyL'){e.preventDefault();toggleLighting();}});
const timer=setInterval(updateHud,100);
Object.defineProperty(window,'__GTA_SH__',{configurable:true,value:{get ready(){return view?.getState().ready??false;},get state(){return view?.getState()??null;},get counts(){return city?.meta.counts??null;},get source(){return city?.meta.source??null;},get spawn(){return city?.spawn??null;},setMode,reset(){view?.resetVehicle();}}});
const cleanup=()=>{generation++;abort?.abort();view?.dispose();clearInterval(timer);clearTimeout(toastTimer);listeners.forEach(remove=>remove());delete(window as Window&{__GTA_SH__?:unknown}).__GTA_SH__;};
window.addEventListener('beforeunload',cleanup,{once:true});if(import.meta.hot)import.meta.hot.dispose(()=>{window.removeEventListener('beforeunload',cleanup);cleanup();});
void boot();
