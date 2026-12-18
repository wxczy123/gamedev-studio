import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, isAbsolute, join } from 'node:path'
import { createInterface } from 'node:readline'

export type RequestId = number | string
interface Pending {
  resolve: (value: unknown) => void
  reject: (error: Error) => void
  timer: NodeJS.Timeout
}

function cliPath(custom?: string): string {
  if (custom) {
    if (
      !isAbsolute(custom) ||
      !existsSync(custom) ||
      (process.platform === 'win32' && !/\.exe$/i.test(custom))
    ) {
      throw new Error('请指定本机 codex.exe 的完整路径')
    }
    return custom
  }
  if (process.platform !== 'win32') return 'codex'
  // npm distributes a native binary behind a .cmd shim. Avoid evaluating the shim or any shell text.
  const arch = process.arch === 'arm64' ? 'aarch64' : 'x86_64'
  const target = arch + '-pc-windows-msvc'
  const dirs = (process.env.PATH ?? '').split(delimiter).filter(isAbsolute)
  if (process.env.APPDATA) dirs.unshift(join(process.env.APPDATA, 'npm'))
  for (const dir of dirs) {
    const scope = join(dir, 'node_modules', '@openai')
    const platform = 'codex-win32-' + process.arch
    const variants = [
      join(scope, 'codex/node_modules/@openai', platform),
      join(scope, platform),
      join(scope, 'codex'),
    ]
    for (const base of variants) {
      for (const bin of ['bin', 'codex']) {
        const file = join(base, 'vendor', target, bin, 'codex.exe')
        if (existsSync(file)) return file
      }
    }
    const file = join(dir, 'codex.exe')
    if (existsSync(file)) return file
  }
  throw new Error('未找到本机 Codex CLI，请检查 PATH 或指定 codex.exe')
}

export class AppServer {
  private readonly child: ChildProcessWithoutNullStreams
  private readonly pending = new Map<number, Pending>()
  private sequence = 0
  private closed = false
  constructor(
    exe: string | undefined,
    private readonly receive: (method: string, params: unknown, id?: RequestId) => void,
    private readonly disconnected: (error: Error) => void,
  ) {
    const env = { ...process.env }
    // A Studio launched by a Codex shell must not claim that client's session or IPC channel.
    for (const key of [
      'CODEX_THREAD_ID',
      'CODEX_SESSION_ID',
      'CODEX_TOOL_CALL_ID',
      'CODEX_APP_TOOLS_PIPE_PATH',
      'CODEX_INTERNAL_ORIGINATOR_OVERRIDE',
      'ELECTRON_RUN_AS_NODE',
    ])
      delete env[key]
    this.child = spawn(cliPath(exe), ['app-server'], { cwd: homedir(), env, windowsHide: true })
    this.child.once('error', (error) => this.close(error))
    this.child.once('exit', (code) => this.close(new Error('Codex App Server 已退出，退出码 ' + code)))
    this.child.stdin.on('error', (error) => this.close(error))
    this.child.stderr.resume() // Diagnostics can contain configuration values.
    const lines = createInterface({ input: this.child.stdout, crlfDelay: Infinity })
    lines.on('error', (error) => this.close(error))
    lines.on('line', (line) => this.parse(line))
  }

  async initialize(): Promise<string> {
    const result = await this.request<{ userAgent: string }>('initialize', {
      clientInfo: { name: 'gamedev_studio', title: 'Gamedev Studio', version: '0.2.0' },
      capabilities: { experimentalApi: true, requestAttestation: false },
    })
    this.write({ method: 'initialized', params: {} })
    return result.userAgent.match(/\/([\d.]+)/)?.[1] ?? result.userAgent
  }

  private parse(line: string) {
    if (this.closed || !line.trim()) return
    let data
    try {
      data = JSON.parse(line)
    } catch {
      this.close(new Error('Codex 输出无法解析，请检查 CLI 版本'))
      return
    }
    if (data?.method) {
      this.receive(data.method, data.params ?? {}, data.id)
      return
    }
    const entry = this.pending.get(data?.id)
    if (!entry) return // Includes late replies after an RPC timeout.
    clearTimeout(entry.timer)
    this.pending.delete(data.id)
    if (data.error) entry.reject(new Error(data.error.message || 'Codex 请求失败'))
    else entry.resolve(data.result)
  }

  request<T>(method: string, params: object, timeout = 60000): Promise<T> {
    if (this.closed) return Promise.reject(new Error('Codex 已断开，请重新连接'))
    const id = ++this.sequence
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error(method + ' 超时，状态待核对。请先查看对话和文件变化。'))
      }, timeout)
      this.pending.set(id, { resolve: (value) => resolve(value as T), reject, timer })
      try {
        this.write({ id, method, params })
      } catch (error) {
        clearTimeout(timer)
        this.pending.delete(id)
        reject(error)
      }
    })
  }

  reply(id: RequestId, result?: object) {
    this.write(
      result ? { id, result } : { id, error: { code: -32601, message: 'Unsupported client request' } },
    )
  }

  private write(body: object) {
    if (this.closed) throw new Error('Codex 服务已断开')
    this.child.stdin.write(JSON.stringify(body) + '\n')
  }

  close(error?: Error) {
    if (this.closed) return
    this.closed = true
    for (const entry of this.pending.values()) {
      clearTimeout(entry.timer)
      entry.reject(error ?? new Error('Codex 服务已关闭'))
    }
    this.pending.clear()
    this.child.stdin.end()
    const timer = setTimeout(() => {
      if (this.child.exitCode === null) this.child.kill()
    }, 4000)
    timer.unref()
    if (error) this.disconnected(error)
  }
}
