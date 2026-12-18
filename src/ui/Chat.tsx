import { useState, useRef, useEffect } from 'react'
import {
  ArrowUp,
  Paperclip,
  Square,
  Plus,
  X,
  History,
  GitFork,
  Terminal,
  FileDiff,
  Workflow,
  Settings2,
  LoaderCircle,
  Bot,
  ChevronDown,
  CornerDownRight,
  BrainCircuit,
  MessageSquare,
  Check,
} from 'lucide-react'
import type { Capabilities, ThreadView, Prompt, ChatItem, ThreadInfo } from '../bridge/types'
import { modes, selectedSkill } from '../shared'
import {
  call,
  Modal,
  time,
  MarkdownView,
  ArtifactThumbnail,
  fileName,
  states,
  type Actions,
} from './common'

const modeDescriptions = {
  引导制作: '把大目标拆成易懂的小步，先和你厘清方向。',
  阶段审查: '对照当前里程碑检查证据，回复中的工程图片会进入成果审查。',
  自主制作: '独立制作并验证，收到试玩单或工程图片后将当前事项送审。',
  自由开发: '按当前要求直接协作，不自动改变事项状态；成果仍会归入本轮工作。',
}
const modeSuggestions = {
  引导制作: [
    '请用新手能理解的语言介绍当前工程，并告诉我下一小步。',
    '我想做一个新游戏，请先帮我弄清楚玩家最想做的事。',
    '把这个目标拆成几个我能决定和验证的小步骤。',
  ],
  阶段审查: [
    '对照当前里程碑和已有证据，告诉我哪些通过、哪些还需要审查。',
    '结合最近试玩和测试，找出当前阶段最重要的缺口。',
    '请给出本阶段的审查结果和下一步返修建议。',
  ],
  自主制作: [
    '独立推进当前事项，运行合适的测试并留下可审查成果。',
    '检查当前工程，处理阻止目标完成的问题并验证结果。',
    '完成后列出实际修改、测试证据和需要我审查的内容。',
  ],
  自由开发: [
    '根据当前工程和已有记录，建议接下来最值得做什么。',
    '看看现有试玩入口和测试，告诉我怎么开始体验。',
    '检查最近的改动，指出会影响试玩的问题。',
  ],
}

