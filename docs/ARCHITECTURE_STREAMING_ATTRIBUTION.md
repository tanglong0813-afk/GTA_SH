# v0.10 建筑与街景资源

本层沿用 Shanghai 原始坐标、楼底与楼顶，不改变原城市 JSON、道路和地标白模替换规则。建筑细节为依据真实轮廓、用途与高度生成的美术近似，不能等同于逐栋实景测绘。

## 数据与参考

- OSM / Geofabrik 上海快照：`https://download.geofabrik.de/asia/china/shanghai-260911.osm.pbf`，快照 2026-09-11T20:22:01Z。
- 原 PBF SHA-256：`98d64de9dbd32a130178add4c7ecac1114526b30dfaf2c99dd6e2b6081ebd0db`。
- 地图坐标 EPSG:32651，原点 WGS84 `[121.49,31.23]`，x 东、z 北，单位米。
- OSM 数据署名：© OpenStreetMap contributors，ODbL-1.0。门窗、阳台、雨棚、屋顶设备、商业底层划分、街具造型和牌面均为 authored，不是 OSM 原始逐项资产。
- 对照研究了 GTA_SZ 本地公开快照 `d61d243bffcc2f24a34f0036cfb844d3abc81992` 的 `src/city-facade-stream.ts`、`src/city-facade-diversity.ts`、`src/city-building-signs.ts`、`src/city-street-furniture.ts` 和 `scripts/build_city_facades.py`。上海版独立实现同类能力，没有复制深圳建筑或第三方照片/商标素材。

## 交付与范围

`public/architecture/manifest.json` 指向内容版本 `a27911ccdf4fbe4a`：140 个 640 米资源块，7,136 栋建筑、11,455 个临街立面、8,360,404 三角形，总 345,862,972 字节。总量是离线资源库大小；运行时按附近街区加载和卸载。

每块最多 120 栋 / 180 面 / 120,000 三角形，按六种共享 PBR 材质合并。新增窗台和窗套、底层店面玻璃与门框、门厅、浅雨棚、阳台、横向层线、幕墙金属翼以及支持于原屋顶上的设备。只有实际源外环临街面通过遮挡与投影清空检查后才产生构件。现有四座精细地标的源区域继续排除。原来 v0.7 的 48 栋构件作为流式层失败时的备用，默认算法和测试保留。

`public/architecture/streets.json` 的 759 个站点来自原 PBF 的 807 个节点：748 个公交站牌、11 张独立座椅，其中 25 个公交站保留 `shelter=yes` 的来源证据并生成候车棚。11 个重复点、25 个远离可用道路的点、12 个无法安全布置的点被拒绝。公交站牌不代表已经实现公交车辆或交通线路系统。

街具原点可因道路宽度和建筑避让而移动不超过 12 米，保留 `sourceX/sourceZ`，明确记录 `placementSource: osm-adapted`。棚/牌/椅完整底面需通过道路、建筑、水域、旧灯杆、旧树椅、已放置站点及玩法保留区检查。布置保留既定外滩任务 `bund-v1-966b4f09` 的三站周围至少 7 米无新障碍，另保护原出生点和复兴公园到达点。

## 生成与验证

先初始化项目既有工具环境，在项目目录顺序执行：

```text
node --expose-gc --max-old-space-size=768 scripts/build-architecture.mjs
python scripts/prepare-street-nodes.py --pbf data/raw/shanghai.osm.pbf --city public/city/shanghai.json --output data/architecture/street-nodes.json
node --max-old-space-size=512 scripts/build-street-sites.mjs
node --expose-gc --max-old-space-size=512 scripts/check-architecture-assets.mjs --all
```

建筑生成逐块落盘并释放内存，最后更新主清单；不缓存整库 GLB 字节。GLB 使用 KHR_mesh_quantization，位置 16 位/法线 8 位，保留标准本地 glTF 解码，无额外外部解码器下载。读取每块时先验证字节数与 SHA，再检查材质角色、实际三角形数以及世界坐标包围盒。

GLB 坐标回归覆盖全部 140 个块，实际 Babylon NullEngine 加载后世界包围盒与源结果误差小于 5 厘米。导出显式反转 z；读取取消 Babylon glTF 默认 root 的额外 Y 半转、保留其 z 翻转，避免建筑构件被镜像到江对岸。每块卸载后不残留网格或独立材质，仅保留六个共享 PBR 材质和 Babylon 的共享 BRDF LUT。报告在 `artifacts/v10-architecture-roundtrip.json`。

16 项建筑/街景单元检查与 TypeScript 检查通过；实机画面与整城流式行为由集成回归另行验证。NullEngine 包围盒与资源数检查不代替视觉验收。
