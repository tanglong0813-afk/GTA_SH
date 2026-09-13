# 上海 GTA：项目与环境已初始化

项目位置：`E:\MyProject\GTA_SH`

本次完成独立工程与开发环境初始化。项目采用 Babylon.js 8、TypeScript、Vite，目标为上海黄浦江核心两岸。当前页面是开发验证场景；上海地图、地标和驾驶玩法尚未在这个新工程中实现。

## 已安装的位置

| 内容 | 版本 | 路径 |
| --- | --- | --- |
| Python | 3.13.15 x64 | `E:\DevTools\Python313\python.exe` |
| 项目 Python 虚拟环境 | Python 3.13 | `E:\MyProject\GTA_SH\.venv` |
| Blender | 5.2.1 LTS x64 | `E:\DevTools\blender-5.2.1-windows-x64\blender.exe` |
| 项目专用 Node.js | 24.21.0 | `E:\DevTools\node-v24.21.0-win-x64\node.exe` |
| Playwright 测试浏览器 | 与 Playwright 1.63.0 配套 | `E:\DevTools\playwright-browsers` |
| 官方安装包与校验记录 | — | `E:\DevTools\downloads` |

Python 包、npm 包及其配置缓存放在 E 盘项目中。本机工具路径保存在 `.local\toolchain.json`，启动脚本只设置当前进程环境，不改变系统 PATH。

Python 安装包验证了 Python Software Foundation 数字签名；Blender 和 Node 压缩包验证了官方 SHA256。详情见项目 `docs\toolchain-provenance.json`。

## 启动与使用

1. 打开 `E:\MyProject\GTA_SH`。
2. 双击 `start.cmd`。
3. 浏览器访问 [本地开发页面](http://127.0.0.1:5173)。
4. 停止服务时，在启动窗口按 `Ctrl+C`。

| 文件 | 用途 |
| --- | --- |
| `start.cmd` | 启动开发服务器，默认端口 5173 |
| `build.cmd` | 执行 TypeScript 检查与生产构建 |
| `check-environment.cmd` | 验证工具版本、GIS 运算和 Blender GLB 导出 |
| `blender.cmd` | 打开项目配置的 Blender |

端口占用时，在该目录终端运行 `start.cmd -Port 5174`，然后访问对应端口。

在项目 PowerShell 中进入地图处理环境：

```powershell
.\.venv\Scripts\python.exe --version
.\.venv\Scripts\python.exe -m pip list
```

GIS Python 与 Blender 内置 Python 分开使用。包含 `bpy` 的建模脚本由 Blender 执行。

## 验证结果

- Python GIS 库导入，以及坐标转换、几何计算、栅格读写通过。
- Blender 后台创建测试场景并导出 GLB 通过，文件头、版本和长度正确。
- glTF Transform / meshoptimizer 处理该 GLB 通过。
- TypeScript 检查和 Vite 生产构建通过。
- Chromium 验证页面、WebGL 首帧、相机操作、窗口缩放和无浏览器报错通过。
- `.venv`、`.cache`、`.local`、`node_modules`、`dist` 和验证输出已被 Git 忽略。

浏览器检查只验证开发骨架，不代表上海实景还原或游戏性能达标。生产构建仍有 Babylon 主包大小提示，后续随游戏内容做资源预算和分包。

![已验证的开发场景](上海GTA-开发环境.png)

## 后续实现入口

- `config\shanghai.json`：城市范围描述、坐标系和地图来源。
- `src\main.ts` / `src\scene.ts`：浏览器界面和 Babylon 场景。
- `data\raw` / `data\processed`：后续原始地图与处理结果。
- `assets\source` / `public`：后续源模型与运行资产。
- `requirements.lock.txt` / `package-lock.json`：实际安装依赖锁。
- `docs\setup.md`：环境恢复与日常命令。

下一阶段应先确定裁剪边界，获取上海 OSM 数据并生成道路、水域与建筑白模，然后再进入地标高还原制作。
