import type { BrowserWindow } from 'electron'
import koffi from 'koffi'
import type { Viewport } from '../shared'
import type { GodotRunner } from '../engine'

const user = koffi.load('user32.dll')
const find = user.func('uintptr_t __stdcall FindWindowExW(uintptr_t, uintptr_t, void *, void *)')
const parent = user.func('uintptr_t __stdcall GetParent(uintptr_t)')
const processId = user.func('uint32_t __stdcall GetWindowThreadProcessId(uintptr_t, _Out_ uint32_t *)')
const origin = user.func('int __stdcall ClientToScreen(uintptr_t, _Inout_ int32_t *)')
const client = user.func('int __stdcall GetClientRect(uintptr_t, _Out_ int32_t *)')
const visible = user.func('int __stdcall IsWindowVisible(uintptr_t)')
const show = user.func('int __stdcall ShowWindowAsync(uintptr_t, int)')
const position = user.func(
  'int __stdcall SetWindowPos(uintptr_t, uintptr_t, int, int, int, int, uint32_t)',
)

type Game = {
  id: string
  pid: number
  hwnd: number
  started: number
  bounds?: Viewport
  last?: string
  fail: () => void
}

// Godot --wid on Windows creates an owned top-level window. Only move a window
// when BOTH its owner HWND and our live child process match.
export class GameDock {
  readonly owner: number
  private games = new Map<string, Game>()
  private timer?: NodeJS.Timeout
  constructor(
    private win: BrowserWindow,
    private runner: GodotRunner,
    private active: (id: string) => boolean,
  ) {
    this.owner = win.getNativeWindowHandle().readUInt32LE()
    win.webContents.on('did-start-loading', () => {
      for (const game of this.games.values()) game.bounds = undefined
    })
  }
  watch(id: string, run: string, pid: number, fail: () => void) {
    this.games.set(run, { id, pid, hwnd: 0, started: Date.now(), fail })
    this.timer ??= setInterval(() => {
      for (const [key, game] of this.games) this.update(key, game)
    }, 40)
  }
  remove(run: string) {
    this.games.delete(run)
    if (!this.games.size) {
      clearInterval(this.timer)
      this.timer = undefined
    }
  }
  viewport(id: string, run: string, bounds?: Viewport) {
    const game = this.games.get(run)
    if (!game || game.id !== id) return
    game.bounds = bounds
    this.update(run, game)
  }
  private matches(hwnd: number, pid: number) {
    if (!hwnd || parent(hwnd) !== this.owner) return false
    const owner = [0]
    processId(hwnd, owner)
    return owner[0] === pid
  }
  handle(run: string) {
    const game = this.games.get(run)
    if (game && this.runner.owns(run, game.pid) && this.matches(game.hwnd, game.pid)) return game.hwnd
  }
  private update(run: string, game: Game) {
    if (this.win.isDestroyed() || !this.runner.owns(run, game.pid)) return this.remove(run)
    if (!this.matches(game.hwnd, game.pid)) {
      game.last = undefined
      let handle = 0
      for (let i = 0; i < 4096; i++) {
        handle = find(0, handle, null, null)
        if (!handle || this.matches(handle, game.pid)) break
      }
      if (!this.matches(handle, game.pid)) {
        if (Date.now() - game.started > 20000) {
          this.remove(run)
          game.fail()
        }
        return
      }
      game.hwnd = handle
    }
    const rect = game.bounds
    const hwnd = game.hwnd
    if (!rect || !this.active(game.id) || this.win.isMinimized() || !this.win.isVisible()) {
      if (visible(hwnd)) show(hwnd, 0)
      game.last = undefined
      return
    }
    const point = new Int32Array(2)
    if (!origin(this.owner, point)) return
    const size = new Int32Array(4)
    if (!client(this.owner, size)) return
    // Electron may round the Windows DPI value. Use the actual client-to-DIP ratio.
    const factor = (size[2] / this.win.getContentSize()[0]) * this.win.webContents.getZoomFactor()
    const x = point[0] + Math.round(rect.x * factor)
    const y = point[1] + Math.round(rect.y * factor)
    const w = Math.round(rect.width * factor)
    const h = Math.round(rect.height * factor)
    const key = [x, y, w, h].join(',')
    if (key !== game.last && position(hwnd, 0, x, y, w, h, 0x4014)) game.last = key
    if (!visible(hwnd)) show(hwnd, 8)
  }
}
