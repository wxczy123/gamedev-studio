# 星灯海岸

Gamedev Studio 随附的原创 Godot 4 样例。用 ← → 或 A、D 移动，碰到星光就会收集。先往左走到树下，再回头穿过木桥。集齐三颗后，在灯塔门口按 E 或空格点灯。按 R 重来。

- `coast.tscn` 从海边出发，走完整条路线。
- `lantern.tscn` 从塔门前开始，已集齐三颗星光，适合反复检查点灯反馈。
- `tests/smoke.gd` 用游戏自身的移动与按键处理逻辑检查两个入口、拾取、遗漏和重试。
- `art/` 保存可直接编辑的像素画；`coast.gd` 管理玩法和光效，`hud.gd` 负责目标与操作提示。进度只在本局内存中保存。

在 Studio 中导入此目录即可试玩。也可在工程目录运行以下 PowerShell 命令，将 Godot 路径换成本机位置。

```powershell
$godot = 'D:/Godot/4.7.2-stable/Godot_v4.7.2-stable_win64_console.exe'
& $godot --path $PWD
& $godot --path $PWD res://lantern.tscn
& $godot --path $PWD --headless --script res://tests/smoke.gd
& $godot --path $PWD -- --capture
```

最后一条命令使用原生窗口渲染固定首帧，覆盖当前样例的 `preview.png` 后退出。修改界面前先把原图加入 Studio 审样记录，再按同一路径重拍即可比较。

![主入口实际运行画面](preview.png)