function Request({ id, prompt }: { id: string; prompt: Prompt }) {
  const [answers, set] = useState<Record<string, string>>({})
  const reply = (accept: boolean) => call('answer', { id, prompt: prompt.id, accept, answers })
  return (
    <div className="request">
      <strong>{prompt.title}</strong>
      <pre>{prompt.detail}</pre>
      {prompt.questions?.map((q) => (
        <label key={q.id}>
          {q.question}
          {q.options.map((o) => (
            <button key={o} onClick={() => set({ ...answers, [q.id]: o })}>
              {o}
            </button>
          ))}
          <input
            value={answers[q.id] || ''}
            onChange={(e) => set({ ...answers, [q.id]: e.target.value })}
          />
        </label>
      ))}
      <div className="row">
        <button onClick={() => reply(false)}>拒绝</button>
        {prompt.canAccept && (
          <button className="primary" onClick={() => reply(true)}>
            {prompt.questions ? '答复' : '允许本次'}
          </button>
        )}
      </div>
    </div>
  )
}
function Message({
  item,
  workspace,
  openFile,
}: {
  item: ChatItem
  workspace: string
  openFile: Actions['openFile']
}) {
  const open = (path: string) => openFile(path, item.turnId)
  const images = item.images?.map((file, i) => (
    <ArtifactThumbnail
      key={i}
      file={file}
      alt={fileName(file) || '图片'}
      workspace={workspace}
      open={open}
    />
  ))
  if (item.kind === 'user') {
    const [text, context] = item.text.split('\n\n[Gamedev Studio]')
    return (
      <div className="userMessage">
        {text}
        {images}
        {context && (
          <details>
            <summary>工程上下文</summary>
            {context}
          </details>
        )}
      </div>
    )
  }
  if (item.kind === 'assistant' || item.kind === 'plan')
    return <MarkdownView text={item.text} open={open} workspace={workspace} />
  if (images?.length) return <div>{images}</div>
  const Icon = item.kind === 'command' ? Terminal : item.kind === 'file' ? FileDiff : Workflow
  const label =
    item.kind === 'command'
      ? item.text.replace(/^.*?\s-Command\s+['"]?/i, '').replace(/['"]$/, '')
      : item.text
  return (
    <details className={'step ' + item.status}>
      <summary>
        <Icon />
        <span>{label}</span>
        <ChevronDown />
      </summary>
      <pre>
        {item.text}
        {'\n'}
        {item.detail}
      </pre>
    </details>
  )
}

export function Chat(
  props: Actions & {
    cap?: Capabilities
    error: string
    modal: string
    connect: (restart?: boolean) => void
  },
) {
  const { desk: d, cap, error, patch, show, modal, connect, toast } = props
  const { id } = d.ws,
    p = d.prefs,
    thread = p.thread
  const [history, setHistory] = useState<ThreadView | null>()
  const [historyError, setError] = useState('')
  const [threads, setThreads] = useState<ThreadInfo[]>()
  const [query, search] = useState('')
  const [loading, setLoading] = useState(false)
  const [composing, compose] = useState(false)
  const area = useRef<HTMLTextAreaElement>(null)
  const scroll = useRef<HTMLDivElement>(null)
  const bottom = useRef(true)
  const current = history?.id === thread ? history : null
  const model = cap?.models.find((m) => m.id === (p.model || cap.model))
  const latest = d.jobs.find((j) => j.thread === thread)
  const task = d.tasks.find((t) => t.id === p.task)
  const choose = async (thread: string, fork = false) => {
    setLoading(true)
    try {
      await call('choose', { id, thread, fork })
      show('')
      area.current?.focus()
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => {
    let live = true,
      seq = 0
    bottom.current = true
    setError('')
    const load = async (refresh = false) => {
      const n = ++seq
      try {
        const h = await call('history', { id, thread, refresh })
        if (live && n === seq) {
          setHistory(h)
          setError('')
        }
      } catch (e) {
        if (live) setError(String(e))
      }
    }
    load(true)
    const off = window.studio.on((n) => {
      if (n.id === id && ['chat', 'files', 'state'].includes(n.type)) load()
    })
    return () => {
      off()
      live = false
    }
  }, [id, thread, cap?.version])
  useEffect(() => {
    if (bottom.current && scroll.current)
      scroll.current.scrollTop = thread ? scroll.current.scrollHeight : 0
  }, [history, thread, d.busy])
  useEffect(() => {
    if (modal === '历史对话') {
      setThreads(undefined)
      call('list', { id })
        .then(setThreads)
        .catch((e) => {
          toast(String(e))
          setThreads([])
        })
    }
  }, [id, modal])
  const send = async () => {
    if (!p.draft.trim() || loading) return
    setLoading(true)
    bottom.current = true
    try {
      await call('send', { id, text: p.draft })
    } finally {
      setLoading(false)
    }
  }
  const skill = selectedSkill(p, cap?.skills)
  const suggest = (text: string) => {
    patch({ draft: text })
    area.current?.focus()
  }
  const allThreads = [
    ...new Map([...d.threads, ...(threads || [])].map((t) => [t.id, t])).values(),
  ].sort((a, b) => b.updatedAt - a.updatedAt)
  const match = (s: string) => s.toLowerCase().includes(query.toLowerCase())
  return (
    <aside className="chat column">
      <div className="bar chatTitle">
        <Bot />
        <b>Codex</b>
        <i className={'dot ' + (d.busy ? 'busy' : cap ? 'good' : error ? 'bad' : '')} />
        <span className="spacer" />
        <button
          title="历史对话"
          onClick={() => {
            search('')
            show('历史对话')
          }}
        >
          <History />
        </button>
        <button
          title="分支对话（共享工程文件）"
          disabled={d.busy || !thread || loading}
          onClick={() => choose(thread, true)}
        >
          <GitFork />
        </button>
        <button title="新对话" disabled={d.busy || loading} onClick={() => choose('')}>
          <Plus />
        </button>
      </div>
      <div
        className="messages scroll"
        ref={scroll}
        onScroll={(e) => {
          const x = e.currentTarget
          bottom.current = x.scrollHeight - x.clientHeight - x.scrollTop < 72
        }}
      >
        {error && (
          <div className="error">
            {error}
            <button onClick={() => connect(true)}>重新连接</button>
          </div>
        )}
        {historyError && (
          <div className="error">
            {historyError}
            <button disabled={d.busy} onClick={() => choose('')}>
              从新对话继续
            </button>
          </div>
        )}
        {thread && !current && !historyError && <small>正在读取会话…</small>}
        {!thread && !d.busy && (
          <div className="greeting">
            <div className="avatar">
              <Bot />
            </div>
            <h3>一起做点什么？</h3>
            <p>当前工程 · {d.ws.name}</p>
            {[
              task
                ? '继续「' + task.title + '」，核对当前进度和待验证的内容。'
                : modeSuggestions[p.mode][0],
              ...modeSuggestions[p.mode].slice(1),
            ].map((t) => (
              <button key={t} onClick={() => suggest(t)}>
                <CornerDownRight />
                {t}
              </button>
            ))}
          </div>
        )}
        {current?.items.map((i) => (
          <Message key={i.turnId + i.id} item={i} workspace={id} openFile={props.openFile} />
        ))}
        {(latest?.error || current?.lastTurn?.error) && (
          <div className="error">{latest?.error || current?.lastTurn?.error}</div>
        )}
        {(latest?.status === 'unknown' || latest?.status === 'interrupted') && (
          <div className="warning">
            {states[latest.status]} · 请先检查文件变更与已提交的任务，核实后再继续。
            <button onClick={() => patch({ tab: '版本变更' })}>检查变更</button>
          </div>
        )}
        {d.busy && (
          <div className="row activity">
            <LoaderCircle className="spin" />
            {d.prompts.length ? '等待你的答复' : latest?.turn ? 'Codex 正在工作' : '正在准备工程与对话…'}
          </div>
        )}
      </div>
      {!d.busy && (latest?.delivery || latest?.deliveryIssue) && (
        <button className="chatDelivery" onClick={() => props.viewJob(latest)}>
          <CornerDownRight />
          <span className="cut">{latest.delivery?.title ?? '试玩单需要核对'}</span>
          <span className="spacer" />
          查看交付
        </button>
      )}
      {d.prompts.map((prompt) => (
        <Request key={prompt.id} id={id} prompt={prompt} />
      ))}
      <div className="compose">
        {task && (
          <div className="taskRef row">
            <MessageSquare />
            <span className="cut">{task.title}</span>
            <span className="spacer" />
            <button
              title="解除当前事项关联"
              disabled={d.busy}
              onClick={() => patch({ task: '', focusJob: '' })}
            >
              <X />
            </button>
          </div>
        )}
        {p.attachments.map((file) => (
          <button
            className="attachment"
            key={file}
            title={file}
            onClick={() => call('detach', { id, file })}
          >
            {fileName(file)}
            <X />
          </button>
        ))}
        {p.skill && (
          <button className="attachment" onClick={() => patch({ skill: '' })}>
            {skill?.name.split(':').at(-1) || fileName(p.skill)}
            <X />
          </button>
        )}
        <textarea
          ref={area}
          placeholder={d.busy ? '追加要求，按 Enter 发送…' : '告诉 Codex 你的想法…'}
          value={p.draft}
          onCompositionStart={() => compose(true)}
          onCompositionEnd={() => compose(false)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !composing && !e.nativeEvent.isComposing && !e.shiftKey) {
              e.preventDefault()
              send()
            }
          }}
          onChange={(e) => patch({ draft: e.target.value })}
        />
        <div className="modeHint" title="制作方式会影响 Codex 的协作指引及 Studio 对成果的整理方式">
          <strong>{p.mode}</strong>
          <span>{modeDescriptions[p.mode]}</span>
        </div>
        <div className="row">
          <button title="添加图片或文件" onClick={() => call('attach', { id })}>
            <Paperclip />
          </button>
          <button
            className="muted"
            title="技能与 MCP"
            onClick={() => {
              search('')
              show('技能与 MCP')
            }}
          >
            <BrainCircuit />
            Skills
          </button>
          <span className="spacer" />
          <select
            className="plain"
            title="制作方式"
            value={p.mode}
            disabled={d.busy}
            onChange={(e) =>
              patch({ mode: e.target.value as typeof p.mode, tab: '工作台', focusJob: '' })
            }
          >
            {modes.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
          {d.busy && (
            <button
              className="danger"
              title="停止任务"
              disabled={!d.jobs[0]?.turn}
              onClick={() => call('interrupt', { id })}
            >
              <Square fill="currentColor" />
            </button>
          )}
          <button
            className="primary send"
            title={d.busy ? '追加要求' : '发送'}
            onClick={send}
            disabled={loading || !p.draft.trim() || !!error || !!(d.busy && !d.jobs[0]?.turn)}
          >
            <ArrowUp />
          </button>
        </div>
      </div>
      <div className="modelRow row">
        <select
          title="模型"
          className="plain cut"
          disabled={!cap || d.busy}
          value={p.model}
          onChange={(e) => patch({ model: e.target.value, effort: '' })}
        >
          <option value="">{cap?.model || (error ? '未连接' : '连接中…')}</option>
          {cap?.models
            .filter((m) => m.id !== cap.model)
            .map((m) => (
              <option value={m.id} key={m.id}>
                {m.name}
              </option>
            ))}
        </select>
        <select
          className="plain"
          title="推理强度"
          disabled={!model || d.busy}
          value={p.effort}
          onChange={(e) => patch({ effort: e.target.value })}
        >
          <option value="">{p.model ? model?.defaultEffort : cap?.effort || '默认'}</option>
          {model?.efforts
            .filter((x) => x !== (p.model ? model.defaultEffort : cap?.effort))
            .map((x) => (
              <option key={x}>{x}</option>
            ))}
        </select>
        <span className="spacer" />
        <button title="连接设置" onClick={() => show('设置')}>
          <Settings2 />
        </button>
      </div>
      {modal === '历史对话' && (
        <Modal title={modal} close={() => show('')}>
          <input
            autoFocus
            placeholder="查找此工程的对话"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          {!threads && <p>正在查找本机 Codex 历史…</p>}
          {threads && !allThreads.length && <p>此工程还没有对话。</p>}
          {allThreads
            .filter((t) => match(t.title))
            .map((t) => (
              <button
                key={t.id}
                disabled={d.busy || loading}
                className="listRow"
                onClick={() => choose(t.id)}
              >
                <MessageSquare />
                <span className="cut">{t.title}</span>
                <small>{time(t.updatedAt)}</small>
              </button>
            ))}
        </Modal>
      )}
      {modal === '技能与 MCP' && (
        <Modal title={modal} close={() => show('')}>
          <div className="row">
            <input placeholder="搜索技能或工具" value={query} onChange={(e) => search(e.target.value)} />
            <button onClick={() => connect()}>刷新</button>
          </div>
          {!cap && <p>{error || '正在发现能力…'}</p>}
          {cap?.warnings.map((w) => (
            <p key={w} className="warning">
              {w}
            </p>
          ))}
          <h4>MCP · 工具发现</h4>
          {cap?.mcp
            .filter((m) => match(m.name + ' ' + m.tools.join(' ')))
            .map((m) => (
              <details key={m.name}>
                <summary>
                  {m.name} · {m.tools.length} 项 · {m.status}
                </summary>
                <p>{m.error || m.tools.join(' · ')}</p>
              </details>
            ))}
          <h4>本机 Skills · {cap?.skills.length ?? 0} 项</h4>
          <button
            className="listRow"
            onClick={() => {
              patch({ skill: '' })
              show('')
            }}
          >
            由 Codex 自动选择
            {!p.skill && <Check />}
          </button>
          {cap?.skills
            .filter((s) => match(s.name + ' ' + s.description))
            .map((s) => (
              <button
                key={s.path}
                className="listRow"
                title={s.description}
                onClick={() => {
                  patch({ skill: s.path })
                  show('')
                }}
              >
                {s.name}
                {s.path === p.skill && <Check />}
              </button>
            ))}
        </Modal>
      )}
      {modal === '设置' && (
        <Modal title="设置 · Gamedev Studio 0.2.0" close={() => show('')}>
          <h4>本机 Codex {cap?.version}</h4>
          <p>
            {d.cli || '自动查找 codex'}
            <br />
            {cap
              ? cap.auth + ' · ' + cap.provider + ' · 费用由现有渠道结算，金额未知'
              : error || '连接中…'}
          </p>
          {current && (
            <p>
              线程 {current.id}
              <br />
              {current.approval} {current.sandbox}
            </p>
          )}
          <div className="row">
            <button
              className="outline"
              onClick={async () => {
                if (await call('configure', { id, tool: 'cli' })) connect()
              }}
            >
              选择 codex.exe
            </button>
            <button onClick={() => connect(true)}>重新连接</button>
          </div>
          <h4>Godot · {d.ws.name}</h4>
          <p>{d.engine || '未发现 Godot'}</p>
          <button className="outline" onClick={() => call('configure', { id, tool: 'godot' })}>
            选择 Godot.exe
          </button>
          <h4>项目资料</h4>
          <p>本地保存制作记录、截图、运行日志和反馈草稿。导出包含项目路径和工作内容。</p>
          <div className="row">
            <button className="outline" onClick={() => call('export', { id })}>
              导出 JSON 记录
            </button>
            <button onClick={() => call('reveal', { id, data: true })}>查看本机资料</button>
          </div>
        </Modal>
      )}
    </aside>
  )
}
