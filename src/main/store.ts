import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { realpathSync, mkdirSync, statSync } from 'node:fs'
import type { Copy } from '../engine/types'
import type { Project, Workspace, Records, Prefs } from '../shared'

export function canonical(dir: string) {
  return realpathSync.native(dir)
}
export function equal(a: string, b: string) {
  return a.toLowerCase() === b.toLowerCase()
}
function identity(cwd: string) {
  const s = statSync(cwd, { bigint: true })
  return [s.dev, s.ino, s.birthtimeNs].join(':')
}
function initial(ws: Workspace): Records {
  const prefs: Prefs = {
    edition: ws.relative === '.' ? '主工程' : '隔离实验版',
    mode: '引导制作',
    scene: '',
    test: '',
    thread: '',
    task: '',
    image: '',
    tab: '工作台',
    model: '',
    effort: '',
    skill: '',
    draft: '',
    attachments: [],
    feedback: {},
    entries: [],
  }
  return { prefs, tasks: [], shots: [], plays: [], decisions: [], jobs: [], threads: [] }
}
export class Store {
  private db: DatabaseSync
  projects: Project[]
  active: string
  private records = new Map<string, Records>()
  constructor(readonly home: string) {
    mkdirSync(home, { recursive: true })
    this.db = new DatabaseSync(join(home, 'studio.sqlite'))
    this.db.exec(
      'PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS state(key TEXT PRIMARY KEY,value TEXT NOT NULL)',
    )
    this.projects = this.get<Project[]>('projects', [])
    this.active = this.get('active', '')
    for (const project of this.projects) {
      for (const ws of project.copies) {
        if (!ws.identity) {
          try {
            ws.identity = identity(ws.cwd)
          } catch {
            /* allow recovery of a disconnected drive */
          }
        }
        const state = this.load(ws)
        if (state.prefs.tab === '游戏试玩') state.prefs.tab = '工作台'
        if (!Object.hasOwn(state.prefs, 'focusJob') && state.jobs.length) {
          state.prefs.focusJob = state.jobs[0].id
        }
        for (const p of state.plays)
          if (p.status === 'starting' || p.status === 'running') p.status = 'unknown'
        for (const j of state.jobs)
          if (j.status === 'starting' || j.status === 'inProgress') j.status = 'unknown'
        this.save(ws.id)
      }
    }
    this.persist()
  }
  get<T>(key: string, fallback: T): T {
    const row = this.db.prepare('SELECT value FROM state WHERE key=?').get(key)
    return row ? JSON.parse(String(row.value)) : fallback
  }
  set(key: string, value: unknown) {
    this.db.prepare('INSERT OR REPLACE INTO state VALUES (?,?)').run(key, JSON.stringify(value))
  }
  private load(ws: Workspace) {
    const value = this.get(ws.id, initial(ws))
    this.records.set(ws.id, value)
    return value
  }
  private persist() {
    this.db.exec('BEGIN')
    try {
      this.set('projects', this.projects)
      this.set('active', this.active)
      this.db.exec('COMMIT')
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
  }
  register(root: string, copies: Copy[], name?: string, background = false) {
    const old = this.projects.find((p) => equal(p.root, root))
    const project: Project = old ?? {
      id: randomUUID(),
      root,
      name: name || copies[0].name,
      active: '',
      copies: [],
      visited: Date.now(),
    }
    project.copies = copies.map((c) => {
      const stamp = identity(c.cwd)
      const key = 'workspace:' + stamp + ':' + c.cwd.toLowerCase()
      const match = this.projects
        .flatMap((p) => p.copies)
        .find((w) => equal(w.cwd, c.cwd) && w.identity === stamp)
      const id = match?.id ?? this.get<string>(key, randomUUID())
      const ws = { ...c, id, identity: stamp }
      this.set(key, id)
      if (!this.records.has(id)) this.load(ws)
      return ws
    })
    if (!old) this.projects.push(project)
    if (!project.copies.some((w) => w.id === project.active)) project.active = project.copies[0].id
    if (background) this.persist()
    else this.select(project.id, project.active)
    return project
  }
  select(projectId: string, id: string) {
    const p = this.projects.find((p) => p.id === projectId)
    const w = p?.copies.find((c) => c.id === id)
    if (!w || !p) throw Error('找不到工程，请重新导入。')
    this.verify(w)
    this.active = p.id
    p.active = id
    p.visited = Date.now()
    this.projects.sort((a, b) => b.visited - a.visited)
    this.persist()
  }
  private verify(ws: Workspace) {
    if (!equal(canonical(ws.cwd), ws.cwd) || ws.identity !== identity(ws.cwd))
      throw Error('工程目录已更换，请重新打开项目。')
  }
  workspace(id: string) {
    const ws = this.projects.flatMap((p) => p.copies).find((w) => w.id === id)
    if (!ws) throw Error('找不到这个工程版本。')
    this.verify(ws)
    return ws
  }
  data(id: string) {
    const state = this.records.get(id)
    if (!state) throw Error('未登记的工作区。')
    return state
  }
  save(id: string) {
    this.set(id, this.data(id))
  }
  dir(id: string, ...parts: string[]) {
    const dir = join(this.home, 'workspaces', id, ...parts)
    mkdirSync(dir, { recursive: true })
    return dir
  }
  close() {
    this.db.close()
  }
}
