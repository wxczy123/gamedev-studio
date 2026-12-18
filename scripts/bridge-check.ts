import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { EventRouter } from '../src/bridge/events'
import { CodexBridge, type BridgeEvent, type Prompt, type TurnStatus } from '../src/bridge'
import type { RequestId } from '../src/bridge/transport'

// Local protocol fixtures. No server is contacted and no permissions are granted.
function checkRouting() {
  const replies = new Map<RequestId, object | undefined>()
  const fixture = {
    reply: (id: RequestId, result?: object) => {
      replies.set(id, result)
    },
  }
  const events: BridgeEvent[] = []
  const prompts: Prompt[] = []
  const router = new EventRouter((event) => {
    events.push(event)
    if (event.type === 'prompt') prompts.push(event.prompt)
  })
  const scope = { threadId: 'A', turnId: 'X', itemId: 'N' }
  const approval = 'item/commandExecution/requestApproval'
  router.dispatch(fixture, approval, { ...scope, command: 'pwd' }, 7)
  const id = prompts[0].id
  assert.throws(() => router.answer(fixture, 'B', id, { accept: true }))
  assert.equal(replies.size, 0)
  router.answer(fixture, 'A', id, { accept: false })
  assert.deepEqual(replies.get(7), { decision: 'decline' })
  assert.throws(() => router.answer(fixture, 'A', id, { accept: true }))

  router.dispatch(
    fixture,
    'item/tool/requestUserInput',
    {
      ...scope,
      questions: [{ id: 'q', question: '哪一个？', options: [{ label: 'A' }] }],
    },
    'question',
  )
  router.answer(fixture, 'A', prompts[1].id, { accept: true, answers: { q: 'A' } })
  assert.deepEqual(replies.get('question'), { answers: { q: { answers: ['A'] } } })

  const permissions = { network: { enabled: true } }
  router.dispatch(fixture, 'item/permissions/requestApproval', { ...scope, permissions }, 8)
  router.answer(fixture, 'A', prompts[2].id, { accept: true })
  assert.deepEqual(replies.get(8), { permissions, scope: 'turn' })
  router.dispatch(fixture, 'item/fileChange/requestApproval', scope, 9)
  router.dispatch(fixture, 'serverRequest/resolved', { threadId: 'A', requestId: 9 })
  assert.throws(() => router.answer(fixture, 'A', prompts[3].id, { accept: true }))

  const delta = 'item/agentMessage/delta'
  router.dispatch(fixture, delta, { ...scope, delta: '甲' })
  router.dispatch(fixture, delta, { ...scope, threadId: 'B', delta: '乙' })
  router.dispatch(fixture, delta, { ...scope, delta: '丙' })
  const last = events.at(-1)
  assert(last?.type === 'item' && last.item.text === '甲丙')
  console.log('本地契约通过 · 请求归属、拒绝、答复、回收、交错增量')
}

function completion() {
  let finish!: (value: TurnStatus | Error) => void
  const promise = new Promise<TurnStatus | Error>((resolve) => {
    finish = resolve
  })
  return {
    finish,
    wait: async () => {
      const status = await promise
      if (status instanceof Error) throw status
      return status
    },
  }
}

async function verify(live: boolean) {
  const root = resolve('.lab')
  mkdirSync(root, { recursive: true })
  const cwd = mkdtempSync(join(root, 'bridge-check-'))
  let target = ''
  let done = completion()
  const receive = (event: BridgeEvent) => {
    if (event.type === 'offline') return done.finish(new Error(event.error))
    if (event.threadId !== target) return
    if (event.type === 'turn' && event.status !== 'inProgress') done.finish(event.status)
    if (event.type === 'prompt') done.finish(new Error('测试遇到交互请求，未自动授权'))
  }
  let bridge = new CodexBridge(receive)
  const timer = setTimeout(() => done.finish(new Error('未收到最终轮次状态，请核对原会话')), 180000)
  try {
    const cap = await bridge.capabilities(cwd)
    console.log('实际发现', cap.version, cap.auth, cap.provider, cap.model, cap.models.length, '个模型')
    console.log('本机可用技能', cap.skills.length)
    console.table(cap.mcp.map((m) => ({ name: m.name, status: m.status, tools: m.tools.length })))
    if (cap.warnings.length) console.warn(cap.warnings)
    if (!live) return
    writeFileSync(join(cwd, '输入.txt'), '独立验收样例 731')
    target = (await bridge.start(cwd)).id
    console.log('测试目录与对话', cwd, target)
    const turnId = await bridge.send(target, {
      text: '只用命令读取当前目录的 输入.txt，按原样返回文本。禁止写入、MCP、外部目录和子代理。',
    })
    await bridge.steer(target, turnId, { text: '请在文本最后加上【追加已接收】。' })
    assert.equal(await done.wait(), 'completed')
    bridge.dispose()
    bridge = new CodexBridge(receive)
    assert((await bridge.list(cwd)).some((t) => t.id === target))
    await assert.rejects(bridge.resume(root, target), /不一致/)
    const restored = await bridge.resume(cwd, target)
    assert(restored.items.some((i) => i.kind === 'command'))
    const answer = restored.items.findLast((i) => i.kind === 'assistant')
    assert.match(answer?.text ?? '', /731.*追加已接收/s)
    const branch = await bridge.fork(cwd, target)
    assert.notEqual(branch.id, target)
    target = branch.id
    done = completion()
    timer.refresh()
    const next = await bridge.send(target, {
      text: '停止测试，只需回复“收到”，禁止使用工具和操作文件。',
    })
    await bridge.interrupt(target, next)
    assert.equal(await done.wait(), 'interrupted')
    assert.equal((await bridge.read(cwd, target)).lastTurn?.status, 'interrupted')
    console.log('真实对话通过 · 命令、追加、重连、拒绝错误工程、分支、中断并重读')
  } finally {
    clearTimeout(timer)
    bridge.dispose()
  }
}
checkRouting()
if (process.argv.includes('--discover') || process.argv.includes('--live')) {
  verify(process.argv.includes('--live')).catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
}
