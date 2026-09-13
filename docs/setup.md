# Windows 环境与初始化

项目位置为 `E:\MyProject\GTA_SH`。下列环境服务于开发和数据处理；它们安装成功并不等于上海城市内容已经制作完成。

## 本机工具配置

`.local/toolchain.json` 使用如下结构。此文件保存本机路径，不应作为跨机器通用配置提交：

```json
{
  "schemaVersion": 1,
  "node": "E:\\DevTools\\node-v24.21.0-win-x64\\node.exe",
  "npm": "E:\\DevTools\\node-v24.21.0-win-x64\\npm.cmd",
  "python": "E:\\DevTools\\Python313\\python.exe",
  "blender": "E:\\DevTools\\blender-5.2.1-windows-x64\\blender.exe",
  "playwrightBrowsers": "E:\\DevTools\\playwright-browsers"
}
```

约定版本为 Node.js 24、Python 3.13、Blender 5.2。当前配置目录对应 Node.js 24.21.0、Python 3.13.15 和 Blender 5.2.1。浏览器缓存路径由 `PLAYWRIGHT_BROWSERS_PATH` 指向 E 盘；环境检查不会自动安装浏览器。

## 重建依赖

首次初始化由安装流程创建虚拟环境并安装依赖。需要在其他机器恢复时，先安装上述工具、填写本机配置，再在项目目录的 PowerShell 执行：

```powershell
. .\scripts\toolchain.ps1
$projectTools = Initialize-ProjectToolchain
& $projectTools.Python -m venv .venv
& $projectTools.VenvPython -m pip install -r requirements.lock.txt
& $projectTools.Npm ci
```

新项目尚未生成锁文件时，Python 首次安装使用 `requirements.in`，JavaScript 首次安装使用 `npm install`；随后保留安装生成的锁文件。不要覆盖已有虚拟环境来处理普通依赖更新。依赖安装需要网络，日常环境检查不需要网络。

GIS 依赖包括 NumPy、Pillow、requests、Shapely、pyproj、rasterio、osmium、overturemaps 和 matplotlib。它们安装在 `.venv`，不写入系统 Python 或 Blender 自带 Python。

## 日常命令

| 命令 | 作用 |
| --- | --- |
| `start.cmd` | 在 `127.0.0.1:5173` 启动开发服务器 |
| `start.cmd -Port 5174` | 指定其他端口 |
| `build.cmd` | 执行工程生产构建 |
| `check-environment.cmd` | 校验工具版本、GIS 操作与 GLB 导出 |
| `blender.cmd` | 打开配置的 Blender |

脚本通过 `powershell.exe -NoProfile -ExecutionPolicy Bypass -File` 执行；`Bypass` 仅作用于该次 PowerShell 进程，不会持久修改执行策略。Node 目录只加入当前进程的 PATH，npm 与 pip 缓存写入 `.cache/npm`、`.cache/pip`。

## 验证范围

Python 检查会确认当前解释器来自项目 `.venv`、版本为 3.13，并执行库导入、坐标转换、几何计算和内存栅格读写。

Blender 检查使用 `--background --factory-startup --python-exit-code 1`，在临时场景中创建立方体并导出 `artifacts/environment-smoke/cube.glb`，检查 GLB magic、版本与文件长度。若文件已存在则使用唯一文件名，不覆盖之前的结果或用户文件；检查不保存 `.blend` 场景或用户偏好。

这些检查不能证明上海地图精度、地标相似度、道路连通性或游戏功能已达标。真实内容需在后续数据导入后单独验收。

## 浏览器验证

在已初始化工具环境的项目终端运行 `npm run check:browser`，会启动临时 localhost 服务、运行无界面 Chromium、保存截图与检查结果，并在结束时关闭服务和浏览器。结果在 `artifacts/environment-smoke/browser.json`。如果换机器重新安装浏览器，需要在设置工具环境后运行 `npx playwright install chromium`。
