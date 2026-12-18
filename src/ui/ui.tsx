import './styles.css'
import { useEffect, useState, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ChevronDown,
  ChevronsUpDown,
  FolderPlus,
  FolderOpen,
  Plus,
  Settings,
  PanelsTopLeft,
  ListChecks,
  ScanLine,
  GitBranch,
  Files,
  Terminal,
  MessageSquare,
  PanelLeft,
  PanelRight,
  Minus,
  Square,
  X,
  Layers,
  Box,
  CircleDashed,
  LoaderCircle,
  RefreshCw,
  Gamepad2,
  ArrowRight,
  History,
} from 'lucide-react'
import type { Desk, Hub, GitInfo, Prefs, Project } from '../shared'
import type { Capabilities } from '../bridge/types'
import { call, Modal, useWidth, type Actions } from './common'
import { Workspace, PlayButtons } from './Workspace'
import { isPlaying } from './Playtest'
import { Chat } from './Chat'
import { MarkdownView } from './common'
import { workName } from '../artifacts'

const tabs = [
  ['工作台', PanelsTopLeft],
  ['制作计划', ListChecks],
  ['成果审查', ScanLine],
  ['项目文件', Files],
  ['版本变更', GitBranch],
  ['运行记录', Terminal],
] as const
function Controls() {
  return (
    <div className="controls row">
      <button title="最小化" onClick={() => call('window', { action: 'min' })}>
        <Minus />
      </button>
      <button title="最大化 / 还原" onClick={() => call('window', { action: 'max' })}>
        <Square />
      </button>
      <button title="关闭" onClick={() => call('window', { action: 'close' })}>
        <X />
      </button>
    </div>
  )
}
function Brand() {
  return (
    <div className="brand row">
      <img src="../assets/icon.png" />
      Gamedev Studio
    </div>
  )
}
function Home({
  hub,
  loading,
  show,
  open,
  select,
}: {
  hub: Hub
  loading: string
  show: (s: string) => void
  open: (action: () => Promise<unknown>) => void
  select: (p: Project) => void
}) {
  return (
    <div className="home column">
      <header>
        <Brand />
        <span className="spacer" />
        <Controls />
      </header>
      <div className="welcome">
        <div>
          <img src="../assets/icon.png" />
          <h1>Gamedev Studio</h1>
          <p>本地游戏开发工作站　·　v0.2.0</p>
        </div>
        <div className="column">
          <button onClick={() => show('新建项目')}>
            <FolderPlus />
            新建项目
          </button>
          <button onClick={() => open(() => call('open', {}))}>
            <FolderOpen />
            打开已有项目
          </button>
          <button
            onClick={() =>
              open(() => call('create', { name: '星灯海岸', template: 'sample', git: true }))
            }
          >
            <Gamepad2 />
            体验示例 · 星灯海岸
            <ArrowRight />
          </button>
          {loading && <p>{loading}</p>}
          {hub.projects.map((p) => (
            <button key={p.id} onClick={() => select(p)}>
              {p.name}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
function App() {
  const [hub, setHub] = useState<Hub>({ projects: [], active: '', alerts: [] })
  const [modal, show] = useState('')
  const [name, setName] = useState('')
  const [git, setGit] = useState(true)
  const [template, setTemplate] = useState<'godot' | 'empty' | 'sample'>('godot')
  const [loading, setLoading] = useState('正在打开…')
  const [msg, setMsg] = useState('')
  const timer = useRef<number>(0)
  function toast(s: string) {
    setMsg(s)
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setMsg(''), 6500)
    window.dispatchEvent(new CustomEvent('studio-message', { detail: s }))
  }
  const load = () => call('hub', {}).then(setHub)
  useEffect(() => {
    const handler = (e: PromiseRejectionEvent) => {
      toast(String(e.reason?.message || e.reason))
    }
    window.addEventListener('unhandledrejection', handler)
    load().finally(() => setLoading(''))
    return window.studio.on((n) => {
      if (n.type === 'state' || n.type === 'offline') load()
    })
  }, [])
  async function open(action: () => Promise<unknown>) {
    if (loading) return
    setLoading('正在读取工程…')
    try {
      await action()
      await load()
      show('')
      setName('')
    } catch (e) {
      await load()
      show('')
      toast(/EEXIST/.test(String(e)) ? '目录已存在，请选择打开已有项目或换一个名称。' : String(e))
    } finally {
      setLoading('')
    }
  }
  const project = hub.projects.find((p) => p.id === hub.active)
  function select(p: Project, id = p.active) {
    open(() => call('select', { id, project: p.id }))
  }
  return (
    <>
      {project ? (
        <Studio key={project.id + project.active} {...{ project, hub, modal, show, toast, select }} />
      ) : (
        <Home {...{ hub, loading, show, open, select }} />
      )}
      {modal === '新建项目' && (
        <Modal title="新建项目" close={() => show('')}>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              open(() => call('create', { name, template, git }))
            }}
          >
            <label>
              项目名称
              <input
                autoFocus
                required
                value={name}
                placeholder="输入游戏名称"
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <label>
              项目模板
              <select value={template} onChange={(e) => setTemplate(e.target.value as typeof template)}>
                <option value="godot">Godot 4 · 空白 2D 场景</option>
                <option value="empty">空文件夹 · 从想法开始</option>
                <option value="sample">星灯海岸 · Godot 试玩示例</option>
              </select>
            </label>
            <label className="row">
              <input type="checkbox" checked={git} onChange={(e) => setGit(e.target.checked)} />
              初始化独立 Git 仓库
            </label>
            <button className="primary" disabled={!name.trim() || !!loading}>
              {template === 'sample' ? '在 Studio 示例目录创建' : '选择存放位置并创建'}
            </button>
          </form>
        </Modal>
      )}
      {modal === '项目' && (
        <Modal title="最近项目" close={() => show('')}>
          <div className="row">
            <button className="primary" onClick={() => show('新建项目')}>
              <Plus />
              新建项目
            </button>
            <button className="outline" onClick={() => open(() => call('open', {}))}>
              <FolderOpen />
              打开已有项目
            </button>
          </div>
          {hub.projects.map((p) => (
            <button key={p.id} className="projectList" onClick={() => select(p)}>
              <Box />
              <div>
                {p.name}
                <small>{p.root}</small>
              </div>
            </button>
          ))}
        </Modal>
      )}
      {modal === '工程' && project && (
        <Modal title="选择工程副本" close={() => show('')}>
          <button
            className="outline"
            onClick={() =>
              open(() => call('scan', { project: project.id })).then(() => {
                window.dispatchEvent(new Event('focus'))
              })
            }
          >
            <RefreshCw />
            重新扫描
          </button>
          {project.copies.map((c) => (
            <button
              className={'projectList ' + (c.id === project.active ? 'active' : '')}
              key={c.id}
              onClick={() => select(project, c.id)}
            >
              <Layers />
              <div>
                {c.name} · {c.engine}
                <small>{c.cwd}</small>
              </div>
            </button>
          ))}
        </Modal>
      )}
      {(msg || loading) && (
        <button className="toast" onClick={() => setMsg('')}>
          {msg || loading}
        </button>
      )}
    </>
  )
}
interface Shell {
  project: Project
  hub: Hub
  toast: (s: string) => void
  show: (s: string) => void
  modal: string
  select: (p: Project, id: string) => void
}
function Studio({ hub, project, show, modal, toast, select }: Shell) {
  const id = project.active
  const [desk, set] = useState<Desk>()
  const [document, setDocument] = useState<{ title: string; body: string }>()
  const opening = useRef(0)
  const [git, setGit] = useState<GitInfo>()
  const [cap, setCap] = useState<Capabilities>()
  const [error, setError] = useState('')
  const [problem, problemSet] = useState('')
  const [left, setLeft] = useState(true),
    [right, setRight] = useState(true)
  const l = useWidth('left', 230, 175, 360),
    r = useWidth('right', 392, 318, 620)
  const seq = useRef(0)
  const pending = useRef<Partial<Prefs>>({})
  async function load(refresh = false) {
    const generation = ++seq.current
    try {
      const next = await call('desk', { id, refresh })
      if (generation !== seq.current) return
      next.prefs = { ...next.prefs, ...pending.current }
      set(next)
      problemSet('')
    } catch (e) {
      problemSet(String(e))
    }
  }
  function refresh() {
    load(true)
    call('git', { id })
      .then(setGit)
      .catch((e) => toast(String(e)))
  }
  function connect(restart = false) {
    setCap(undefined)
    setError('')
    call('connect', { id, restart })
      .then(setCap)
      .catch((e) => setError(String(e.message)))
  }
  useEffect(() => {
    refresh()
    connect()
    let timer = 0
    const focus = () => {
      clearTimeout(timer)
      timer = window.setTimeout(refresh, 250)
    }
    window.addEventListener('focus', focus)
    const off = window.studio.on((n) => {
      if (n.type === 'offline') {
        setCap(undefined)
        setError(n.message || '连接断开')
        return
      }
      if (n.id !== id || n.type === 'chat') return
      if (n.type === 'files') refresh()
      else load()
    })
    return () => {
      off()
      clearTimeout(timer)
      window.removeEventListener('focus', focus)
    }
  }, [id])
  async function patch(value: Partial<Prefs>) {
    Object.assign(pending.current, value)
    set((prev) => prev && { ...prev, prefs: { ...prev.prefs, ...value } })
    try {
      await call('prefs', { id, patch: value })
    } catch (e) {
      toast(String(e))
      load()
    } finally {
      for (const k of Object.keys(value) as (keyof Prefs)[])
        if (pending.current[k] === value[k]) delete pending.current[k]
    }
  }
  if (!desk || problem)
    return (
      <div className="column home">
        <header>
          <Brand />
          <span className="spacer" />
          <Controls />
        </header>
        <div className="loading">
          {problem || '正在读取项目…'}
          <button onClick={() => show('项目')}>切换项目</button>
          <button onClick={refresh}>重试</button>
        </div>
      </div>
    )
  const openFile: Actions['openFile'] = async (file, turn) => {
    const seq = ++opening.current
    try {
      const result = await call('artifact', { id, file, turn })
      if (seq !== opening.current) return
      if (result.kind === 'image') {
        setDocument(undefined)
        show('')
        await patch({ tab: '成果审查', image: result.image })
        await load()
      } else setDocument(result)
    } catch (e) {
      toast('打开失败 · ' + String(e))
    }
  }
  const suggest = (text: string) => {
    setRight(true)
    if (desk.prefs.draft.trim()) return toast('输入框中有草稿，请先处理草稿。')
    patch({ draft: text })
  }
  const viewJob: Actions['viewJob'] = async (job) => {
    patch({ tab: '工作台', focusJob: job.id })
    window.document.querySelector('main .panel')?.scrollTo(0, 0)
    if (job.thread && job.turn && !job.evidence) {
      try {
        await call('history', { id, thread: job.thread, refresh: true })
        await load()
      } catch (e) {
        toast('读取本轮工作记录失败 · ' + String(e))
      }
    }
  }
  const actions: Actions = {
    desk,
    git,
    show,
    patch,
    toast,
    refresh,
    openChat: () => setRight(true),
    openFile,
    suggest,
    viewJob,
  }
  const { ws, prefs: p } = desk
  const other = hub.alerts.filter((a) => a.id !== id)
  const toggleRight = right || ['设置', '技能与 MCP', '历史对话'].includes(modal)
  const showThread = async (thread: string) => {
    await call('choose', { id, thread })
    setRight(true)
  }
  return (
    <div className="shell column">
      <header>
        <Brand />
        <button className="icon" title="切换侧栏" onClick={() => setLeft(!left)}>
          <PanelLeft />
        </button>
        <div className="sep" />
        <button className="version" onClick={() => show('工程')} title={ws.cwd}>
          <Layers />
          <span className="cut">
            {p.edition}
            {ws.relative !== '.' ? ' · ' + ws.relative : ''}
          </span>
          <ChevronDown />
        </button>
        <button className="muted branch" onClick={() => patch({ tab: '版本变更' })}>
          <GitBranch />
          {git?.branch || 'Git'}
        </button>
        <span className="spacer" />
        <PlayButtons {...actions} compact />
        <div className="sep" />
        <button title="切换 Codex 面板" onClick={() => setRight(!right)}>
          <PanelRight />
        </button>
        <Controls />
      </header>
      <div
        className="body"
        style={{
          gridTemplateColumns:
            (left ? 'min(' + l.width + 'px,25vw)' : '0px') +
            ' minmax(0,1fr) ' +
            (toggleRight ? 'min(' + r.width + 'px,38vw)' : '0px'),
        }}
      >
        <nav className="column" style={{ visibility: left ? 'visible' : 'hidden' }}>
          <button className="project" onClick={() => show('项目')} title={project.root}>
            <span>
              <Box />
            </span>
            <b className="cut">{project.name}</b>
            <span className="spacer" />
            <ChevronsUpDown />
          </button>
          <div className="scroll navBody">
            {tabs.map(([name, Icon]) => (
              <button
                key={name}
                className={'navitem ' + (p.tab === name ? 'active' : '')}
                onClick={() => patch({ tab: name })}
              >
                <Icon />
                {name}
                <span className="spacer" />
                {name === '版本变更' && !!git?.files.length && <small>{git.files.length}</small>}
                {name === '运行记录' && isPlaying(desk) && <i className="dot good" />}
              </button>
            ))}
            <div className="navlabel row">
              工作事项
              <span className="spacer" />
              <button title="新建事项" onClick={() => show('新建事项')}>
                <Plus />
              </button>
            </div>
            {desk.tasks
              .filter((t) => !['已完成', '已搁置'].includes(t.status))
              .map((t) => (
                <button
                  className={'navitem ' + (t.id === p.task ? 'selected' : '')}
                  key={t.id}
                  disabled={desk.busy}
                  title={t.title}
                  onClick={async () => {
                    if (t.thread && t.thread !== p.thread) await showThread(t.thread)
                    patch({
                      task: t.id,
                      tab: '工作台',
                      focusJob: desk.jobs.find((j) => j.task === t.id)?.id ?? '',
                    })
                  }}
                >
                  <CircleDashed className={t.status === '待审查' ? 'orange' : 'accent'} />
                  <span className="cut">{t.title}</span>
                </button>
              ))}
            {desk.jobs
              .filter((j) => !j.task)
              .slice(0, 5)
              .map((j) => (
                <button
                  key={j.id}
                  className={'navitem ' + (j.id === p.focusJob ? 'selected' : '')}
                  onClick={() => viewJob(j)}
                  title={j.title}
                >
                  <History className={j.status === 'completed' ? 'accent' : 'orange'} />
                  <span className="cut">{workName(j)}</span>
                </button>
              ))}
            {!desk.tasks.length && !desk.jobs.length && (
              <button className="navitem muted" onClick={() => show('新建事项')}>
                <Plus />
                添加事项
              </button>
            )}
            <div className="navlabel row">
              最近对话
              <span className="spacer" />
              <button title="新建对话" disabled={desk.busy} onClick={() => showThread('')}>
                <Plus />
              </button>
            </div>
            {desk.threads.slice(0, 10).map((t) => (
              <button
                key={t.id}
                title={t.title}
                disabled={desk.busy}
                onClick={() => showThread(t.id)}
                className={'navitem ' + (t.id === p.thread ? 'selected' : '')}
              >
                <MessageSquare />
                <span className="cut">{t.title}</span>
              </button>
            ))}
            <button className="navitem muted" onClick={() => show('历史对话')}>
              浏览全部对话
            </button>
          </div>
          <button className="navitem" onClick={() => show('设置')}>
            <Settings />
            设置
          </button>
          <div className="resize left" onPointerDown={l.resize} />
        </nav>
        <Workspace {...actions} modal={modal} blocked={!!document} />
        <div className="rightPane" style={{ visibility: toggleRight ? 'visible' : 'hidden' }}>
          <div className="resize right" onPointerDown={r.resize} />
          <Chat {...actions} cap={cap} error={error} modal={modal} connect={connect} />
        </div>
      </div>
      {document && (
        <Modal title={document.title} close={() => setDocument(undefined)}>
          {/\.md$/i.test(document.title) ? (
            <MarkdownView text={document.body} workspace={id} open={(file) => openFile(file)} />
          ) : (
            <pre>{document.body}</pre>
          )}
        </Modal>
      )}
      <footer>
        <button title={ws.cwd} onClick={() => call('reveal', { id })}>
          <FolderOpen />
          <span className="cut">{ws.cwd}</span>
        </button>
        <span className="spacer" />
        {other.map((a) => {
          const parent = hub.projects.find((x) => x.copies.some((w) => w.id === a.id))
          return (
            parent && (
              <button key={a.id} className="orange" onClick={() => select(parent, a.id)}>
                {parent.name} · {a.label}
              </button>
            )
          )
        })}
        <button onClick={() => show('试玩入口')}>
          <Gamepad2 />
          {desk.target ? 'Godot' : ws.engine} ·{' '}
          {!desk.target ? '浏览' : isPlaying(desk) ? '运行中' : desk.engine ? '已定位' : '未配置'}
        </button>
        <button onClick={() => show('技能与 MCP')}>
          {cap ? (
            <>
              <i className="dot good" />
              Codex · {desk.busy ? '执行中' : cap.auth}
            </>
          ) : error ? (
            'Codex 已断开'
          ) : (
            <>
              <LoaderCircle className="spin" />
              连接中
            </>
          )}
        </button>
      </footer>
    </div>
  )
}
createRoot(document.getElementById('app')!).render(<App />)
