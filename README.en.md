# Gamedev Studio

[简体中文](README.md) · **English**

Gamedev Studio is a local Windows workspace for solo game developers. Work with Codex in a specific project, play the game in Godot, mark up a screenshot, and replay the same scene to check the changes.

![The Gamedev Studio workspace with the included Starfall Coast demo](docs/workbench.png)

The desktop interface is currently in Simplified Chinese. This guide includes the Chinese labels so you can find the controls.

## Quick start

Install Git and Node.js 24 on Windows 10 or 11 (x64). For playtesting, we recommend Godot 4.7.2. AI features require a signed-in [Codex CLI](https://github.com/openai/codex). The App Server integration targets CLI 0.162.1. You can explore projects, playtest, and review screenshots before connecting Codex.

```powershell
git clone https://github.com/wxczy123/gamedev-studio.git
cd gamedev-studio
npm.cmd ci
npm.cmd start
```

You can also double-click [启动 Gamedev Studio.cmd](启动%20Gamedev%20Studio.cmd) in the cloned directory after installing Git and Node.js. The first launch needs internet access to download dependencies. If Studio cannot locate Godot or Codex, open **Settings (设置)** in the lower left and select the executable.

## Try a playtest and revision

1. Choose **体验示例 · 星灯海岸** to create a separate copy of the [Starfall Coast demo](samples/Beacon/README.md), or open an existing project. Use the top bar to switch between copies of a project.
2. Click **启动游戏** in the workspace, then click the game to focus it. Move with the arrow keys or A and D. Collect all three stars and press E at the lighthouse to light it. **独立试玩** opens the game in a separate window.
3. Click **截图反馈** to capture the game. Click a point or drag a rectangle, then describe what to keep and what to change. Stop the game and select **发送给 Codex** to send the original screenshot, annotations, and project context.
4. Click **查看交付** to see the scene, controls, and acceptance criteria. Play again, capture a new screenshot, and use **对比** to compare the two images. Record approval, partial approval, or a request for another revision. Merging changes is a separate decision.
5. Open **制作计划** to create tasks, group them by milestone, or turn past work into tasks. **版本变更** shows Git diffs and source snapshots from before a task. Launching a previous delivery runs the scene from the files currently on disk.

## Data and permissions

- Studio connects to the official Codex App Server over stdio and uses your local Codex authentication, model, permission, and billing settings. The right panel lists locally installed skills and MCP status. No skills are bundled. Model requests and external tools may incur charges.
- Open trusted projects only. Games, test scripts, and approved tool requests can run code on your computer. Review images, attachments, and the working directory before sending feedback.
- Development builds keep data in `.lab/dev` by default. Portable builds use `release/StudioData`. Databases, screenshots, logs, drafts, exported JSON, and snapshots may contain local paths and conversations. Store backups securely alongside your game projects.
- The embedded player uses a native Godot window on Windows. Switching tabs leaves the game running. Studio also detects Unity, Unreal, and web projects and lets you browse their files.

## Development and packaging

```powershell
npm.cmd run check
npm.cmd test
node --import tsx scripts/bridge-check.ts
node --import tsx scripts/engine-smoke.ts
npm.cmd run smoke
npm.cmd run package
```

The engine and desktop smoke tests require Godot. Close the portable app before packaging. The build goes into `release/Gamedev Studio`. Keep the entire application directory together. When distributing binaries, follow GPLv3’s requirements for providing the corresponding source.

[Architecture and playtest delivery format](docs/architecture.md) · [Demo guide](samples/Beacon/README.md) · [Third-party licenses](docs/licenses.md) (in Chinese)

## License

Copyright © 2026 wxczy123 and contributors. Gamedev Studio is licensed under the [GNU General Public License, version 3](LICENSE) (GPL-3.0-only). Third-party dependencies retain their respective licenses.
