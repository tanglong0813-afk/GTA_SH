# GTA_SH 开发约定

- 当前 v0.3 为真实 OSM 城市骨架 + 4座参考重建地标 + 程序街景/车辆/昼暮光照。尚非摄影级高还原城市，人物、车流、任务和精细交通结构未完成。
- 启动 `start.cmd`；单元与几何检查 `test.cmd`；构建 `build.cmd`；城市数据 `prepare-city.cmd`；地标资源 `build-landmarks.cmd`；浏览器 `npm run check:city`（先初始化本地工具环境）。
- 工具从 `.local/toolchain.json` 读取。GIS 使用项目 `.venv`；bpy 使用 Blender 自带 Python。不修改全局 PATH 或用户 Blender 配置。
- 地图 bbox `[121.46,31.20,121.535,31.26]`，EPSG:32651，原点 `[121.49,31.23]`，x东/z北，1单位1米。坐标、范围改变后需要重建地标位置/替换ID并实机核验。
- 地标锚点和白模替换ID来自 OSM 原始父楼轮廓，见 `data/landmarks/specs.json`。GLB必须先校验并加载成功，再剔除该模型的白模ID；失败保留白模。
- 地标资产按内容哈希发布到 `public/landmarks/releases`，清单最后原子更新。不要先覆盖当前清单或删除仍被使用的版本资源。
- 所有不透明材质统一 logarithmic depth；`land` 已按水域/绿地挖空，禁止再铺整张重叠河底的地板。Vite新增深层Babylon导入需要检查冷启动是否触发优化缓存失效。
- 保留数据来源、时间、许可、heightSource和参考/估计区别。总高来源与局部重建参数分开记录；程序窗格、灯位、标线不是逐项测绘数据。
- 共享渲染整合由一个集成者修改；可并行制作独立模型或纯规划模块。验证截图与缓存留在artifacts/.cache，不进Git。
