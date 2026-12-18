import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { writeFile } from 'node:fs/promises'
import { CodexBridge } from '../bridge'
import type { BridgeEvent, ThreadView, Capabilities, Prompt, TurnInput, Answer } from '../bridge/types'
import type { Notice, Job, Prefs, Review } from '../shared'
import { Store, canonical, equal } from './store'
import { checkpoint, inside } from './version'
import { gather } from '../artifacts'
import { selectedSkill } from '../shared'
import type { Production } from './production'
import { deliveryInstructions } from './delivery'

export const guidance = {
  引导制作:
    '用通俗语言引导新手，建议一个可观察的下一步，只问会改变结果的问题。新项目方向未定时先讨论玩法。',
  阶段审查: '按当前里程碑审查。给出证据、风险和下一步，完成明确委托的阶段后等制作人判断。',
  自主制作: '自主推进本次委托并实际验证，交付可试玩或可审查的结果，保留关键决策给制作人。',
  自由开发: '直接按本次要求工作，不强制套用阶段或规划。',
}
interface Active {
  job: Job
  cwd: string
  prompts: Prompt[]
}
export class Collaboration {
  private bridge: CodexBridge
  private active = new Map<string, Active>()
  private views = new Map<string, ThreadView>()
  private capabilities = new Map<string, Capabilities>()
  private attached = new Set<string>()
  constructor(
    private store: Store,
    private notify: (n: Notice) => void,
    private production?: Pick<Production, 'target' | 'collect'>,
  ) {
    this.bridge = this.create()
  }
  private create() {
    return new CodexBridge((e) => this.event(e), this.store.get('cli', '') || undefined)
  }
  busy(id: string) {
    return this.active.has(id)
  }
  prompts(id: string) {
    return this.active.get(id)?.prompts ?? []
  }
  alerts() {
    return [...this.active].map(([id, a]) => ({
      id,
      label: a.prompts.length ? '等待答复' : 'Codex 工作中',
    }))
  }
  restart() {
    if (this.active.size) throw Error('有任务正在执行，请在任务结束后重连。')
    this.bridge.dispose()
    this.attached.clear()
    this.capabilities.clear()
    this.bridge = this.create()
  }
  close() {
    this.bridge.dispose()
  }
  private event(e: BridgeEvent) {
    if (e.type === 'offline') {
      this.attached.clear()
      this.capabilities.clear()
      for (const [id, a] of this.active) {
        a.job.status = 'unknown'
        a.job.error = e.error
        this.store.save(id)
        this.notify({ id, type: 'state' })
      }
      this.active.clear()
      this.notify({ id: '', type: 'offline', message: e.error })
      return
    }
    const match = [...this.active].find(([, a]) => a.job.thread === e.threadId)
    if (!match) {
      if (e.type === 'prompt') this.bridge.answer(e.threadId, e.prompt.id, { accept: false })
      return
    }
    const [id, active] = match
    const { job } = active
    if (job.turn && e.turnId && job.turn !== e.turnId) {
      if (e.type === 'prompt') this.bridge.answer(e.threadId, e.prompt.id, { accept: false })
      return
    }
    const view = this.views.get(e.threadId)
    if (e.type === 'item' && view) {
      const idx = view.items.findIndex((i) => i.id === e.item.id && i.turnId === e.item.turnId)
      if (idx < 0) view.items.push(e.item)
      else view.items[idx] = e.item
      if (
        e.item.kind === 'plan' ||
        e.item.kind === 'file' ||
        (e.item.kind === 'command' && e.item.exitCode != null)
      ) {
        job.evidence = gather(view.items.filter((i) => i.turnId === e.item.turnId))
        this.notify({ id, type: 'state' })
      }
      this.notify({ id, type: 'chat' })
      return
    }
    if (e.type === 'diff') job.diff = e.diff.slice(0, 400000)
    if (e.type === 'prompt') active.prompts.push(e.prompt)
    if (e.type === 'resolved') active.prompts = active.prompts.filter((p) => p.id !== e.id)
    if (e.type === 'turn') {
      job.turn = e.turnId
      job.status = e.status
      job.error = e.error
      if (view) view.lastTurn = { id: e.turnId, status: e.status, error: e.error }
      if (e.status !== 'inProgress') {
        this.active.delete(id)
        job.summary = view?.items
          .findLast((i) => i.turnId === job.turn && i.kind === 'assistant')
          ?.text.slice(-64000)
        if (view) job.evidence = gather(view.items.filter((i) => i.turnId === job.turn))
        if (job.status === 'completed') {
          this.store.data(id).prefs.focusJob = job.id
          void this.production?.collect(id, job).catch(() => this.notify({ id, type: 'files' }))
        }
        this.notify({ id, type: 'files' })
      }
    }
    this.store.save(id)
    this.notify({ id, type: 'state' })
  }
  async connect(id: string) {
    const { cwd } = this.store.workspace(id)
    const info = await this.bridge.capabilities(cwd)
    this.capabilities.set(id, info)
    return info
  }
  async list(id: string) {
    return this.bridge.list(this.store.workspace(id).cwd)
  }
  async history(id: string, thread: string, refresh = false) {
    const { cwd } = this.store.workspace(id)
    if (!thread) return null
    const old = this.views.get(thread)
    if (old && old.cwd.toLowerCase() === cwd.toLowerCase() && (!refresh || this.busy(id))) return old
    const view = await this.bridge.read(cwd, thread)
    if (!this.busy(id)) {
      this.views.set(thread, view)
      const data = this.store.data(id)
      let changed = false
      for (const job of data.jobs.filter((j) => j.thread === thread && j.turn && !j.evidence)) {
        const items = view.items.filter((i) => i.turnId === job.turn)
        if (!items.length) continue
        job.evidence = gather(items)
        job.summary = items.findLast((i) => i.kind === 'assistant')?.text.slice(-64000) ?? job.summary
        changed = true
      }
      if (changed) {
        this.store.save(id)
        this.notify({ id, type: 'data' })
      }
      const j = this.store.data(id).jobs.find((j) => j.thread === thread && j.status === 'unknown')
      if (j && view.lastTurn && j.turn === view.lastTurn.id && view.lastTurn.status !== 'inProgress') {
        j.status = view.lastTurn.status
        j.error = view.lastTurn.error
        if (j.status === 'completed') {
          const items = view.items.filter((i) => i.turnId === j.turn)
          j.evidence = gather(items)
          j.summary = items.findLast((i) => i.kind === 'assistant')?.text.slice(-64000)
          await this.production?.collect(id, j)
        }
        this.store.save(id)
        this.notify({ id, type: 'files' })
      }
    }
    return this.views.get(thread) ?? view
  }
  async choose(id: string, thread: string, fork: boolean) {
    const ws = this.store.workspace(id)
    if (this.busy(id)) throw Error('请先结束当前任务。')
    const d = this.store.data(id)
    let view: ThreadView | undefined
    if (thread) {
      view = fork ? await this.bridge.fork(ws.cwd, thread) : await this.bridge.read(ws.cwd, thread)
      if (this.busy(id)) throw Error('当前已有新任务。')
      if (fork) this.attached.add(view.id)
      this.views.set(view.id, view)
      const { items, lastTurn, ...meta } = view
      d.threads = [meta, ...d.threads.filter((t) => t.id !== meta.id)]
    }
    d.prefs.thread = view?.id ?? ''
    d.prefs.focusJob = d.jobs.find((j) => j.thread === view?.id)?.id ?? ''
    if (thread) d.prefs.task = d.tasks.find((t) => t.thread === thread)?.id ?? ''
    this.store.save(id)
    this.notify({ id, type: 'data' })
  }
  private async input(
    id: string,
    p: Prefs,
    text: string,
    review?: Review,
    overlay?: string,
  ): Promise<TurnInput> {
    const { cwd } = this.store.workspace(id)
    const d = this.store.data(id)
    const task = d.tasks.find((t) => t.id === p.task)
    const cap = this.capabilities.get(id)
    const skill = selectedSkill(p, cap?.skills)
    if (p.skill && !skill) throw Error('选择的技能当前不可用，请刷新或取消指定。')
    const context = [
      '[Gamedev Studio]',
      guidance[p.mode],
      deliveryInstructions(this.production?.target(id)),
      '本轮仅操作工程 ' +
        cwd +
        '（' +
        p.edition +
        '），不要改动其他副本、全局配置或玩家存档。保留已有手改。实时编辑器写入前必须核实目标路径，无法核实时只使用本地文件和显式路径命令。不得擅自合入正式版或提交付费任务。中断后先核对已有结果。回复请用中文。',
      '当前手选入口 ' +
        (p.scene || '工程默认') +
        '。' +
        (task ? '事项 ' + task.title + ' ' + task.notes + ' 里程碑 ' + task.milestone : ''),
    ]
    const last = d.jobs.find(
      (j) =>
        j.thread === p.thread &&
        j.task === p.task &&
        j.delivery &&
        j.targetId === this.production?.target(id)?.id,
    )
    if (last?.delivery)
      context.push(
        '此对话上次交付的场景 ' +
          last.delivery.project +
          '/' +
          last.delivery.scene +
          '，验收目标 ' +
          last.delivery.goal,
      )
    const images: string[] = [],
      files: string[] = []
    if (review) {
      const shot = d.shots.find((s) => s.id === review.image)
      if (!shot) throw Error('原始截图不存在。')
      const run = d.plays.find((item) => item.id === shot.run)
      if (run?.target) context.push('实际试玩工程 ' + run.target + '，入口 ' + run.entry + '。')
      const original = d.tasks.find((t) => t.id === shot.task)
      if (original) context.push('原图所属事项 ' + original.title + '。')
      images.push(shot.file)
      if (overlay && review.marks.length) {
        const path = join(this.store.dir(id, 'marks'), randomUUID() + '.png')
        await writeFile(path, Buffer.from(overlay.split(',')[1], 'base64'))
        images.push(path)
      }
      const bounds = review.marks.map((m) =>
        [m.x * shot.width, m.y * shot.height, m.w * shot.width, m.h * shot.height].map(Math.round),
      )
      context.push(
        '附图为 ' +
          shot.name +
          ' 原图' +
          (images.length > 1 ? '及标注副本' : '') +
          '，尺寸 ' +
          shot.width +
          '×' +
          shot.height +
          '，版本 ' +
          shot.edition +
          ' ' +
          shot.revision +
          '，画面入口 ' +
          shot.entry +
          '，区域 [左,上,宽,高] 像素 ' +
          JSON.stringify(bounds) +
          '。',
      )
      const prev = d.decisions.find((dec) => dec.image === shot.id)
      if (prev) context.push('这张画面的上次审样记录 ' + prev.choice + ' ' + prev.text)
    } else for (const f of p.attachments) (/\.(png|jpe?g|webp)$/i.test(f) ? images : files).push(f)
    const model = p.model || cap?.model
    const effort =
      p.effort || (p.model ? cap?.models.find((m) => m.id === model)?.defaultEffort : cap?.effort)
    return { text: text + '\n\n' + context.join('\n'), images, files, skill, model, effort }
  }
  async send(id: string, text: string, review?: Review, overlay?: string) {
    const ws = this.store.workspace(id)
    const d = this.store.data(id)
    const p = structuredClone(d.prefs)
    if (review) {
      const shot = d.shots.find((s) => s.id === review.image)
      if (!shot) throw Error('原始截图不存在。')
      const source = d.jobs.find((j) => j.id === shot.job)
      const run = d.plays.find((r) => r.id === shot.run)
      if (run?.targetId && run.targetId !== this.production?.target(id)?.id)
        throw Error('截图对应的试玩工程已变化，请先核对原工程。')
      if (source?.thread && source.thread !== p.thread)
        throw Error('请在工作台选择这轮交付，回到相关对话再发送反馈。')
      if (shot.task && p.task !== shot.task) {
        const task = d.tasks.find((t) => t.id === shot.task)
        throw Error('请先在制作计划中继续「' + (task?.title ?? '截图所属事项') + '」，再发送这张图。')
      }
    }
    if (this.active.has(id)) {
      const { job } = this.active.get(id)!
      if (job.targetId && job.targetId !== this.production?.target(id)?.id)
        throw Error('目标工程有变化，请先核对原任务。')
      if (!job.turn || job.thread !== p.thread) throw Error('等待当前轮次开始。')
      const input = await this.input(id, p, text, review, overlay)
      await this.bridge.steer(job.thread, job.turn, input)
    } else {
      if ([...this.active.values()].some((a) => inside(a.cwd, ws.cwd) || inside(ws.cwd, a.cwd)))
        throw Error('关联工程中已有进行中的任务，请等它完成。')
      const job: Job = {
        id: randomUUID(),
        time: Date.now(),
        task: p.task,
        taskUpdated: d.tasks.find((t) => t.id === p.task)?.updated,
        targetId: this.production?.target(id)?.id,
        edition: p.edition,
        entry: p.scene || ws.mainScene || '默认',
        title: text.slice(0, 150),
        mode: p.mode,
        originTab: p.tab,
        thread: p.thread,
        turn: '',
        status: 'starting',
        revision: '',
        image: review?.image,
      }
      this.active.set(id, { job, cwd: ws.cwd, prompts: [] })
      d.prefs.focusJob = ''
      if (p.mode === '自主制作' && !review) d.prefs.tab = '工作台'
      d.jobs.unshift(job)
      this.store.save(id)
      this.notify({ id, type: 'state' })
      try {
        const input = await this.input(id, p, text, review, overlay)
        job.revision = await checkpoint(ws.cwd, this.store.dir(id, 'baselines', job.id))
        const view = p.thread
          ? this.attached.has(p.thread)
            ? this.views.get(p.thread)!
            : await this.bridge.resume(ws.cwd, p.thread)
          : await this.bridge.start(ws.cwd, p.model || undefined)
        if (view.lastTurn?.status === 'inProgress')
          throw Error('原轮次仍在执行，请先核对线程与磁盘状态。')
        if (this.active.get(id)?.job !== job) throw Error('连接已中断。')
        if (!equal(canonical(view.cwd), this.store.workspace(id).cwd)) throw Error('会话与工程不一致。')
        this.views.set(view.id, view)
        this.attached.add(view.id)
        job.thread = view.id
        d.prefs.thread = view.id
        const task = d.tasks.find((t) => t.id === p.task)
        if (task) task.thread = view.id
        d.threads = [
          {
            id: view.id,
            cwd: ws.cwd,
            title: d.threads.find((t) => t.id === view.id)?.title || text.slice(0, 45),
            updatedAt: Date.now(),
          },
          ...d.threads.filter((t) => t.id !== view.id),
        ]
        this.store.save(id)
        this.notify({ id, type: 'state' })
        job.turn = await this.bridge.send(view.id, input)
        if (job.status === 'starting') job.status = 'inProgress'
      } catch (e) {
        if (this.active.get(id)?.job === job) this.active.delete(id)
        if (job.thread) this.attached.delete(job.thread)
        job.status =
          job.turn || job.status === 'unknown' || /timeout|timed out|超时|仍在执行/i.test(String(e))
            ? 'unknown'
            : 'failed'
        job.error = String(e)
        this.store.save(id)
        this.notify({ id, type: 'state' })
        throw e
      }
    }
    if (!review && d.prefs.draft.trim() === text) {
      d.prefs.draft = ''
      d.prefs.attachments = d.prefs.attachments.filter((f) => !p.attachments.includes(f))
    }
    this.store.save(id)
    this.notify({ id, type: 'data' })
  }
  async stop(id: string) {
    const a = this.active.get(id)
    if (!a?.job.turn) throw Error('暂无可停止的轮次。')
    await this.bridge.interrupt(a.job.thread, a.job.turn)
  }
  answer(id: string, prompt: string, answer: Answer) {
    const active = this.active.get(id)
    if (!active?.prompts.some((p) => p.id === prompt)) throw Error('请求已失效。')
    this.bridge.answer(active.job.thread, prompt, answer)
  }
}
