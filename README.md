# GTA_SH · 上海城市开发骨架

这是面向上海黄浦江核心两岸实景开发的独立工程。当前阶段完成开发骨架与工具环境初始化：Babylon.js 8、TypeScript、Vite，以及独立 GIS Python 环境和 Blender 导出验证流程。

**当前画面是技术验证场景。上海真实道路、建筑、地形、影像和地标资产尚未导入；项目初始化不代表上海高还原已经完成。**

## 启动

在 `E:\MyProject\GTA_SH` 双击 `start.cmd`，或在该目录执行：

```powershell
.\start.cmd
```

默认访问 `http://127.0.0.1:5173`。端口被占用时启动会明确失败；可用 `start.cmd -Port 5174` 指定其他端口。按 `Ctrl+C` 停止开发服务器。

```powershell
.\build.cmd
.\check-environment.cmd
.\blender.cmd
```

`build.cmd` 生成生产构建；`check-environment.cmd` 验证 Node 24、Python 3.13、GIS 库与 Blender 5.2 的 GLB 导出；`blender.cmd` 打开配置的 Blender。环境检查不下载数据或依赖，验证 GLB 写入 `artifacts/environment-smoke/`，已有文件会保留。

## 工程约定

- 工具的绝对路径保存在本机 `.local/toolchain.json`，Python 包安装在项目 `.venv`。
- GIS 数据预处理使用 `.venv\Scripts\python.exe`；`bpy` 脚本使用 Blender 自带 Python。
- 启动脚本只改变当前进程环境，npm 与 pip 缓存位于项目 `.cache`，不修改系统 PATH 或全局 PowerShell 执行策略。
- `requirements.in` 表示允许的依赖范围；安装后生成的 `requirements.lock.txt` 记录实际 Python 依赖版本。JavaScript 使用 `package-lock.json` 锁定版本。
- 本项目未迁入深圳地图或模型资产。后续上海数据需逐项记录来源、坐标系、范围、获取日期、许可与处理方法。

环境说明见 [docs/setup.md](docs/setup.md)，来源记录约定见 [docs/upstream.md](docs/upstream.md)。
