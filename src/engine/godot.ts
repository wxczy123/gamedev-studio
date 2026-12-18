import { spawn, type ChildProcess } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, lstatSync, readdirSync } from 'node:fs'
import { lstat, mkdir, realpath } from 'node:fs/promises'
import { basename, delimiter, isAbsolute, join, relative, resolve } from 'node:path'
import { captureWindow } from './capture'
import type { RunEvent, RunOptions } from './types'

function standardBinary(exe: string) {
  // Godot's _console wrapper creates another process. Hold the game's own process handle.
  return exe.replace(/_console\.exe$/i, '.exe')
}

export function findGodot(): string {
  const configured = process.env.GODOT_BIN || process.env.GODOT_PATH
  if (configured && isAbsolute(configured) && existsSync(standardBinary(configured))) {
    return standardBinary(configured)
  }
  for (const dir of (process.env.PATH ?? '').split(delimiter)) {
    if (!isAbsolute(dir)) continue
    const path = join(dir, 'godot.exe')
    if (existsSync(path)) return path
  }
  for (const base of [
    'D:\\Godot',
    'C:\\Godot',
    join(process.env.ProgramFiles || 'C:\\Program Files', 'Godot'),
  ]) {
    if (!existsSync(base)) continue
    try {
      const versions = readdirSync(base).filter((name) => /^4\./.test(name))
      versions.sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))
      for (const version of [...versions, '']) {
        const dir = join(base, version)
        if (!lstatSync(dir).isDirectory()) continue
        const name = readdirSync(dir).find((file) => /^godot(?:_v4\.[\w.-]+_win64)?\.exe$/i.test(file))
        if (name) return join(dir, name)
      }
    } catch {
      // An absent or unreadable optional install can be picked explicitly later.
    }
  }
  return ''
}

async function entryArgs(cwd: string, scene?: string, test?: string) {
  if (scene && test) throw new Error('请选择一个场景或一项测试')
  const target = scene || test
  if (!target) return []
  const parts = target.split('/')
  const allowedExtension = test ? /\.gd$/i : /\.(t?scn)$/i
  if (!allowedExtension.test(target) || parts.some((p) => !p || p.startsWith('.') || /[:\\]/.test(p))) {
    throw new Error('入口必须是当前工程中的场景或测试脚本')
  }
  let path = cwd
  for (const part of parts.slice(0, -1)) {
    path = join(path, part)
    if (!(await lstat(path)).isDirectory() || existsSync(join(path, 'project.godot'))) {
      throw new Error('入口所属工程不一致，请切换工程后重新选择')
    }
  }
  const file = join(cwd, target)
  if (!(await lstat(file)).isFile() || relative(file, await realpath(file))) {
    throw new Error('入口路径已经变更，请重新选择')
  }
  return test ? ['--headless', '--script', 'res://' + test] : ['--scene', 'res://' + scene]
}

interface Session {
  cwd: string
  child?: ChildProcess
  capture: boolean
  stopped: boolean
}

type Notify = (event: RunEvent) => void

function childEnv(storage: string): NodeJS.ProcessEnv {
  const env = { ...process.env }
  // Windows variable names are case-insensitive. Delete aliases before setting overrides.
  for (const key of Object.keys(env)) {
    if (
      /(?:^|_)(?:API_?KEY|ACCESS_KEY(?:_ID)?|SECRET(?:_ACCESS_KEY)?|TOKEN|PASSWORD|PRIVATE_KEY)$/i.test(
        key,
      )
    )
      delete env[key]
    if (/^(APPDATA|LOCALAPPDATA|TMP|TEMP|ELECTRON_RUN_AS_NODE)$/i.test(key)) delete env[key]
  }
  return {
    ...env,
    APPDATA: join(storage, 'roaming'),
    LOCALAPPDATA: join(storage, 'local'),
    TMP: join(storage, 'temp'),
    TEMP: join(storage, 'temp'),
  }
}

export class GodotRunner {
  private sessions = new Map<string, Session>()
  private closed = false

  async run(options: RunOptions, notify: Notify): Promise<void> {
    if (this.closed) throw new Error('工作站正在关闭')
    const cwd = resolve(options.cwd).toLowerCase()
    if (this.sessions.has(options.id) || [...this.sessions.values()].some((s) => s.cwd === cwd)) {
      throw new Error('该工程仍在运行，请先停止试玩或等待测试结束')
    }
    // Reserve the session synchronously so a stop during validation also takes effect.
    const session: Session = { cwd, capture: false, stopped: false }
    this.sessions.set(options.id, session)
    try {
      await this.launch(options, session, notify)
    } catch (error) {
      this.sessions.delete(options.id)
      throw error
    }
  }

