import { app, BrowserWindow, ipcMain, dialog, session } from 'electron'
import { join, resolve, dirname } from 'node:path'
import { mkdirSync } from 'node:fs'
import { Store } from './store'
import { Production } from './production'
import { Collaboration } from './collaboration'
import { commands } from './api'
import type { Notice } from '../shared'

const home = app.isPackaged
  ? resolve(dirname(app.getPath('exe')), '../StudioData')
  : resolve(process.env.STUDIO_PROFILE || '.lab/dev')
mkdirSync(home, { recursive: true })
app.setPath('userData', home)
if (!app.requestSingleInstanceLock()) app.quit()
else
  app
    .whenReady()
    .then(() => {
      const store = new Store(home)
      const size = store.get('size', { width: 1480, height: 940, max: false })
      const win = new BrowserWindow({
        width: size.width,
        height: size.height,
        minHeight: 620,
        minWidth: 960,
        show: false,
        title: 'Gamedev Studio',
        frame: false,
        backgroundColor: '#16181c',
        icon: join(app.getAppPath(), 'assets/icon.png'),
        webPreferences: {
          preload: join(__dirname, 'preload.cjs'),
          nodeIntegration: false,
          contextIsolation: true,
          sandbox: true,
        },
      })
      win.removeMenu()
      win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
      win.webContents.on('will-navigate', (e) => e.preventDefault())
      session.defaultSession.setPermissionRequestHandler((_w, _p, cb) => cb(false))
      app.on('second-instance', () => {
        if (win.isMinimized()) win.restore()
        win.focus()
      })
      const queue = new Map<string, Notice>()
      let flush: NodeJS.Timeout | undefined
      let quitting = false
      function notify(event: Notice) {
        if (quitting) return
        queue.set(event.id + event.type, event)
        flush ??= setTimeout(() => {
          if (!win.isDestroyed())
            for (const value of queue.values()) win.webContents.send('update', value)
          queue.clear()
          flush = undefined
        }, 65)
      }
      const prod = new Production(store, notify, join(app.getAppPath(), 'samples/Beacon'), win)
      const ai = new Collaboration(store, notify, prod)
      const api = commands(win, store, prod, ai, notify)
      ipcMain.handle('studio', async (event, key: string, params: unknown) => {
        try {
          if (event.senderFrame !== win.webContents.mainFrame || !Object.hasOwn(api, key))
            throw Error('无效请求。')
          const value = await api[key as keyof typeof api](params as never)
          return { ok: true, value }
        } catch (e) {
          return { ok: false, message: e instanceof Error ? e.message : String(e) }
        }
      })
      win.on('close', (e) => {
        if (quitting) return
        if (
          ai.alerts().length &&
          dialog.showMessageBoxSync(win, {
            type: 'question',
            message: 'Codex 正在工作，退出后需要核对中断的任务。',
            buttons: ['继续工作', '退出'],
            defaultId: 0,
            cancelId: 0,
          }) === 0
        ) {
          e.preventDefault()
          return
        }
        const { width, height } = win.getNormalBounds()
        store.set('size', { width, height, max: win.isMaximized() })
        quitting = true
        prod.close()
        ai.close()
      })
      win.once('ready-to-show', () => {
        if (size.max) win.maximize()
        win.show()
      })
      win.loadFile(join(__dirname, 'index.html'))
    })
    .catch((e) => {
      dialog.showErrorBox('Gamedev Studio', String(e))
      app.quit()
    })
app.on('window-all-closed', () => app.quit())
