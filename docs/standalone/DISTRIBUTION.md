# Windows 内测包发行范围

本页用于核对内测安装包的组成，不作为正式再分发许可确认。插件侧的依赖清单参见 [SBOM.json](../../SBOM.json)，该清单不等同于桌面安装包中实际存在的组件清单。

| 组件 | 当前内测范围 | 审核依据与后续 |
|---|---|---|
| Electron 44.7.0 Windows x64 | 随包运行，包括 Chromium、Node.js 与 Electron 的 `ffmpeg.dll` | 运行时附 `LICENSE.electron.txt` 和 `LICENSES.chromium.html`；CLI 工具单独核对 |
| better-sqlite3 12.11.1 | JS 包装与 Windows x64 `.node`，后者解出 ASAR | 上游 MIT；构建时携带上游许可证，运行时绑定单测与三次 Electron 启动覆盖 |
| NSIS | 生成当前用户安装程序 | 构建工具依赖固定在 `desktop/package-lock.json`；发布前核对模板与安装器使用的许可 |
| 写作风格 | 附带 khazix 规则及其许可声明 | 见 [第三方软件声明](../../THIRD_PARTY_NOTICES.md) |
| 内置封面、漫画参考、轮播图、目录数据及字体 | 以安装包的文件和打包规则核对 | 名称、版权与再分发来源需要逐项确认；不能以仓库总体许可替代 |
| FFmpeg / FFprobe 7.1 full build | 随安装包 `resources/bin` 分发，含 `ffmpeg-notices` 中的版本、LICENSE、README 与 `SOURCE-OFFER.txt` | 该构建为 GPLv3；`SOURCE-OFFER.txt` 记录上游 commit `b08d7969c5`、构建来源与源码获取说明。公开再分发前发布方仍须实际履行源码提供/书面要约并完成法务复核 |
| Remotion、外部浏览器与 ComfyUI | 当前不附 Remotion 或模型权重；HTML 本地渲染使用安装包自带的 Electron 渲染模式 | Remotion 特殊许可与打包方案待评估；ComfyUI 由用户配置外部服务 |

内测构建附带桌面应用文件清单，含路径、大小及 SHA-256；`pnpm package:win` 末尾执行 `desktop/generate-sbom.mjs`，生成 `.artifacts/windows/DESKTOP_SBOM.json`，记录 npm 生产组件、Electron、随包 FFmpeg、应用文件清单数量和安装包 SHA-256。FFmpeg 的 GPLv3 再分发源码提供/法务复核仍待完成。禁止把用户数据、日志、缓存、凭据或开发环境文件放入安装包。
