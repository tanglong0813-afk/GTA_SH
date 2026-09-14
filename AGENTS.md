# GTA_SH 开发约定

- 建筑延续v0.7按用户指定的GTA_SZ建筑方向独立重做：八类PBR基础立面、48栋近景构件、真实HDR/ACES和近景PCF阴影，默认日光。保留上海地图、地标与原玩法，尚非逐栋实景复刻。
- 启动 `start.cmd`；单元与几何检查 `test.cmd`；构建 `build.cmd`；城市数据 `prepare-city.cmd`；地标资源 `build-landmarks.cmd`；浏览器 `npm run check:city`（先初始化本地工具环境）。
- 工具从 `.local/toolchain.json` 读取。GIS 使用项目 `.venv`；bpy 使用 Blender 自带 Python。不修改全局 PATH 或用户 Blender 配置。
- 地图 bbox `[121.46,31.20,121.535,31.26]`，EPSG:32651，原点 `[121.49,31.23]`，x东/z北，1单位1米。坐标、范围改变后需要重建地标位置/替换ID并实机核验。
- 地标锚点和白模替换ID来自 OSM 原始父楼轮廓，见 `data/landmarks/specs.json`。GLB必须先校验并加载成功，再剔除该模型的白模ID；失败保留白模。
- 地标资产按内容哈希发布到 `public/landmarks/releases`，清单最后原子更新。不要先覆盖当前清单或删除仍被使用的版本资源。
- 所有不透明材质统一 logarithmic depth；`land` 已按水域/绿地挖空，禁止再铺整张重叠河底的地板。Vite新增深层Babylon导入需要检查冷启动是否触发优化缓存失效。
- 保留数据来源、时间、许可、heightSource和参考/估计区别。总高来源与局部重建参数分开记录；程序窗格、灯位、标线不是逐项测绘数据。
- 共享渲染整合由一个集成者修改；可并行制作独立模型或纯规划模块。验证截图与缓存留在artifacts/.cache，不进Git。
- C 在观察与记忆的驾驶/步行模式间切换；F 与按钮共用上下车安全门槛；地图定位只改变观察镜头。人物显隐由是否在车外决定，不能在观察时重置玩家位置。
- 步行按角色半径和短路径检查地面建筑、水域、灯杆与停放车辆。镜头平滑后再裁剪最终眼点，不能设置越过障碍的最小距离。
- 探索点位只使用稳定静态碰撞规划，不把车辆状态带入计划哈希。存档只接收已知计划的连续前缀；记点需显式交互、步行模式和距离门槛。localStorage失败降级为本页暂存。
- 浏览器回归用独立Chromium/临时端口；只操作测试来源的存档。不得使用用户正在浏览的页面完成自动化或重置其进度。
- 步道通过 prepare-walkways.cmd 独立生成walkways.json；保留源way和widthSource，不把被障碍分割的线段重新连接。父城市SHA/坐标不匹配或可选请求15s超时应降级，父级取消仍抛AbortError。
- 树椅必须保留osm/authored来源区别。当前authored布局只在已核验源SHA下启用，保留原探索点7m通行区。新增源快照后重新核验任务保留区。
- NPC最多8人，路线只初始化一次；步态按实际距离。暂停后隐藏且不阻挡；恢复时与玩家/车辆重叠者暂时隐藏并解除其碰撞，安全后恢复，不重置路线。共享人物材质由池释放，玩家无参API保留自有材质。
- Babylon Vector3的坐标是原型getter；传递位置时显式读取x/y/z，不用对象展开。灯、树椅和行人的资源数不能随昼暮或显隐更新增长。
- LightingMode为day/dusk/night，默认day；L循环day→dusk→night。沿街建筑只移动镜头且保留当前光照。原操作的night→dusk映射保留，材质现为PBR。
- 近景构件沿源外环，过滤内部/遮挡面和地标区域；上限48楼/80面，附加模型<160k三角面/<100mesh。禁止恢复v0.6整面skin/彩色窗块/霓虹店招。类别、配色和饰件为艺术近似。
- 受光场景材质采用PBR，兼容HDR漫反射与弱补光；不要让旧Standard材质在阴影中发黑后靠提高全局补光掩盖。显示HEX解码线性一次，albedo图标记sRGB、normal/ORM标记linear，玻璃metallic=0。
- HDR按public/environment/manifest.json校验字节与SHA后解码，保留完整辐射；天空/IBL/太阳朝向同步，加载20秒截止且迟到资源释放。ACES只应用一次，不做无依据的IBL峰值截断。
- 阴影固定2灯、2048 PCF、240m/最多120个caster，随观察或角色焦点更新。动态材质保持unfrozen；真实GPU画面是验收依据，NullEngine颜色值不足以证明显示正确。

