import { randomUUID } from 'node:crypto'
import { chatItem, clip, type WireItem, type WireTurn } from './messages'
import type { Answer, BridgeEvent, ChatItem, Prompt } from './types'
import type { AppServer, RequestId } from './transport'

interface ServerParams {
  threadId: string
  turnId: string
  itemId: string
  requestId: RequestId
  turn?: WireTurn
  item?: WireItem
  changes?: WireItem['changes']
  delta?: string
  message?: string
  diff?: string
  error?: { message: string }
  reason?: string
  command?: string
  kind?: string
  cwd?: string
  grantRoot?: string
  networkApprovalContext?: object
  additionalPermissions?: object
  permissions?: object
  availableDecisions?: unknown[]
  questions?: {
    id: string
    question: string
    isSecret?: boolean
    options?: { label: string; description: string }[]
  }[]
  plan?: { status: string; step: string }[]
  serverName?: string
  mode?: string
  requestedSchema?: { properties?: object }
}

type Waiting = {
  threadId: string
  turnId: string
  rpcId: RequestId
  prompt: Prompt
  result: (answer: Answer) => object
}

function approval(
  method: string,
  p: ServerParams,
  current?: ChatItem,
): Pick<Waiting, 'prompt' | 'result'> | undefined {
  const id = randomUUID()
  const detail = [
    p.reason,
    p.cwd,
    p.command,
    p.grantRoot,
    p.networkApprovalContext && JSON.stringify(p.networkApprovalContext),
    p.additionalPermissions && JSON.stringify(p.additionalPermissions),
    p.permissions && JSON.stringify(p.permissions),
  ]
    .filter(Boolean)
    .join('\n')
  switch (method) {
    case 'item/commandExecution/requestApproval':
    case 'item/fileChange/requestApproval':
      return {
        prompt: {
          id,
          title: method.includes('fileChange')
            ? '申请修改文件'
            : p.kind === 'writeStdin'
              ? '申请发送终端输入'
              : '申请执行命令',
          detail:
            [detail, current?.kind === 'file' && current.text].filter(Boolean).join('\n') ||
            '请核对当前文件差异',
          canAccept: !p.availableDecisions || p.availableDecisions.includes('accept'),
        },
        result: (a) => ({
          decision: a.accept
            ? 'accept'
            : !p.availableDecisions || p.availableDecisions.includes('decline')
              ? 'decline'
              : 'cancel',
        }),
      }
    case 'item/permissions/requestApproval':
      return {
        prompt: { id, title: '申请本轮额外权限', detail, canAccept: Boolean(p.permissions) },
        result: (a) => ({
          permissions: a.accept
            ? Object.fromEntries(
                Object.entries(p.permissions ?? {}).filter(([, value]) => value != null),
              )
            : {},
          scope: 'turn',
        }),
      }
    case 'item/tool/requestUserInput': {
      if (!p.questions?.length || p.questions.some((q) => q.isSecret)) return
      const questions = p.questions.map((q) => ({
        id: q.id,
        question: q.question,
        options: q.options?.map((o) => o.label) ?? [],
      }))
      return {
        prompt: { id, title: 'Codex 需要你的选择', detail: '', canAccept: true, questions },
        result: (a) => ({
          answers: a.accept
            ? Object.fromEntries(questions.map((q) => [q.id, { answers: [a.answers?.[q.id] ?? ''] }]))
            : {},
        }),
      }
    }
    case 'mcpServer/elicitation/request':
      // Accept only basic yes/no confirmations. Never evaluate URLs or relay secrets.
      return {
        prompt: {
          id,
          title: 'MCP · ' + p.serverName,
          detail: p.message ?? '请在原生客户端确认身份',
          canAccept: p.mode === 'form' && !Object.keys(p.requestedSchema?.properties ?? {}).length,
        },
        result: (a) => ({
          action: a.accept ? 'accept' : 'decline',
          content: a.accept ? {} : null,
          _meta: null,
        }),
      }
  }
}

export class EventRouter {
  private readonly partial = new Map<string, ChatItem>()
  private readonly waiting = new Map<string, Waiting>()
  constructor(private readonly emit: (event: BridgeEvent) => void) {}

