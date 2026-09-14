# 上海地形来源与边界

地形基于公开 **Copernicus GLO-30 DSM** 的 `N31 E121` 瓦片，使用 AWS Copernicus DEM 2021 发行版。源瓦片约 30 米分辨率，水平坐标 EPSG:4326、垂直基准 EGM2008。源文件保存在 `data/raw/terrain/`，不是随网页加载的资产。

- 原始下载：[Copernicus N31 E121 COG](https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_N31_00_E121_00_DEM/Copernicus_DSM_COG_10_N31_00_E121_00_DEM.tif)
- 官方说明：[AWS 数据目录](https://registry.opendata.aws/copernicus-dem/)、[Copernicus 产品、许可与引用要求](https://dataspace.copernicus.eu/explore-data/data-collections/copernicus-contributing-missions/collections-description/COP-DEM)
- 源文件字节：40,911,271
- SHA-256：`c8b1ab03039848d4a6e8d219a96eff25ea1de9eca92b56d563a60b2da815ac9c`
- 获取时间、输出 SHA、每片向下缩放比例与观测点：`data/terrain/provenance.json`。

许可要求的衍生数据声明：

> produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved

DSM 包含建筑、树木等表面高度，**不能称为上海实测裸地 DTM，也不能用于宣称街道或桥梁海拔已经还原**。本项目仅将其用于低缓绿地起伏，处理方式为：

1. 以 EPSG:32651 重投影城市范围及 240 米滤波边缘；实际计算网格为 259 × 243，30 米采样，不在内存中展开整个源瓦片。
2. 7 × 7 节点形态学开运算抑制紧凑的屋顶或植被尖峰，随后做 3 × 3 平均平滑；仍可能保留城市表面噪声。
3. 从候选绿地样点确定本次显示基准约 2.836 米，将这部分统一去除。这是与既有游戏平面对齐的参数，并非认定上海的真实地面海拔。
4. 道路、建筑、水域、地标、复兴公园、既有步道／行人路线／树椅与探索位置均留出零起伏保护带。保护带外用 30 米平滑过渡，最大新增高度 1.5 米。每片连通绿地只向下缩放，确保所有三角坡度不超过 0.074。
5. 12 米网格与源绿地边界、保护带、水域孔洞相交后做约束三角化。12 米是渲染密度，不代表源数据精度提高。渲染与角色高度查询使用同一组精确三角形。

没有为上海添加深圳式远山，也没有添加正弦波山丘。树椅和复兴公园原有布局及地面高度保留。程序草地细纹与顶点颜色是美术材质，不是卫星正射影像。

当前资产替换 126 个原始绿地记录的地表，合并后 127 个渲染分块、110,979 个三角形；有效覆盖约 2.633 平方千米，其中约 0.868 平方千米具有超过 1 毫米的适配起伏。原始城市 JSON 和 OSM PBF 未重写。

重新生成：先初始化本地工具环境，再执行项目 Python 的 `scripts/prepare_terrain.py --offline`。首次下载去掉 `--offline`。脚本核验固定源 SHA，完成几何、孔洞、保护带与坡度验证后才原子发布 `public/city/terrain-relief.json`。可选资源缺失、坐标或源不匹配时，运行时保留原始平面地表。