  private async launch(options: RunOptions, session: Session, notify: Notify) {
    const { id, dataDir, scene, test } = options
    const [cwd, exe] = await Promise.all([realpath(options.cwd), realpath(standardBinary(options.exe))])
    if (relative(cwd, options.cwd) || !(await lstat(join(cwd, 'project.godot'))).isFile()) {
      throw new Error('工程位置已改变，请重新扫描')
    }
    if (!isAbsolute(options.exe) || !/^godot[\w.-]*\.exe$/i.test(basename(exe))) {
      throw new Error('请指定 Godot 4 的可执行文件')
    }
    const args = await entryArgs(cwd, scene, test)
    if (options.parent && !test) {
      args.push(
        '--wid',
        String(options.parent),
        '--position',
        '-30000,-30000',
        '--resolution',
        '960x540',
      )
    }
    const hash = createHash('sha256').update(cwd.toLowerCase()).digest('hex').slice(0, 24)
    const storage = resolve(dataDir, hash, test ? 'test' : 'play')
    const env = childEnv(storage)
    await Promise.all(
      ['roaming', 'local', 'temp', 'logs'].map((dir) => mkdir(join(storage, dir), { recursive: true })),
    )
    if (session.stopped) {
      this.sessions.delete(id)
      notify({ type: 'exit', status: 'stopped', code: null })
      return
    }

    const start = (importing: boolean) => {
      const log = join(storage, 'logs', randomUUID() + '.log')
      const flags = importing ? ['--headless', '--import'] : args
      const child = spawn(exe, ['--path', cwd, '--log-file', log, ...flags], {
        cwd,
        env,
        shell: false,
        windowsHide: importing || !!test,
        stdio: ['ignore', 'pipe', 'pipe'],
      })
      session.child = child
      session.capture = !test && !importing
      let failed = false
      const logText = (text: string) => notify({ type: 'log', text })
      child.once('spawn', () => {
        if (session.stopped) return
        notify({ type: 'started', pid: child.pid!, importing })
        logText((importing ? '首次导入资源 · ' : '启动 · ') + cwd + '\n' + log + '\n')
      })
      child.once('error', (error) => {
        failed = true
        logText(error.message + '\n')
      })
      for (const stream of [child.stdout, child.stderr]) {
        let previous = ''
        stream.setEncoding('utf8')
        stream.on('data', (text: string) => {
          const combined = previous + text
          if (/(?:^|\n)\s*(?:SCRIPT |FATAL )?ERROR:/i.test(combined)) failed = true
          previous = combined.slice(-32)
          logText(text)
        })
      }
      const timer =
        (test || importing) &&
        setTimeout(() => {
          failed = true
          logText('等待 Godot 退出超时，已停止本次执行。\n')
          child.kill()
        }, 300_000)
      child.once('close', (code) => {
        if (timer) clearTimeout(timer)
        if (code !== 0) failed = true
        if (importing && !failed && !session.stopped) {
          try {
            start(false)
            return
          } catch (error) {
            failed = true
            logText(String(error) + '\n')
          }
        }
        this.sessions.delete(id)
        const status = session.stopped ? 'stopped' : failed ? 'failed' : 'exited'
        notify({ type: 'exit', code, status })
      })
    }

    start(!existsSync(join(cwd, '.godot', 'global_script_class_cache.cfg')))
  }

  owns(id: string, pid: number) {
    const session = this.sessions.get(id)
    const child = session?.child
    return (
      !!session?.capture &&
      !session.stopped &&
      child?.pid === pid &&
      child.exitCode === null &&
      child.signalCode === null
    )
  }

  async capture(id: string, targetPng: string, handle?: number) {
    const session = this.sessions.get(id)
    const child = session?.child
    if (
      !session?.capture ||
      session.stopped ||
      !child?.pid ||
      child.exitCode !== null ||
      child.signalCode !== null
    ) {
      throw new Error('请先启动游戏并等待试玩窗口出现')
    }
    await captureWindow(
      child.pid,
      targetPng,
      () =>
        this.sessions.get(id)?.child === child &&
        !session.stopped &&
        child.exitCode === null &&
        child.signalCode === null,
      handle,
    )
  }

  stop(id: string) {
    const session = this.sessions.get(id)
    if (!session || session.stopped) return
    session.stopped = true
    session.child?.kill()
  }

  close() {
    this.closed = true
    for (const id of this.sessions.keys()) this.stop(id)
  }
}