  private resolve(id: string, request: Waiting) {
    this.waiting.delete(id)
    this.emit({ type: 'resolved', threadId: request.threadId, turnId: request.turnId, id })
  }

  answer(server: Pick<AppServer, 'reply'>, threadId: string, id: string, answer: Answer) {
    const req = this.waiting.get(id)
    if (!req || req.threadId !== threadId) throw new Error('此请求已结束或属于其他对话')
    if (answer.accept && !req.prompt.canAccept) throw new Error('请在原生客户端完成此操作')
    if (answer.accept && req.prompt.questions?.some((q) => !answer.answers?.[q.id]?.trim()))
      throw new Error('请填写所有问题')
    server.reply(req.rpcId, req.result(answer))
    this.resolve(id, req)
  }

  dispatch(server: Pick<AppServer, 'reply'>, method: string, raw: unknown, id?: RequestId) {
    const p = raw as ServerParams
    if (method === 'currentTime/read' && id != null) {
      server.reply(id, { currentTimeAt: Math.floor(Date.now() / 1000) })
      return
    }
    const threadId = p.threadId
    const turnId = p.turnId ?? p.turn?.id ?? ''
    const scope = { threadId, turnId }
    const key = threadId + ':' + turnId + ':' + (p.itemId ?? p.item?.id)
    if (id != null) {
      const request = threadId && approval(method, p, this.partial.get(key))
      if (!request) {
        server.reply(id)
        return
      }
      this.waiting.set(request.prompt.id, { ...scope, ...request, rpcId: id })
      this.emit({ type: 'prompt', ...scope, prompt: request.prompt })
      return
    }
    if (!threadId) return
    let item: ChatItem | undefined
    switch (method) {
      case 'serverRequest/resolved':
        for (const [token, req] of this.waiting) {
          if (req.threadId === threadId && req.rpcId === p.requestId) this.resolve(token, req)
        }
        return
      case 'turn/started':
      case 'turn/completed':
        if (!p.turn) return
        if (method === 'turn/completed') {
          for (const token of this.partial.keys()) {
            if (token.startsWith(threadId + ':' + turnId + ':')) this.partial.delete(token)
          }
          for (const [token, req] of this.waiting) {
            if (req.threadId === threadId && req.turnId === turnId) this.resolve(token, req)
          }
        }
        this.emit({ type: 'turn', ...scope, status: p.turn.status, error: p.turn.error?.message })
        return
      case 'turn/diff/updated':
        this.emit({ type: 'diff', ...scope, diff: clip(p.diff ?? '') })
        return
      case 'turn/plan/updated':
        item = {
          id: 'plan',
          turnId,
          kind: 'plan',
          text: (p.plan ?? []).map((s) => s.status + ' · ' + s.step).join('\n'),
        }
        break
      case 'error':
        item = { id: 'error', turnId, kind: 'notice', text: p.error?.message || 'Codex 服务出错' }
        break
      case 'item/started':
      case 'item/completed':
        if (p.item) item = chatItem(turnId, p.item)
        if (method === 'item/started' && item) this.partial.set(key, item)
        else this.partial.delete(key)
        break
      case 'item/fileChange/patchUpdated':
        item = chatItem(turnId, {
          id: p.itemId,
          type: 'fileChange',
          status: 'inProgress',
          changes: p.changes,
        })
        if (item) this.partial.set(key, item)
        break
      case 'item/plan/delta':
      case 'item/agentMessage/delta': {
        const previous = this.partial.get(key)
        item = {
          id: p.itemId,
          turnId,
          kind: method === 'item/plan/delta' ? 'plan' : 'assistant',
          text: (previous?.text ?? '') + (p.delta ?? ''),
        }
        this.partial.set(key, item)
        break
      }
      case 'item/commandExecution/outputDelta':
      case 'item/fileChange/outputDelta':
      case 'item/mcpToolCall/progress': {
        const previous = this.partial.get(key)
        if (!previous) return
        item = { ...previous, detail: clip((previous.detail ?? '') + (p.delta ?? p.message ?? '')) }
        this.partial.set(key, item)
        break
      }
    }
    if (item) this.emit({ type: 'item', ...scope, item })
  }

  clear() {
    this.partial.clear()
    this.waiting.clear()
  }
}
