import { realpathSync } from 'node:fs'
import { isAbsolute, normalize } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { AppServer } from './transport'
import { EventRouter } from './events'
import { discover, pages } from './catalog'
import { chatItem, encode, turnState, type WireTurn } from './messages'
import type { Answer, Bridge, BridgeEvent, ThreadInfo, ThreadView, TurnInput } from './types'

export type * from './types'

interface WireThread {
  id: string
  cwd: string
  name: string | null
  preview: string
  updatedAt: number
  model: string | null
  modelProvider: string
  reasoningEffort: string | null
  turns: WireTurn[]
}
interface OpenResponse {
  thread: WireThread
  model: string
  modelProvider: string
  reasoningEffort: string | null
  approvalPolicy: string | object
  sandbox: { type: string }
  cwd: string
}

function identity(cwd: string) {
  if (!isAbsolute(cwd)) throw new Error('Codex 工程必须使用绝对路径')
  const name = normalize(realpathSync.native(cwd))
  return process.platform === 'win32' ? name.toLowerCase() : name
}

function requireTarget(expected: string, actual: string) {
  if (identity(expected) !== identity(actual))
    throw new Error('Codex 对话与目标工程目录不一致，已停止操作')
}

function info(thread: WireThread): ThreadInfo {
  return {
    id: thread.id,
    cwd: thread.cwd,
    updatedAt: thread.updatedAt * 1000,
    title: thread.name || thread.preview?.trim().slice(0, 80) || '新对话',
    model: thread.model ?? undefined,
    provider: thread.modelProvider,
    effort: thread.reasoningEffort ?? undefined,
  }
}

function view(thread: WireThread, turns: WireTurn[]): ThreadView {
  const latest = turns.at(-1)
  return {
    ...info(thread),
    items: turns
      .flatMap((turn) => turn.items.map((item) => chatItem(turn.id, item)))
      .filter((item) => item !== undefined),
    lastTurn: latest && turnState(latest),
  }
}

type Client = { server: AppServer; version: string }
export class CodexBridge implements Bridge {
  private server?: AppServer
  private ready?: Promise<Client>
  private readonly events: EventRouter
  private readonly targets = new Map<string, string>()

  constructor(
    private readonly emit: (event: BridgeEvent) => void,
    private readonly exe?: string,
  ) {
    this.events = new EventRouter(emit)
  }

  private async connect(): Promise<Client> {
    if (!this.ready) {
      const server: AppServer = new AppServer(
        this.exe,
        (method, params, id) => this.events.dispatch(server, method, params, id),
        (error) => {
          if (this.server !== server) return
          this.dispose()
          this.emit({ type: 'offline', error: error.message })
        },
      )
      this.server = server
      this.ready = server
        .initialize()
        .then((version) => ({ server, version }))
        .catch((error) => {
          if (this.server === server) this.dispose()
          throw error
        })
    }
    return this.ready
  }

  async capabilities(cwd: string) {
    const { server, version } = await this.connect()
    const target = identity(cwd)
    const thread = [...this.targets].reverse().find(([, dir]) => dir === target)
    const inventory = await discover(server, version, cwd, thread?.[0])
    if (server !== this.server) throw new Error('能力发现期间连接已断开，请重新连接 Codex')
    return inventory
  }

  async list(cwd: string) {
    const { server } = await this.connect()
    const data = await pages<WireThread>(server, 'thread/list', {
      cwd,
      sortKey: 'updated_at',
      sourceKinds: ['appServer', 'cli', 'vscode', 'exec'],
    })
    const target = identity(cwd)
    return data.filter((t) => identity(t.cwd) === target).map(info)
  }

  private async checkedThread(server: AppServer, cwd: string, threadId: string) {
    const { thread } = await server.request<{ thread: WireThread }>('thread/read', { threadId })
    requireTarget(cwd, thread.cwd)
    return thread
  }

  private async history(server: AppServer, thread: WireThread) {
    const turns = await pages<WireTurn>(
      server,
      'thread/turns/list',
      {
        threadId: thread.id,
        itemsView: 'full',
        sortDirection: 'desc',
      },
      100,
    )
    return view(thread, turns.reverse())
  }

  async read(cwd: string, threadId: string) {
    const { server } = await this.connect()
    const thread = await this.checkedThread(server, cwd, threadId)
    return this.history(server, thread)
  }

  private async open(
    cwd: string,
    action: 'start' | 'resume' | 'fork',
    threadId?: string,
    model?: string,
  ) {
    const { server } = await this.connect()
    const target = identity(cwd)
    if (threadId) await this.checkedThread(server, cwd, threadId)
    const response = await server.request<OpenResponse>('thread/' + action, {
      cwd,
      threadId,
      model: model || undefined,
      excludeTurns: threadId ? true : undefined,
      deferGoalContinuation: action === 'fork' ? true : undefined,
    })
    const { thread } = response
    requireTarget(target, response.cwd)
    requireTarget(target, thread.cwd)
    const result = action === 'start' ? view(thread, []) : await this.history(server, thread)
    if (server !== this.server) throw new Error('Codex 连接已改变，请重新打开对话')
    this.targets.set(thread.id, target)
    return {
      ...result,
      model: response.model,
      provider: response.modelProvider,
      effort: response.reasoningEffort ?? undefined,
      approval:
        typeof response.approvalPolicy === 'string'
          ? response.approvalPolicy
          : JSON.stringify(response.approvalPolicy),
      sandbox: response.sandbox?.type,
    }
  }

  start(cwd: string, model?: string) {
    return this.open(cwd, 'start', undefined, model)
  }

  resume(cwd: string, threadId: string) {
    return this.open(cwd, 'resume', threadId)
  }

  fork(cwd: string, threadId: string) {
    return this.open(cwd, 'fork', threadId)
  }

  private active(threadId: string) {
    if (!this.server || !this.targets.has(threadId)) throw new Error('请先恢复对应工程的 Codex 对话')
    return this.server
  }

  async send(threadId: string, input: TurnInput) {
    const server = this.active(threadId)
    const { turn } = await server.request<{ turn: WireTurn }>('turn/start', {
      threadId,
      input: encode(input),
      model: input.model || undefined,
      effort: input.effort || undefined,
    })
    return turn.id
  }

  async steer(threadId: string, turnId: string, input: TurnInput) {
    await this.active(threadId).request('turn/steer', {
      threadId,
      expectedTurnId: turnId,
      input: encode(input),
    })
  }

  async interrupt(threadId: string, turnId: string) {
    const server = this.active(threadId)
    // The server can acknowledge turn/start before admitting the turn. Only
    // retry this explicit rejection and always target the same turn.
    for (let attempt = 0; ; attempt++) {
      try {
        await server.request('turn/interrupt', { threadId, turnId })
        return
      } catch (error) {
        if (attempt >= 4 || !/no active turn to interrupt/i.test(String(error))) throw error
        await wait(150 * 2 ** attempt)
      }
    }
  }

  answer(threadId: string, id: string, answer: Answer) {
    this.events.answer(this.active(threadId), threadId, id, answer)
  }

  dispose() {
    this.targets.clear()
    this.events.clear()
    this.server?.close()
    this.server = undefined
    this.ready = undefined
  }
}
