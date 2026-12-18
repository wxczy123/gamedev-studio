# 依赖和发行说明

版本依据本仓库的 `package-lock.json`。执行 `npm run package` 时，`scripts/package.mjs` 汇集生产依赖所附的许可和署名，写入发行目录的 `THIRD-PARTY-NOTICES.txt`。

| 依赖 | 用途 | 许可与随包文件 |
| --- | --- | --- |
| Electron 43.9.2 | 桌面运行环境 | MIT，保留 Electron 原版 `LICENSE` 与 `LICENSES.chromium.html` |
| React、React DOM 19.3.1 | 工作站视图 | MIT |
| Lucide React 1.91.0 | 界面图标 | ISC，源自 Feather 的部分图标适用 MIT，两段原文一并保留 |
| react-markdown 10.1.0、remark-gfm 4.0.1 | 消息、文档与表格展示 | MIT |
| diff 9.0.0 | 变更比较 | BSD-3-Clause |
| Zod 4.6.7 | 数据校验 | MIT |
| Koffi 3.5.0 与 @koromix/koffi-win32-x64 | Win32 原生试玩窗口 | MIT，平台二进制沿用主包 LICENSE.txt |
| @ungap/structured-clone 1.4.0 | 传递依赖 | ISC |

当前版本的构建和测试工具包括 TypeScript、Playwright Core（Apache-2.0），esbuild、tsx、Prettier 和 pngjs（MIT）。主图标由 `node scripts/icon.mjs` 生成，原始图形使用分层菱形，PNG 和多尺寸 ICO 位于 `assets/`。

本机 Godot、Codex CLI、Git、用户安装的技能及 MCP 服务各自适用相应许可和服务条款。
