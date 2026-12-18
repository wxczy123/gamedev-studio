import { execFile } from 'node:child_process'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { writeFile } from 'node:fs/promises'

// Use the client surface of this process only. Screen cropping would include other windows.
// Inputs go through the environment, outside PowerShell source.
const captureScript = String.raw`
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class NativeWindow {
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
  [DllImport("user32.dll")] public static extern bool GetClientRect(IntPtr hwnd, out System.Drawing.Rectangle bounds);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hwnd);
  [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr hwnd, IntPtr hdc, uint flags);
}
'@ -ReferencedAssemblies System.Drawing
[void][NativeWindow]::SetProcessDPIAware()
$game = Get-Process -Id $env:STUDIO_GAME_PID
$hwnd = if ($env:STUDIO_GAME_HWND) { [IntPtr][long]$env:STUDIO_GAME_HWND } else { $game.MainWindowHandle }
if ($hwnd -eq [IntPtr]::Zero -or [NativeWindow]::IsIconic($hwnd)) { exit 2 }
[uint32]$owner = 0
[void][NativeWindow]::GetWindowThreadProcessId($hwnd, [ref]$owner)
if ($owner -ne $game.Id -or $game.HasExited) { exit 3 }
$rect = New-Object System.Drawing.Rectangle
if (![NativeWindow]::GetClientRect($hwnd, [ref]$rect)) { exit 4 }
if ($rect.Width -lt 1 -or $rect.Height -lt 1) { exit 4 }
$image = New-Object Drawing.Bitmap($rect.Width,$rect.Height, [Drawing.Imaging.PixelFormat]::Format24bppRgb)
$graphics = [Drawing.Graphics]::FromImage($image)
$dc = $graphics.GetHdc()
try {
  if (![NativeWindow]::PrintWindow($hwnd, $dc, 3)) { exit 5 }
} finally {
  $graphics.ReleaseHdc($dc)
  $graphics.Dispose()
}
$stream = [Console]::OpenStandardOutput()
$image.Save($stream, [Drawing.Imaging.ImageFormat]::Png)
$image.Dispose()
`

export async function captureWindow(
  pid: number,
  target: string,
  isStillOwned: () => boolean,
  handle?: number,
) {
  const powershell = join(
    process.env.SystemRoot ?? 'C:\\Windows',
    'System32/WindowsPowerShell/v1.0/powershell.exe',
  )
  const { stdout } = await promisify(execFile)(
    powershell,
    [
      '-NoLogo',
      '-NoProfile',
      '-NonInteractive',
      '-EncodedCommand',
      Buffer.from(captureScript, 'utf16le').toString('base64'),
    ],
    {
      env: {
        ...process.env,
        STUDIO_GAME_PID: String(pid),
        STUDIO_GAME_HWND: handle ? String(handle) : '',
      },
      windowsHide: true,
      timeout: 12000,
      maxBuffer: 64 * 1024 * 1024,
      encoding: 'buffer',
    },
  ).catch((error: NodeJS.ErrnoException) => {
    throw new Error(
      '无法读取试玩窗口，请还原窗口并等待画面出现后重试 (' + (error.code ?? 'timeout') + ')',
    )
  })
  if (!isStillOwned()) throw new Error('试玩已经退出，请重新启动')
  if (stdout.length < 32 || stdout.readUInt32BE(0) !== 0x89504e47) throw new Error('未取得有效的截图')
  await writeFile(target, stdout, { flag: 'wx' })
}
