# GTA_SH 开发约定

- 当前仅是 Babylon.js / TypeScript / Vite 技术验证骨架。未经数据导入、地理配准及实景比对，不得称上海地图或高还原城市已完成。
- 开发使用 `start.cmd`，构建使用 `build.cmd`，环境验证使用 `check-environment.cmd`。工具路径读取 `.local/toolchain.json`，不修改全局 PATH、执行策略或用户 Blender 配置。
- GIS 预处理只使用项目 `.venv\Scripts\python.exe`。含 `bpy` 的脚本由配置中的 Blender 执行；不要把 GIS 虚拟环境当作 Blender Python，也不要向 Blender Python 批量安装 GIS 依赖。
- 验证场景、占位模型和真实数据必须明确区分。地图、影像、模型与衍生产物记录来源 URL、许可、日期、范围、坐标系、转换步骤及真实精度；不得把未知高度或占位结构标记为实测。
- 不迁入无来源说明的深圳或其他城市资产。保护已有用户文件，生成验证输出时使用新文件名。
