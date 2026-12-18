import { nativeImage, type BrowserWindow } from 'electron'
import { GameDock } from './dock'
import { readDelivery, validateDelivery } from './delivery'
import { randomUUID, createHash } from 'node:crypto'
import { join, basename, extname, relative, resolve } from 'node:path'
import { cp, copyFile, mkdir, writeFile, stat, readFile } from 'node:fs/promises'
import { Store, canonical } from './store'
import { scanProject, inspect, findGodot, GodotRunner } from '../engine'
import { initGit, checkpoint, seedGit, localFile } from './version'
import type { Notice, Play, Shot, Scope, Workspace, LaunchTarget, Job } from '../shared'
import { projectPath, imageFile, textFile } from '../artifacts'

export class Production {
  private runner = new GodotRunner()
  private detected = findGodot()
  private cache = new Map<string, Awaited<ReturnType<typeof inspect>>>()
  private targets = new Map<string, LaunchTarget>()
  private counts = new Map<string, number>()
  private scanning = new Map<string, Promise<void>>()
  private running = new Set<string>()
  readonly dock: GameDock
  constructor(
    private store: Store,
    private notify: (event: Notice) => void,
    private example: string,
    window: BrowserWindow,
  ) {
    this.dock = new GameDock(
      window,
      this.runner,
      (id) => store.projects.find((p) => p.id === store.active)?.active === id,
    )
  }
  engine(id: string) {
    return this.store.get('godot:' + id, this.detected)
  }
  close() {
    this.runner.close()
  }
  async register(path: string, name?: string) {
    const root = canonical(path)
    const copies = await scanProject(root)
    if (!copies.length) throw Error('无法读取该目录。')
    this.cache.clear()
    return this.store.register(root, copies, name)
  }
  async create(parent: string, name: string, template: 'sample' | 'godot' | 'empty', git: boolean) {
    const dest = join(parent, name)
    await mkdir(dest)
    if (template === 'sample') {
      await cp(this.example, dest, {
        recursive: true,
        filter: (src) => basename(src) !== '.godot' && !src.endsWith('.import'),
      })
    } else if (template === 'godot') {
      await writeFile(
        join(dest, 'project.godot'),
        'config_version=5\n[application]\nconfig/name=' +
          JSON.stringify(name) +
          '\nrun/main_scene="res://main.tscn"\n[rendering]\nrenderer/rendering_method="gl_compatibility"\n',
      )
      await writeFile(join(dest, 'main.tscn'), '[gd_scene format=3]\n[node name="Main" type="Node2D"]\n')
    }
    if (template !== 'empty') await writeFile(join(dest, '.gitignore'), '.godot/\n*.import\n')
    const p = await this.register(dest, name)
    const id = p.active
    if (git) {
      if (template === 'sample') await seedGit(dest)
      else await initGit(dest)
    }
    if (template === 'sample') {
      const d = this.store.data(id)
      const task = {
        id: randomUUID(),
        title: '收集星光，点亮灯塔',
        notes: '用方向键移动，集齐三颗星光，在灯塔旁按 E 点灯。检查目标提示是否清楚。',
        milestone: '首次试玩',
        updated: Date.now(),
        status: '待审查' as const,
      }
      d.tasks.push(task)
      Object.assign(d.prefs, {
        task: task.id,
        edition: '隔离实验版',
        test: 'tests/smoke.gd',
        entries: [{ name: '塔前点灯', scene: 'lantern.tscn' }],
      })
      await this.addImage(id, 'preview.png')
    }
    return p
  }
  async contents(ws: Workspace, refresh = false) {
    if (refresh || !this.cache.has(ws.id)) this.cache.set(ws.id, await inspect(ws.cwd))
    return this.cache.get(ws.id)!
  }
  target(id: string) {
    return this.targets.get(id)
  }
  private async discover(id: string) {
    const ws = this.store.workspace(id)
    if (ws.relative === '.' && ['Folder', 'Web'].includes(ws.engine)) {
      const copies = await scanProject(ws.cwd)
      this.store.workspace(id)
      const project = this.store.projects.find((p) =>
        p.copies.some((w) => w.id === id && w.relative === '.'),
      )
      if (project && copies.length) {
        const before = JSON.stringify(project.copies)
        this.store.register(ws.cwd, copies, undefined, true)
        if (before !== JSON.stringify(project.copies)) this.notify({ id, type: 'state' })
      }
    }
    const actual = this.store.workspace(id)
    const project = this.store.projects.find((p) =>
      p.copies.some((w) => w.id === id && w.relative === '.'),
    )
    const games =
      actual.engine === 'Godot' ? [actual] : (project?.copies.filter((w) => w.engine === 'Godot') ?? [])
    this.counts.set(id, games.length)
    const contents = await this.contents(actual, true)
    if (games.length !== 1) {
      this.targets.delete(id)
      return
    }
    const game = games[0]
    this.store.workspace(game.id)
    const entries = game.id === id ? contents : await this.contents(game, true)
    this.store.workspace(game.id)
    this.targets.set(id, {
      id: game.id,
      cwd: game.cwd,
      relative: game.id === id ? '.' : game.relative,
      mainScene: game.mainScene,
      scenes: entries.scenes,
      tests: entries.tests,
    })
  }
  async desk(id: string, refresh = false) {
    if (!this.scanning.has(id) && (refresh || !this.counts.has(id))) {
      this.scanning.set(
        id,
        this.discover(id).finally(() => this.scanning.delete(id)),
      )
    }
    await this.scanning.get(id)
    const ws = this.store.workspace(id)
    return {
      ws,
      target: this.target(id),
      godotCount: this.counts.get(id) ?? 0,
      contents: await this.contents(ws),
    }
  }
  private async scope(ws: Workspace): Promise<Scope> {
    const p = this.store.data(ws.id).prefs
    return {
      id: randomUUID(),
      time: Date.now(),
      edition: p.edition,
      entry: p.scene || ws.mainScene || '默认入口',
      task: p.task,
      revision: await checkpoint(ws.cwd),
    }
  }
  async launch({
    id,
    test,
    target: targetId,
    script,
    embedded,
    job: jobId,
  }: {
    id: string
    test: boolean
    target?: string
    script?: string
    embedded?: boolean
    job?: string
  }) {
    const ws = this.store.workspace(id)
    const { target } = await this.desk(id, true)
    if (!target || (targetId ?? id) !== target.id) throw Error('试玩工程已变化，请刷新后确认目标。')
    const game = this.store.workspace(target.id)
    const data = this.store.data(id)
    const job = data.jobs.find((item) => item.id === jobId)
    if (jobId) {
      if (!job?.delivery || job.status !== 'completed' || script || (test && !job.delivery.test))
        throw Error('该轮没有有效的试玩入口。')
      validateDelivery(job.delivery, target, job.targetId)
    }
    if (test && embedded) throw Error('无界面测试不能嵌入工作台。')
    const scene = job?.delivery?.scene ?? data.prefs.scene
    const selected = job?.delivery?.test ?? script ?? data.prefs.test
    const exe = this.engine(game.id)
    if (!exe) throw Error('请在设置中选择 Godot 可执行文件。')
    if (test && !target.tests.includes(selected)) throw Error('请选择当前工程中的测试脚本。')
    if (
      this.running.has(game.id) ||
      data.plays.some((p) => p.status === 'starting' || p.status === 'running')
    )
      throw Error('此工程已在运行。')
    this.running.add(game.id)
    let play: Play | undefined
    const finish = () => {
      if (play) this.dock.remove(play.id)
      this.running.delete(game.id)
    }
    const update = () => {
      this.store.save(id)
      this.notify({ id, type: 'state' })
    }
    try {
      const scope = await this.scope(ws)
      if (game.id !== id) scope.revision = await checkpoint(game.cwd)
      this.store.workspace(id)
      this.store.workspace(game.id)
      const entry = test ? selected : scene || game.mainScene || '默认入口'
      const record: Play = {
        ...scope,
        task: job?.task ?? scope.task,
        job: jobId,
        embedded,
        targetId: game.id,
        entry,
        edition: job?.edition ?? scope.edition,
        target: game.cwd,
        test,
        status: 'starting',
        log: '',
      }
      play = record
      data.plays.unshift(record)
      update()
      await this.runner.run(
        {
          id: record.id,
          cwd: game.cwd,
          exe,
          dataDir: this.store.dir(id, 'godot'),
          scene: test ? undefined : scene,
          test: test ? selected : undefined,
          parent: embedded ? this.dock.owner : undefined,
        },
        (e) => {
          if (e.type === 'started') {
            record.pid = e.pid
            record.status = e.importing ? 'starting' : 'running'
            if (embedded && !e.importing)
              this.dock.watch(id, record.id, e.pid, () => {
                record.log += '\n无法定位内嵌窗口，请尝试顶部独立窗口试玩。\n'
                this.runner.stop(record.id)
              })
          }
          if (e.type === 'log') {
            record.log = (record.log + e.text).slice(-60000)
          }
          if (e.type === 'exit') {
            record.status = e.status
            record.code = e.code
            finish()
          }
          update()
        },
      )
    } catch (e) {
      finish()
      if (play) {
        play.status = 'failed'
        play.log += '\n' + String(e)
        update()
      }
      throw e
    }
  }
  stop(id: string, run: string) {
    if (!this.store.data(id).plays.some((p) => p.id === run)) throw Error('试玩归属不匹配。')
    this.runner.stop(run)
  }
  async collect(id: string, job: Job) {
    const d = this.store.data(id)
    try {
      const { target } = await this.desk(id, true)
      job.delivery = readDelivery(job.summary ?? '', target, job.targetId)
      if (job.delivery) {
        job.targetId = target!.id
        job.entry = job.delivery.scene
      }
    } catch (e) {
      job.deliveryIssue = String(e instanceof Error ? e.message : e)
    }
    this.store.save(id)
    this.notify({ id, type: 'data' })
    const links = job.evidence?.links.filter((l) => imageFile.test(l.file)) ?? []
    const initial = d.prefs.image
    const tab = d.prefs.tab
    let first = ''
    for (const link of links.slice(0, 12)) {
      try {
        const opened = await this.openArtifact(id, link.file, job.turn, true)
        if (opened.kind === 'image' && !first) first = opened.image
      } catch {
        /* A moved or unsupported link remains available in the original message. */
      }
    }
    const task = d.tasks.find((item) => item.id === job.task)
    if (
      job.mode === '自主制作' &&
      (job.delivery || first) &&
      task &&
      task.updated === job.taskUpdated &&
      ['待开始', '进行中'].includes(task.status)
    ) {
      task.status = '待审查'
      task.updated = Date.now()
      this.store.save(id)
      this.notify({ id, type: 'data' })
    }
    if (
      d.jobs[0] !== job ||
      d.prefs.thread !== job.thread ||
      d.prefs.image !== initial ||
      tab !== d.prefs.tab
    )
      return
    if (first && tab === '工作台') d.prefs.image = first
    if (job.delivery && job.image && tab === job.originTab && d.prefs.image === job.image) {
      d.prefs.tab = '工作台'
    }
    if (
      job.mode === '阶段审查' &&
      !d.plays.some((p) => p.embedded && ['starting', 'running'].includes(p.status))
    ) {
      d.prefs.focusJob = job.id
      if (tab === job.originTab) {
        if (first) {
          d.prefs.image = first
          d.prefs.tab = '成果审查'
        } else d.prefs.tab = '工作台'
      }
    }
    this.store.save(id)
    this.notify({ id, type: 'data' })
  }
  async openArtifact(id: string, raw: string, turn?: string, background = false) {
    const ws = this.store.workspace(id)
    const file = projectPath(raw)
    if (!file || !(imageFile.test(file) || textFile.test(file)))
      throw Error('仅支持打开当前工程的图片与文本文件。')
    const data = this.store.data(id)
    const managed = data.shots.find(
      (shot) => resolve(shot.file).toLowerCase() === resolve(file).toLowerCase(),
    )
    if (managed) {
      const job = turn ? data.jobs.find((item) => item.turn === turn) : undefined
      if (job && !managed.job) managed.job = job.id
      this.store.save(id)
      return { kind: 'image' as const, image: managed.id }
    }
    const path = await localFile(ws.cwd, file, imageFile.test(file) ? 32e6 : 1024 * 1024)
    const rel = relative(ws.cwd, path).replaceAll('\\', '/')
    if (!imageFile.test(file)) {
      return { kind: 'text' as const, title: rel, body: await readFile(path, 'utf8') }
    }
    const job = turn ? data.jobs.find((j) => j.turn === turn) : undefined
    const hash = createHash('sha256')
      .update(await readFile(path))
      .digest('hex')
    for (const shot of data.shots) {
      if ((shot.source ?? shot.name) !== rel) continue
      if (!shot.hash) {
        try {
          shot.hash = createHash('sha256')
            .update(await readFile(shot.file))
            .digest('hex')
        } catch {
          continue
        }
      }
      if (shot.hash !== hash) continue
      if (job && shot.job && shot.job !== job.id) continue
      if (job && !shot.job) shot.job = job.id
      this.store.save(id)
      return { kind: 'image' as const, image: shot.id }
    }
    const shot = await this.addImage(id, rel, undefined, false, background, job?.id)
    shot.source = rel
    shot.hash = createHash('sha256')
      .update(await readFile(shot.file))
      .digest('hex')
    this.store.save(id)
    return { kind: 'image' as const, image: shot.id }
  }
  async addImage(
    id: string,
    file?: string,
    run?: string,
    external = false,
    background = false,
    jobId?: string,
  ) {
    const ws = this.store.workspace(id)
    const d = this.store.data(id)
    const play = d.plays.find((p) => p.id === run)
    if (run && !play) throw Error('试玩记录不匹配。')
    const job = d.jobs.find((j) => j.id === jobId)
    const scope = play
      ? {
          id: randomUUID(),
          time: Date.now(),
          revision: play.revision,
          task: play.task,
          entry: play.entry,
          edition: play.edition,
        }
      : job
        ? {
            id: randomUUID(),
            time: Date.now(),
            revision: job.revision,
            task: job.task,
            entry: job.entry,
            edition: job.edition,
          }
        : await this.scope(ws)
    if (job) scope.task = job.task
    const extension = file ? extname(file) : '.png'
    if (!/^\.(png|jpg|jpeg|webp)$/i.test(extension)) throw Error('请选择 PNG、JPEG 或 WebP 图片。')
    const target = join(this.store.dir(id, 'images'), scope.id + extension)
    if (play) {
      const handle = this.dock.handle(play.id)
      if (play.embedded && !handle) throw Error('等待试玩画面就绪后再截图。')
      await this.runner.capture(play.id, target, handle)
    } else if (file) {
      const src = external ? file : await localFile(ws.cwd, file, 32e6)
      if ((await stat(src)).size > 32e6) throw Error('图像超过 32 MB。')
      await copyFile(src, target)
    } else throw Error('缺少图片路径。')
    const img = nativeImage.createFromPath(target)
    if (img.isEmpty()) throw Error('无法解码此图像。')
    const shot: Shot = {
      ...scope,
      job: play?.job ?? jobId,
      ...img.getSize(),
      file: target,
      name: file || '实机截图',
      run,
    }
    d.shots.unshift(shot)
    if (!background) d.prefs.image = shot.id
    this.store.save(id)
    this.notify({ id, type: 'data' })
    return shot
  }
}
