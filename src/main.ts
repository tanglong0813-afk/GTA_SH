import "./styles.css";
import shanghai from "../config/shanghai.json";
import { createDevelopmentScene } from "./scene";

const app = document.querySelector<HTMLDivElement>("#app");
if (!app) throw new Error("页面缺少应用容器。");

app.innerHTML = `
  <aside class="project-panel">
    <div class="project-mark" aria-hidden="true">SH<span> / </span>GTA</div>
    <div class="intro">
      <p class="eyebrow">上海城市项目 · 初始化</p>
      <h1>上海 GTA<span>黄浦江两岸</span></h1>
      <p class="project-status">开发环境已初始化；城市数据尚未导入</p>
    </div>

    <section class="project-details" aria-labelledby="scope-title">
      <h2 id="scope-title">项目范围</h2>
      <p id="area-description"></p>
      <dl>
        <div><dt>城市</dt><dd>上海</dd></div>
        <div><dt>数据坐标系</dt><dd id="coordinate-system"></dd></div>
        <div><dt>导入边界</dt><dd>待选定</dd></div>
        <div><dt>城市数据</dt><dd>待导入</dd></div>
      </dl>
      <a id="data-source" class="source-link" target="_blank" rel="noopener noreferrer">
        查看上海数据来源 <span aria-hidden="true">↗</span>
      </a>
    </section>

    <div class="panel-footer">
      <p>当前仅展示网格、坐标轴与基础几何体，用于检查渲染和相机操作。</p>
      <div class="render-status" role="status" aria-live="polite" data-state="loading">
        <span class="status-dot" aria-hidden="true"></span>
        <span id="render-status-text">正在启动 WebGL…</span>
      </div>
    </div>
  </aside>

  <main class="viewport" aria-label="开发场景">
    <canvas id="render-canvas" tabindex="0" aria-label="可交互的三维开发网格；拖拽旋转，滚轮缩放，方向键旋转。"></canvas>
    <div class="viewport-toolbar">
      <div class="scene-label"><span class="scene-dot" aria-hidden="true"></span>渲染验证场景</div>
      <button id="reset-view" type="button">重置视角</button>
    </div>
    <div class="viewport-footer">
      <p>拖拽旋转 · 滚轮缩放 · 右键拖拽平移</p>
      <div class="axis-legend" aria-label="坐标轴颜色">
        <span class="axis-x">X</span><span class="axis-y">Y</span><span class="axis-z">Z</span>
      </div>
    </div>
  </main>
`;

const areaDescription = document.querySelector<HTMLParagraphElement>("#area-description")!;
const coordinateSystem = document.querySelector<HTMLElement>("#coordinate-system")!;
const sourceLink = document.querySelector<HTMLAnchorElement>("#data-source")!;
const canvas = document.querySelector<HTMLCanvasElement>("#render-canvas")!;
const resetButton = document.querySelector<HTMLButtonElement>("#reset-view")!;
const renderStatus = document.querySelector<HTMLDivElement>(".render-status")!;
const renderStatusText = document.querySelector<HTMLSpanElement>("#render-status-text")!;

areaDescription.textContent = shanghai.area.description;
coordinateSystem.textContent = shanghai.coordinateSystem;
sourceLink.href = shanghai.dataSources[0].url;

let dispose = () => {};

try {
  const view = createDevelopmentScene(canvas);
  const resetView = () => view.resetCamera();
  resetButton.addEventListener("click", resetView);
  renderStatus.dataset.state = "ready";
  renderStatusText.textContent = "WebGL 已就绪";
  dispose = () => {
    resetButton.removeEventListener("click", resetView);
    view.dispose();
  };
} catch (error) {
  resetButton.disabled = true;
  renderStatus.dataset.state = "error";
  renderStatusText.textContent = "WebGL 启动失败，请检查浏览器硬件加速。";
  console.error("开发场景初始化失败：", error);
}

const cleanup = () => {
  dispose();
  window.removeEventListener("beforeunload", cleanup);
};

window.addEventListener("beforeunload", cleanup);
if (import.meta.hot) import.meta.hot.dispose(cleanup);
