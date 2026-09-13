# GTA_SH · 上海黄浦江两岸

当前版本 **v0.3：参考地标与街景**。在真实 OSM 城市骨架上加入东方明珠、上海中心、金茂和环球金融中心的参考重建模型，沿江道路标线与路灯、程序化窗格、原创车辆，以及白天/黄昏切换。

这些内容仍是逐步开发中的重建版本，不是测绘/BIM模型或摄影级城市。基础建筑的多数高度仍来自楼层推算或类型估算；人物、车流和任务系统尚未接入。

## 运行与操作

双击 `start.cmd`，浏览器打开 http://127.0.0.1:5173 。已有页面请刷新；端口占用时用 `start.cmd -Port 5174`。

| 操作 | 功能 |
| --- | --- |
| 城市浏览 / 开始驾驶，或 C | 切换观察与驾驶 |
| 鼠标拖拽、滚轮 | 观察模式旋转与缩放 |
| WASD / 方向键 | 加速、转向、倒车 |
| 空格 | 刹车 |
| R / 车辆归位 | 回到中山东一路起始点 |
| L / 光照按钮 | 切换白天与黄昏 |
| 地标按钮、道路搜索、地图 | 定位浏览视角 |

## v0.3 内容

- 四座地标为 Blender 生成的本地 GLB，合计 56,084 个三角面、约 2.4 MB。总高分别为 468、632、420.5、492 米，来源与估算部分记录在 `data/landmarks/specs.json`。
- 新地标只在成功加载并校验后替换对应白模；共替换 82 个 OSM 建筑分部，加载失败保留该处白模。
- 中山东一路/二路、滨江大道、陆家嘴环路、世纪大道等 149 个道路片段增加标线。716 个通用灯位按视距显示，最多同时显示 96 处，不代表逐灯实测。
- 通用窗格和黄昏窗光由程序生成；使用固定两盏场景灯和低成本环境色，未增加高成本镜面、动态阴影或重型后处理。
- 原创小型跑车具备独立车窗、灯具与可旋转轮胎；驾驶仍为简化二维运动和碰撞模型。

## 数据与范围

城市数据来自 OpenStreetMap contributors，经 Geofabrik 分发，快照 2026-09-11T20:22:01Z。范围为 WGS84 `[121.46,31.20,121.535,31.26]`；采用 EPSG:32651，局部原点 `[121.49,31.23]`，1单位=1米。

原始数据包含 6,065 个道路片段、11,335 个建筑对象、71 个水域和 575 个绿地区域。楼高来源：OSM 标签327、楼层推算1,328、类型估算9,680。数量不等于独立街道或楼栋数。

道路与桥梁暂为平面示意，隧道不显示；地形高度、精细道路结构、室内通行和车身体积物理仍待完善。

## 构建与验证

```powershell
.\test.cmd
.\build.cmd
.\prepare-city.cmd
.\build-landmarks.cmd
```

`prepare-city.cmd` 在候选城市数据通过几何检查后原子替换正式文件，并保留旧版备份。

`build-landmarks.cmd` 在独立候选目录构建四座地标，校验高度、预算、GLB与替换ID后，将模型保存到不可变版本目录，最后原子更新地标清单。失败不会切换到不合格清单。新版本发布会保留旧资源目录。

浏览器检查：

```powershell
. .\scripts\toolchain.ps1
$projectTools = Initialize-ProjectToolchain
& $projectTools.Npm run check:city
```

验证包括地标高度/位置、仅成功模型替换白模、单模型损坏回退、反复光照切换的资源稳定性、驾驶/刹车/复位、搜索、缩放及异常数据重试。输出在 `artifacts/v03`。

## 主要入口

- `scripts/prepare_shanghai.py`：OSM数据处理。
- `scripts/build_landmarks.py`：可复现的地标几何与GLB构建。
- `src/city/landmarks.ts`、`landmark-state.ts`：验证、加载、定位和回退。
- `src/city/look.ts`：天空、环境色、窗格与昼暮光照。
- `src/city/street-plan.ts`、`street-details.ts`：标线规划与限量路灯。
- `src/city/vehicle-visual.ts`：原创车辆外形。
- `src/city/scene.ts`、`src/main.ts`：场景与交互整合。

来源和边界见 `public/city/ATTRIBUTION.md`、`public/landmarks/ATTRIBUTION.md`、`docs/v03-development.md`；工具环境见 `docs/setup.md`。