- v0.7.1启动按health的app+规范化root复用同一服务，其他占用明确报错；不要结束用户已有服务。测试和用户预览的Vite依赖缓存分开，HMR禁用，修改后手动刷新。
- ready必须由主画面实际建筑+其他物体绘制确认，不能只看scene.onAfterRender。contextlost撤销ready并暂停输入/模拟；DOM restored完整boot，避免HDR预过滤后的旧half-float恢复buffer错误。恢复优先保存内存任务前缀。

- v0.8复兴公园已在原bbox内；prepare-park.cmd独立生成fuxing-park.json，不重写原city。先验证源SHA、原公园边界与园内替换ID，再成功创建补充层，最后替换原绿地/池塘。失败保留基础城市。
- 公园树椅/入口牌是authored，马恩雕像仅源POI坐标；不可声称逐株测绘。地图与景点只移动镜头，到公园入口按钮才显式快速到达；须已ready且停车，车/人候选安全后一次提交，不增加里程或任务进度。R仍回外滩；Bund规划碰撞与计划哈希保持稳定。

- v0.9运行时buildElevationPlan从源道路生成估算高度，原city/PBF不变。仅原始共享顶点形成连接；重采样点/投影交叉不得接路。基准y=.075，每层约6m，最大中心线坡度.08，每≤4m采样；*_link按连接主线估算上限。几何与支持面必须对齐，圆接缝不得把斜坡高度锁成平顶。
- 高架actor始终保留surfaceId/y/pitch；地面不能吸附到头顶桥面，高处不能fallback地面，完整车身需连续支持。高度碰撞区分建筑体积、水域支撑、树/椅/标牌实际顶高与地面NPC。出入口、R与公园快速到达检查/重置支持面，探索进度只在地面记点。
- 两个跟随镜头在最终平滑之后裁剪桥底/结构视线。高架结构合并网格、共享材质，无新增灯；柱位避下方道路、水域、建筑和绿地，属于美术估计。显式到匝道起点须停车；地图浏览仍不移动玩家。

- v0.9.1创建场景前registerCityShaders，GLSL与includes随前端打包；Vite cityShaderAssets提供src/Shaders/*.fx并向dist输出相同资源。未知shader必须纯文本404，不能被SPA返回HTML。新增材质shader时同步注册库与优化入口，保留Babylon许可证。
- getCompilationError可能是异步fallback留下的旧错误。仅allFallbacksProcessed且effect不可用才作终态失败；仍要求实际建筑和其他物体主画面绘制。新增修复需用缺失ShaderStore/HTML误返回的真实浏览器回归验证，不能只用NullEngine。预览缓存改用.cache/vite-preview-v091，与测试缓存继续分离。

- 用户要求项目数据留在 E 盘：正式目录 E:\MyProject\GTA_SH；新隔离工作区放 E:\MyProject\GTA_SH_Worktrees；历史资料放 E:\MyProject\GTA_SH_Archive。不得在 C:\Users\唐龙\Documents\Codex 中新建实体项目副本或下载项目资源。原任务目录仅为兼容链接。缓存、测试临时目录、截图和输出均使用项目 .cache/artifacts 或 E 盘归档目录。
