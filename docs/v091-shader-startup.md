# v0.9.1 着色器启动修复

用户报告页面显示“城市画面尚未正常显示，城市着色器编译失败”，具体错误为`VERTEX SHADER ERROR:0:60; '<':syntax error`。收到的附图不是该游戏错误页，因此定位依据是补充的文字错误与项目代码/服务检查。

## 已验证的失败链

旧预览服务的`/src/Shaders/pbr.vertex.fx`请求返回HTTP200、Content-Type:text/html，内容为index.html。Babylon 8.56.2在运行时ShaderStore缺项时，会从默认src/Shaders目录加载`.fx`，其加载函数没有内容类型检查。HTML进入GLSL编译器会在`<`处报语法错误。

独立正常WebGL1/2页面及原服务的新浏览器会话均能绘制，没有捕获到用户原会话具体缺失哪个shader，也没有证实磁盘存在两个ShaderStore实例。回归测试通过删除已导入的pbrVertexShader注册项，并把对应FX请求返回HTML，复现了同类顶点着色器错误（测试行号106；实际行号会随defines改变）。因此修复针对已验证的资源回退路径，不将原因归咎于用户显卡。

另一个可复现问题是：Babylon在异步降级编译期间保留上一轮getCompilationError，旧监测会立即永久锁定失败，即使下一轮编译成功也无法恢复。

## 改动

- shader-library静态引用城市PBR、Standard、背景、阴影、Layer、HDR过滤等GLSL，创建场景前恢复内置shader与119个include注册。
- cityShaderAssets在开发/预览前置处理shader请求，13个主shader和119个include返回GLSL纯文本；未知/WGSL/非法路径返回404，不进入SPA的HTML回退。生产构建输出相同文件及Babylon Apache许可证。
- 编译监测只阻断降级已用尽且effect仍不可用的终态错误，并显示材质名称；真实绘制就绪条件继续保留。
- 新预览优化缓存目录用于生成统一的模块图，不删除旧缓存或用户存档。
- 构建插件使用Node类型声明，加入开发依赖@types/node24.13.4；现有Node/Python/Blender运行环境不变。

## 验证

`test.cmd`通过238项TypeScript与33项GIS测试，另有4座地标几何检查；生产构建通过。`npm run check:shaders`在独立浏览器中复现HTML误编译，并确认缺失注册项时WebGL1/2都通过实际FX请求恢复，建筑与城市物体完成主画面绘制，四座地标正常加载，未记录非预期错误。未知shader请求也验证为纯文本404。

报告见v091-verification.json，原始日志与截图见artifacts/v091。地图、建筑美术、高架物理、任务和存档不在本次修改范围内。用户已有失败页面需要Ctrl+F5加载新版，或重新载入场景。
