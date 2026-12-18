import { BrowserWindow, dialog, nativeImage, shell } from 'electron'
import { join, basename, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { readFile, writeFile, access } from 'node:fs/promises'
import { z } from 'zod'
import { Store } from './store'
import { Production } from './production'
import { Collaboration } from './collaboration'
import { decisions, editions, modes, phases, type Desk, type Notice } from '../shared'
import { status, diff, localFile, initGit, checkpoint, baselineFiles, compareBaseline } from './version'

const str = z.string().max(10000)
const uuid = z.uuid()
const scope = z.object({ id: uuid })
const baseline = scope.extend({ job: uuid })
const empty = z.object({})
const unit = z.number().min(0).max(1)
const mark = z.object({ x: unit, y: unit, w: unit, h: unit })
const draft = z.object({ marks: z.array(mark).max(200), text: str })
const review = draft.extend({ image: uuid })
const prefs = z
  .object({
    edition: z.enum(editions),
    focusJob: str,
    mode: z.enum(modes),
    scene: str,
    test: str,
    task: str,
    image: str,
    tab: str,
    model: str,
    effort: str,
    skill: str,
    draft: z.string().max(120000),
    feedback: z.record(uuid, draft),
    entries: z.array(z.object({ name: str, scene: str })),
  })
  .partial()
const projectName = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .regex(/^[^<>:"/\\|?*\x00-\x1F]+$/, '请输入有效目录名')
  .refine(
    (s) => !s.endsWith('.') && !/^(con|aux|prn|nul|com\d|lpt\d)(\.|$)/i.test(s),
    '请输入有效目录名',
  )
function op<T extends z.ZodType, V>(schema: T, fn: (p: z.output<T>) => V) {
  return (data: z.input<T>) => fn(schema.parse(data))
}
export function commands(
  window: BrowserWindow,
  store: Store,
  prod: Production,
  ai: Collaboration,
  notify: (n: Notice) => void,
) {
  const save = (id: string) => {
    store.save(id)
    notify({ id, type: 'data' })
  }
  function original(id: string, job: string) {
    if (!store.data(id).jobs.some((j) => j.id === job && j.revision)) throw Error('找不到已完成的快照。')
    return join(store.dir(id), 'baselines', job)
  }
  async function directory() {
    return (await dialog.showOpenDialog(window, { properties: ['openDirectory', 'createDirectory'] }))
      .filePaths[0]
  }
  const chooseFiles = async (extensions?: string[], multiple = false) =>
    (
      await dialog.showOpenDialog(window, {
        properties: multiple ? ['openFile', 'multiSelections'] : ['openFile'],
        filters: extensions ? [{ name: extensions.join(' / '), extensions }] : undefined,
      })
    ).filePaths
  return {
    hub: op(empty, () => ({ projects: store.projects, active: store.active, alerts: ai.alerts() })),
    window: op(z.object({ action: z.enum(['min', 'max', 'close']) }), ({ action }) => {
      if (action === 'close') window.close()
      if (action === 'min') window.minimize()
      if (action === 'max') window.isMaximized() ? window.unmaximize() : window.maximize()
    }),
    open: op(empty, async () => {
      const path = await directory()
      if (path) return prod.register(path)
    }),
    create: op(
      z.object({ template: z.enum(['godot', 'empty', 'sample']), git: z.boolean(), name: projectName }),
      async (p) => {
        const parent = p.template === 'sample' ? store.dir('examples') : await directory()
        if (parent) return prod.create(parent, p.name, p.template, p.git)
      },
    ),
    select: op(scope.extend({ project: uuid }), ({ project, id }) => store.select(project, id)),
    scan: op(z.object({ project: uuid }), async ({ project }) => {
      const p = store.projects.find((c) => c.id === project)
      if (!p) throw Error('找不到项目。')
      return prod.register(p.root, p.name)
    }),
    desk: op(
      scope.extend({ refresh: z.boolean().optional() }),
      async ({ id, refresh }): Promise<Desk> => {
        const { ws, contents, target, godotCount } = await prod.desk(id, refresh)
        return {
          ws,
          target,
          docked: store
            .data(id)
            .plays.find((play) => play.embedded && ['running', 'starting'].includes(play.status))?.id,
          godotCount,
          contents,
          ...store.data(id),
          busy: ai.busy(id),
          prompts: ai.prompts(id),
          engine: prod.engine(target?.id ?? id),
          cli: store.get('cli', ''),
        }
      },
    ),
    prefs: op(scope.extend({ patch: prefs }), ({ id, patch }) => {
      if (ai.busy(id) && ('task' in patch || 'edition' in patch || 'scene' in patch || 'mode' in patch))
        throw Error('当前任务的目标已锁定。')
      const data = store.data(id)
      if (patch.task && patch.task !== data.prefs.task) {
        const target = data.tasks.find((t) => t.id === patch.task)
        if (!target) throw Error('事项不存在。')
        data.prefs.thread = target.thread ?? ''
      }
      Object.assign(data.prefs, patch)
      store.save(id)
      if ('task' in patch) notify({ id, type: 'data' })
    }),
    task: op(
      scope.extend({
        task: z.object({
          id: str,
          title: str.trim().min(1),
          status: z.enum(phases),
          milestone: str,
          notes: str,
        }),
      }),
      ({ id, task }) => {
        const d = store.data(id)
        const prev = d.tasks.find((t) => t.id === task.id)
        const t = { ...prev, ...task, id: prev?.id || randomUUID(), updated: Date.now() }
        d.tasks = [t, ...d.tasks.filter((x) => x.id !== t.id)]
        if (!ai.busy(id) && !prev) {
          d.prefs.task = t.id
          d.prefs.thread = ''
          d.prefs.focusJob = ''
        }
        save(id)
      },
    ),
    git: op(scope, ({ id }) => status(store.workspace(id).cwd)),
    revision: op(scope, ({ id }) => checkpoint(store.workspace(prod.target(id)?.id ?? id).cwd)),
    organize: op(baseline, ({ id, job }) => {
      const data = store.data(id)
      const source = data.jobs.find((j) => j.id === job)
      if (ai.busy(id) || !source || source.task) throw Error('请先结束当前任务并选择未归组的工作。')
      const task = {
        id: randomUUID(),
        title: source.delivery?.title || source.title.slice(0, 70),
        notes: source.delivery?.goal ?? source.title,
        milestone: '',
        status: source.delivery ? ('待审查' as const) : ('进行中' as const),
        thread: source.thread,
        updated: Date.now(),
      }
      data.tasks.unshift(task)
      source.task = task.id
      for (const item of [...data.plays, ...data.shots]) if (item.job === job) item.task = task.id
      for (const choice of data.decisions)
        if (data.shots.some((s) => s.id === choice.image && s.job === job)) choice.task = task.id
      Object.assign(data.prefs, { task: task.id, thread: source.thread, focusJob: job, tab: '工作台' })
      save(id)
    }),
    init: op(scope, async ({ id }) => {
      const ws = store.workspace(id)
      if ((await status(ws.cwd)).root) throw Error('此目录已有 Git 仓库。')
      await initGit(ws.cwd)
    }),
    diff: op(scope.extend({ file: str }), ({ id, file }) => diff(store.workspace(id).cwd, file)),
    originals: op(baseline, ({ id, job }) => baselineFiles(original(id, job))),
    compare: op(baseline.extend({ file: str }), ({ id, job, file }) =>
      compareBaseline(store.workspace(id).cwd, original(id, job), file),
    ),
    recover: op(baseline.extend({ file: str }), async ({ id, job, file }) => {
      const src = await localFile(original(id, job), file)
      const { filePath } = await dialog.showSaveDialog(window, {
        title: '另存任务前文件 · 请选择新文件名',
        defaultPath: '恢复-' + basename(file),
      })
      if (!filePath) return
      try {
        await writeFile(filePath, await readFile(src), { flag: 'wx' })
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'EEXIST')
          throw Error('此文件已存在，请换一个文件名以保留原件。')
        throw e
      }
      shell.showItemInFolder(filePath)
    }),
    artifact: op(scope.extend({ file: str, turn: str.optional() }), ({ id, file, turn }) =>
      prod.openArtifact(id, file, turn),
    ),
    thumb: op(
      scope.extend({ file: str.optional(), image: uuid.optional() }),
      async ({ id, file, image }) => {
        const ws = store.workspace(id)
        const shot = store
          .data(id)
          .shots.find(
            (s) =>
              s.id === image ||
              (!!file && resolve(s.file).toLowerCase() === resolve(file).toLowerCase()),
          )
        const src =
          shot?.file ??
          (file && /\.(png|jpe?g|webp)$/i.test(file) ? await localFile(ws.cwd, file, 32e6) : '')
        if (!src) throw Error('图片不在当前工程中。')
        const img = nativeImage.createFromPath(src)
        if (img.isEmpty()) throw Error('读取图片失败。')
        return img.resize({ width: Math.min(330, img.getSize().width), quality: 'good' }).toDataURL()
      },
    ),
    document: op(scope.extend({ file: str }), async ({ id, file }) => {
      const ws = store.workspace(id)
      if (!(await prod.contents(ws)).docs.includes(file)) throw Error('文档已失效。')
      return readFile(await localFile(ws.cwd, file), 'utf8')
    }),
    reveal: op(
      scope.extend({ baseline: uuid.optional(), data: z.boolean().optional() }),
      async ({ id, baseline, data }) => {
        const path = baseline
          ? join(store.dir(id), 'baselines', baseline)
          : data
            ? store.dir(id)
            : store.workspace(id).cwd
        await access(path)
        const err = await shell.openPath(path)
        if (err) throw Error(err)
      },
    ),
    export: op(scope, async ({ id }) => {
      const ws = store.workspace(id)
      const { tasks, shots, decisions, prefs, jobs, plays, threads } = store.data(id)
      const path = join(store.dir(id, 'exports'), new Date().toISOString().replace(/:/g, '-') + '.json')
      await writeFile(
        path,
        JSON.stringify(
          {
            ws,
            tasks,
            decisions,
            shots,
            entries: prefs.entries,
            edition: prefs.edition,
            jobs,
            plays,
            threads,
          },
          null,
          2,
        ),
      )
      shell.showItemInFolder(path)
    }),
    configure: op(scope.extend({ tool: z.enum(['cli', 'godot']) }), async ({ id, tool }) => {
      const [file] = await chooseFiles(['exe'])
      if (!file) return
      if (tool === 'cli') {
        if (ai.alerts().length) throw Error('请先等待 Codex 任务结束。')
        store.set('cli', file)
        ai.restart()
      } else store.set('godot:' + (prod.target(id)?.id ?? id), file)
      notify({ id, type: 'data' })
      return file
    }),
    play: op(
      scope.extend({
        test: z.boolean(),
        target: uuid.optional(),
        script: str.optional(),
        embedded: z.boolean().optional(),
        job: uuid.optional(),
      }),
      (params) => prod.launch(params),
    ),
    viewport: op(
      scope.extend({
        run: uuid,
        bounds: z
          .object({
            x: z.number().nonnegative(),
            y: z.number().nonnegative(),
            width: z.number().positive(),
            height: z.number().positive(),
          })
          .optional(),
      }),
      ({ id, run, bounds }) => {
        if (bounds) {
          const [width, height] = window.getContentSize()
          const zoom = window.webContents.getZoomFactor()
          if (
            (bounds.x + bounds.width) * zoom > width + 2 ||
            (bounds.y + bounds.height) * zoom > height + 2
          )
            return prod.dock.viewport(id, run)
        }
        prod.dock.viewport(id, run, bounds)
      },
    ),
    stop: op(scope.extend({ run: uuid }), ({ id, run }) => prod.stop(id, run)),
    image: op(
      scope.extend({ file: str.optional(), run: uuid.optional() }),
      async ({ id, file, run }) => {
        if (run || file) return prod.addImage(id, file, run)
        const [src] = await chooseFiles(['png', 'jpg', 'jpeg', 'webp'])
        if (src) return prod.addImage(id, src, undefined, true)
      },
    ),
    src: op(scope.extend({ image: uuid }), async ({ id, image }) => {
      const shot = store.data(id).shots.find((s) => s.id === image)
      if (!shot) throw Error('截图不存在。')
      const img = nativeImage.createFromPath(shot.file)
      if (img.isEmpty()) throw Error('本地截图缺失。')
      return img.toDataURL()
    }),
    decide: op(scope.extend({ choice: z.enum(decisions), review }), ({ id, choice, review }) => {
      const d = store.data(id)
      const shot = d.shots.find((s) => s.id === review.image)
      if (!shot) throw Error('未找到原图。')
      const owner = d.tasks.find((t) => t.id === shot.task)
      d.decisions.unshift({
        ...review,
        id: randomUUID(),
        choice,
        task: shot.job || shot.run ? shot.task : shot.task || d.prefs.task,
        thread:
          d.jobs.find((j) => j.id === shot.job)?.thread ??
          (shot.task && shot.task !== d.prefs.task ? (owner?.thread ?? '') : d.prefs.thread),
        time: Date.now(),
      })
      save(id)
    }),
    attach: op(scope, async ({ id }) => {
      const files = await chooseFiles(undefined, true)
      const p = store.data(id).prefs
      p.attachments = [...new Set([...p.attachments, ...files])]
      save(id)
    }),
    detach: op(scope.extend({ file: str }), ({ id, file }) => {
      const p = store.data(id).prefs
      p.attachments = p.attachments.filter((f) => f !== file)
      save(id)
    }),
    connect: op(scope.extend({ restart: z.boolean().optional() }), ({ id, restart }) => {
      if (restart) ai.restart()
      return ai.connect(id)
    }),
    list: op(scope, ({ id }) => ai.list(id)),
    history: op(
      scope.extend({ thread: str, refresh: z.boolean().optional() }),
      ({ id, thread, refresh }) => ai.history(id, thread, refresh),
    ),
    choose: op(scope.extend({ thread: str, fork: z.boolean().optional() }), ({ id, thread, fork }) =>
      ai.choose(id, thread, !!fork),
    ),
    send: op(
      scope.extend({
        text: z.string().trim().min(1).max(120000),
        review: review.optional(),
        overlay: z.string().max(45e6).startsWith('data:image/png;base64,').optional(),
      }),
      (p) => ai.send(p.id, p.text, p.review, p.overlay),
    ),
    interrupt: op(scope, ({ id }) => ai.stop(id)),
    answer: op(
      scope.extend({ prompt: str, accept: z.boolean(), answers: z.record(str, str).optional() }),
      (p) => ai.answer(p.id, p.prompt, { accept: p.accept, answers: p.answers }),
    ),
  }
}
