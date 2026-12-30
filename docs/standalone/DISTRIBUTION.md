# Windows 内测包发行范围

本页用于核对内测安装包的组成，不作为正式再分发许可确认。插件侧的依赖清单参见 [SBOM.json](../../SBOM.json)，该清单不等同于桌面安装包中实际存在的组件清单。

| 组件 | 当前内测范围 | 审核依据与后续 |
|---|---|---|
| Electron 44.7.0 Windows x64 | 随包运行，包括 Chromium、Node.js 与 Electron 的 `ffmpeg.dll` | 运行时附 `LICENSE.electron.txt` 和 `LICENSES.chromium.html`；CLI 工具单独核对 |
| better-sqlite3 12.11.1 | JS 包装与 Windows x64 `.node`，后者解出 ASAR | 上游 MIT；构建时携带上游许可证，运行时绑定单测与三次 Electron 启动覆盖 |
| NSIS | 生成当前用户安装程序 | 构建工具依赖固定在 `desktop/package-lock.json`；发布前核对模板与安装器使用的许可 |
| 写作风格 | 附带 khazix 规则及其许可声明 | 见 [第三方软件声明](../../THIRD_PARTY_NOTICES.md) |
| 内置封面、漫画参考、轮播图、目录数据及字体 | 以安装包的文件和打包规则核对 | 名称、版权与再分发来源需要逐项确认；不能以仓库总体许可替代 |
| Remotion、独立 FFmpeg/ffprobe、外部浏览器与 ComfyUI | 当前不附独立工具或模型权重 | 所选渲染资源的具体版本、许可和安装验证仍待处理 |

内测构建附带桌面应用文件清单，含路径、大小及 SHA-256。清单用于核对复制资源和打包输出；最终 SBOM 仍须覆盖进入渲染器和后台 bundle 的 npm 组件及运行时归属。禁止把用户数据、日志、缓存、凭据或开发环境文件放入安装包。
