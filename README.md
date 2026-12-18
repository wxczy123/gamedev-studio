# Gamedev Studio

**简体中文** · [English](README.en.md)

面向个人游戏制作人的 Windows 本地 AI 游戏开发工作站。用 Codex 在指定工程里开发，直接试玩 Godot 游戏，在截图上圈出需要调整的地方，再回到同一个场景复测。

![Gamedev Studio 工作台和随附示例《星灯海岸》](docs/workbench.png)

## 快速开始

准备 Windows 10/11 x64、Node.js 24 和 Git。试玩建议使用 Godot 4.7.2。AI 功能依赖已登录的 [Codex CLI](https://github.com/openai/codex)，协议适配基于 CLI 0.162.1。可先体验本地项目管理、试玩和画面审查。

```powershell
git clone https://github.com/wxczy123/gamedev-studio.git
cd gamedev-studio
npm.cmd ci
npm.cmd start
```

也可在安装 Node.js 和 Git 后双击 [启动 Gamedev Studio.cmd](启动%20Gamedev%20Studio.cmd)。首次启动需要联网下载依赖。若自动查找失败，在左下角「设置」中选择 Godot 或 Codex 可执行文件。

## 体验一次从试玩到返修的流程

1. 点击「体验示例 · 星灯海岸」创建一份独立工程，或打开已有游戏。通过顶栏切换具体工程副本。
2. 在工作台点击「启动游戏」，点击画面后用方向键或 A、D 移动，收集三颗星光，在塔前按 E 点灯。顶栏也支持独立窗口试玩。
3. 点击「截图反馈」，在画面上单击或拖框，写下希望保留和修改的细节。停止试玩后，点「发送给 Codex」提交原图、标注及工程上下文。
4. 通过「查看交付」进入本轮工作台。核对场景、按键与验收目标后重新试玩，截图并使用「对比」查看前后效果。支持记录认可、部分认可或要求返修。正式合入需要独立决定。
5. 在「制作计划」中创建事项、按里程碑归组或收录已有工作。「版本变更」可查看 Git 差异和任务开始前的源码快照。历史交付启动的是当前磁盘上的场景。

## 本地数据与权限

- Studio 通过官方 App Server 的 stdio 接口使用本机 Codex 的登录、模型、权限和计费配置。可在右栏选择本机已有的技能和查看 MCP 状态。仓库只含通用接入代码。模型请求和第三方工具可能产生费用。
- 只打开可信工程。运行游戏、测试脚本或批准工具请求会在本机执行代码。发送反馈前请核对图片、附件和工作目录。
- 开发版资料默认在 `.lab/dev`，便携版资料在 `release/StudioData`。本地数据库、截图、日志、草稿、导出的 JSON 和快照可能包含路径和对话，备份时请与游戏工程一起妥善保存。
- 中央试玩使用 Windows 原生 Godot 窗口，切页时游戏仍在运行。Unity、Unreal 和 Web 目前支持工程识别及资料浏览。

## 开发与打包

```powershell
npm.cmd run check
npm.cmd test
node --import tsx scripts/bridge-check.ts
node --import tsx scripts/engine-smoke.ts
npm.cmd run smoke
npm.cmd run package
```

引擎和桌面回归需要本机 Godot。打包前关闭便携版。打包输出为 `release/Gamedev Studio`，运行时需保留整个程序目录。分发程序时请遵守 GPLv3 的对应源码提供要求。

[产品架构与试玩单协议](docs/architecture.md) · [示例说明](samples/Beacon/README.md) · [依赖与许可](docs/licenses.md)

## 许可

Copyright © 2026 wxczy123 and contributors. Gamedev Studio 采用 [GNU GPL 版本 3](LICENSE)（GPL-3.0-only）。第三方依赖沿用各自的许可。
