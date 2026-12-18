import { useEffect, useState } from 'react'
import {
  Play,
  Camera,
  FolderOpen,
  GitBranch,
  ArrowUpRight,
  PanelTop,
  Plus,
  FileText,
  Image,
  FlaskConical,
  CheckCircle2,
  Clock3,
  ChevronRight,
  Terminal,
  RefreshCw,
  PenLine,
  MonitorPlay,
  ScanLine,
  Square,
  Bot,
  FileCode2,
  Check,
  X,
} from 'lucide-react'
import { call, Modal, time, MarkdownView, fileName, states, type Actions } from './common'
import { phases, editions, type Desk, type Task } from '../shared'
import { Review } from './Review'
import { Handoff, Playtest, isPlaying } from './Playtest'
import { imageFile, textFile, workName } from '../artifacts'

function TaskEditor({ task, desk, show }: { task?: Task; desk: Desk; show: Actions['show'] }) {
  const [t, set] = useState<Omit<Task, 'updated'>>(
    task ?? { id: '', title: '', notes: '', status: '待开始', milestone: '' },
  )
  return (
    <Modal title={task ? '编辑事项' : '新建事项'} close={() => show('')}>
      <form
        onSubmit={async (e) => {
          e.preventDefault()
          await call('task', { id: desk.ws.id, task: t })
          show('')
        }}
      >
        <label>
          希望玩家能做什么？
          <input
            autoFocus
            required
            value={t.title}
            onChange={(e) => set({ ...t, title: e.target.value })}
            placeholder="例如，从宿舍走到教学楼"
          />
        </label>
        <label>
          里程碑
          <input
            placeholder="可留空或沿用已有阶段"
            list="milestones"
            value={t.milestone}
            onChange={(e) => set({ ...t, milestone: e.target.value })}
          />
        </label>
        <datalist id="milestones">
          {[...new Set(desk.tasks.map((t) => t.milestone))].map((m) => (
            <option key={m}>{m}</option>
          ))}
        </datalist>
        <label>
          状态
          <select
            value={t.status}
            onChange={(e) => set({ ...t, status: e.target.value as Task['status'] })}
          >
            {phases.map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
        </label>
        <label>
          说明与验收方式
          <textarea rows={4} value={t.notes} onChange={(e) => set({ ...t, notes: e.target.value })} />
        </label>
        <button className="primary" disabled={!t.title.trim()}>
          保存事项
        </button>
      </form>
    </Modal>
  )
}
function Diff({ body }: { body: string }) {
  return (
    <pre className="diff">
      {body.split('\n').map((l, i) => (
        <div key={i} className={l.startsWith('+') ? 'add' : l.startsWith('-') ? 'remove' : ''}>
          {l}
        </div>
      ))}
    </pre>
  )
}
function Snapshot({ id, job, close }: { id: string; job: string; close: () => void }) {
  const [files, setFiles] = useState<string[]>([])
  const [file, setFile] = useState('')
  const [body, setBody] = useState('')
  useEffect(() => {
    call('originals', { id, job }).then((list) => {
      setFiles(list)
      setFile(list[0] || '')
    })
  }, [id, job])
  useEffect(() => {
    let alive = true
    if (file)
      call('compare', { id, job, file })
        .then((result) => {
          if (alive) setBody(result)
        })
        .catch((e) => {
          if (alive) setBody(String(e))
        })
    return () => {
      alive = false
    }
  }, [id, job, file])
  return (
    <Modal title="任务开始前与当前源码" close={close}>
      <select aria-label="原始文件" value={file} onChange={(e) => setFile(e.target.value)}>
        {files.map((f) => (
          <option key={f}>{f}</option>
        ))}
      </select>
      <Diff body={body} />
      <div className="row">
        <button className="outline" onClick={() => call('reveal', { id, baseline: job })}>
          打开快照目录
        </button>
        <span className="spacer" />
        <button className="primary" disabled={!file} onClick={() => call('recover', { id, job, file })}>
          另存原始文件
        </button>
      </div>
    </Modal>
  )
}
export function PlayButtons({ desk, patch, show, compact = false }: Actions & { compact?: boolean }) {
  const { id } = desk.ws,
    p = desk.prefs,
    run = isPlaying(desk)
  const play = async (test: boolean) => {
    if (!desk.engine) return show('设置')
    if (test) patch({ tab: '运行记录' })
    await call('play', { id, test, target: desk.target?.id })
  }
  if (!desk.target && !run)
    return desk.godotCount > 1 ? (
      <button className="outline" onClick={() => show('工程')}>
        选择试玩工程
      </button>
    ) : null
  return (
    <div className="row playgroup">
      {run ? (
        <>
          {run.embedded && p.tab !== '游戏试玩' && (
            <button onClick={() => patch({ tab: '游戏试玩' })}>
              <MonitorPlay />
              回到试玩
            </button>
          )}
          <button className="danger" onClick={() => call('stop', { id, run: run.id })}>
            <Square fill="currentColor" />
            停止
          </button>
          {!run.test && !run.embedded && (
            <button
              className="primary"
              disabled={run.status === 'starting'}
              onClick={async () => {
                await call('image', { id, run: run.id })
                patch({ tab: '成果审查' })
              }}
            >
              <Camera />
              {run.status === 'starting' ? '准备中' : '截图'}
            </button>
          )}
        </>
      ) : (
        desk.target && (
          <>
            <button
              className="outline play"
              title="在独立 Godot 窗口中试玩当前手选入口"
              onClick={() => play(false)}
            >
              <Play fill="currentColor" />
              独立试玩
            </button>
            <button
              title={'试玩入口与测试 · ' + desk.target.cwd}
              className="entry"
              onClick={() => show('试玩入口')}
            >
              <span className="cut">
                {p.entries.find((e) => e.scene === p.scene)?.name ||
                  fileName(p.scene) ||
                  (desk.target.id === id ? '完整游戏' : desk.target.relative)}
              </span>
              <ChevronRight />
            </button>
            {!compact && (
              <button className="outline" disabled={!p.test} onClick={() => play(true)}>
                <FlaskConical />
                测试
              </button>
            )}
          </>
        )
      )}
    </div>
  )
}

export function Workspace(props: Actions & { modal: string; blocked: boolean }) {
  const { desk: d, patch, show, modal, git, refresh, toast } = props
  const { id } = d.ws,
    p = d.prefs,
    tab = p.tab
  const task = d.tasks.find((t) => t.id === p.task)
  const focusedJob = d.jobs.find((job) => job.id === p.focusJob)
  const handoff =
    focusedJob ??
    d.jobs.find((j) => j.task === p.task && j.thread === p.thread && (j.delivery || j.deliveryIssue))
  useEffect(() => {
    document.querySelector('main .panel')?.scrollTo(0, 0)
  }, [tab, p.focusJob, p.task])
  const related = tab === '工作台' && handoff && d.shots.find((s) => s.job === handoff.id)
  const shot = related || d.shots.find((s) => s.id === p.image) || d.shots[0]
  const [url, setUrl] = useState('')
  const [name, setName] = useState('')
  const [filter, setFilter] = useState('')
  const [detail, setDetail] = useState({ title: '', body: '', markdown: false })
  const [rev, setRev] = useState('')
  const [group, setGroup] = useState('')
  useEffect(() => {
    let live = true
    setUrl('')
    if (shot)
      call('src', { id, image: shot.id })
        .then((u) => {
          if (live) setUrl(u)
        })
        .catch((e) => toast(String(e)))
    return () => {
      live = false
    }
  }, [id, shot?.id])
  useEffect(() => {
    if (['版本变更', '运行记录'].includes(tab)) call('revision', { id }).then(setRev)
  }, [id, tab, git])
  const jump = (tab: string) => patch(tab === '成果审查' && shot ? { tab, image: shot.id } : { tab })
  const log = d.plays[0]
  const decision = d.decisions.find((a) => a.image === shot?.id)
  const next =
    log?.status === 'failed'
      ? '查看运行错误，修复阻止试玩的问题'
      : handoff?.delivery && handoff.image === shot?.id && shot && !related
        ? '启动游戏，核对返修后的画面，再截图对比。'
        : decision?.choice === '要求返修'
          ? '根据审样意见继续返修'
          : d.tasks.find((t) => t.status === '有问题')?.title ||
            handoff?.delivery?.next ||
            task?.notes ||
            (!d.target?.mainScene
              ? '和 Codex 一起确定第一个能玩的目标。'
              : '运行游戏，截下想要改进的画面。')
  const files = [...d.contents.docs, ...d.contents.images]
    .filter((f) => f.toLowerCase().includes(filter.toLowerCase()))
    .slice(0, 300)
  const open = (title: string, body: string, markdown = false) => {
    setDetail({ title, body, markdown })
    show('详情')
  }
  const add = async (file?: string) => {
    const s = await call('image', { id, file })
    if (s) patch({ tab: '成果审查', image: s.id })
  }
  const close = () => show('')
  const selectTask = async (t: Task) => {
    if (t.thread && t.thread !== p.thread) await call('choose', { id, thread: t.thread })
    patch({ task: t.id, tab: '工作台', focusJob: d.jobs.find((j) => j.task === t.id)?.id ?? '' })
  }
  return (
    <main className="column">
      <div className="bar centerTitle">
        <b>{tab}</b>
        <span className="spacer" />
        <button title={d.ws.cwd} className="muted" onClick={() => call('reveal', { id })}>
          <FolderOpen />
          <span className="cut">{d.ws.relative === '.' ? d.ws.name : d.ws.relative}</span>
        </button>
        <button title="刷新工程文件" onClick={refresh}>
          <RefreshCw />
        </button>
      </div>
      <div className={'panel scroll ' + (tab === '游戏试玩' ? 'stagePanel' : '')}>
        {tab === '游戏试玩' && <Playtest {...props} hidden={!!modal || props.blocked} />}
        {tab === '工作台' && (
          <div className="work">
            <div className="row">
              <h2 className="cut">{d.ws.name}</h2>
              <span className="spacer" />
              <button className="muted" onClick={() => show('试玩入口')}>
                <MonitorPlay />
                {d.target ? 'Godot' : d.ws.engine} {d.ws.version ? ' · 工程声明 ' + d.ws.version : ''}
              </button>
            </div>
            <Handoff {...props} job={handoff} />
            {shot ? (
              <div className="preview">
                <button className="hero" onClick={() => jump('成果审查')}>
                  {url && <img src={url} />}
                </button>
                <div className="row info">
                  <ScanLine />
                  <span title={shot.revision} className="cut">
                    {handoff && !related
                      ? handoff.image === shot.id
                        ? '返修前 · '
                        : '其他画面 · '
                      : ''}
                    {fileName(shot.name)} · {shot.width} × {shot.height} · {shot.entry}
                  </span>
                  <span className="spacer" />
                  <button onClick={() => jump('成果审查')}>
                    标注反馈 <ArrowUpRight />
                  </button>
                </div>
              </div>
            ) : (
              <div className="noShot">
                <PanelTop />
                <p>可收录项目图片，或在试玩时截图。</p>
                <div className="row">
                  <button className="outline" onClick={() => add()}>
                    选择图片
                  </button>
                  <button onClick={() => jump('项目文件')}>浏览工程</button>
                </div>
              </div>
            )}
            <div className="row sub">
              <h3>{task ? '当前事项' : '下一步'}</h3>
              <span className="spacer" />
              <button onClick={() => show(task ? '编辑事项' : '新建事项')}>
                {task ? <PenLine /> : <Plus />}
                {task ? '编辑' : '新建事项'}
              </button>
            </div>
            {task && (
              <div className="row">
                <span className="status">{task.status}</span>
                <b>{task.title}</b>
                <small>{task.milestone}</small>
              </div>
            )}
            <p>{next}</p>
            <div className="row">
              <button
                className="outline"
                onClick={() => {
                  props.openChat()
                  if (!p.draft)
                    patch({
                      draft:
                        '请检查当前工程和已有记录，' +
                        (task ? '继续「' + task.title + '」这项工作。' : '建议接下来最值得做的一件事。'),
                    })
                  else toast('请先处理对话中的草稿。')
                }}
              >
                让 Codex 继续 <ArrowUpRight />
              </button>
              {shot && (
                <button onClick={() => jump('成果审查')}>{decision?.choice || '审查画面'}</button>
              )}
            </div>
            {focusedJob && (
              <section className="jobResult">
                <div className="row jobResultTitle">
                  <Bot />
                  <b>本轮工作</b>
                  <span className="spacer" />
                  <span className="status">{states[focusedJob.status]}</span>
                  <button title="收起本轮工作" onClick={() => patch({ focusJob: '' })}>
                    <X />
                  </button>
                </div>
                <h3>{workName(focusedJob)}</h3>
                <p className="jobMeta">
                  {focusedJob.edition} · {focusedJob.entry} ·{' '}
                  {focusedJob.task
                    ? d.tasks.find((item) => item.id === focusedJob.task)?.title
                    : '未关联事项'}{' '}
                  · {time(focusedJob.time)}
                </p>
                {focusedJob.error && <p className="error">{focusedJob.error}</p>}
                {focusedJob.summary && (
                  <MarkdownView
                    text={focusedJob.summary}
                    workspace={id}
                    open={(file) => props.openFile(file, focusedJob.turn)}
                  />
                )}
                {!!focusedJob.evidence?.checks.length && (
                  <div className="jobChecks">
                    {focusedJob.evidence.checks.map((check, index) => (
                      <div className="row" key={index}>
                        <Check className={check.status === 'failed' ? 'bad' : 'accent'} />
                        <span className="cut">{check.name}</span>
                        <span className="spacer" />
                        <small>{check.status}</small>
                      </div>
                    ))}
                  </div>
                )}
                {!!focusedJob.evidence?.files.length && (
                  <div className="jobFiles">
                    <b>本轮涉及的文件</b>
                    {focusedJob.evidence.files
                      .filter((file) => imageFile.test(file) || textFile.test(file))
                      .slice(0, 20)
                      .map((file) => (
                        <button
                          key={file}
                          className="listRow"
                          onClick={() => props.openFile(file, focusedJob.turn)}
                        >
                          <FileCode2 />
                          <span className="cut">{file}</span>
                        </button>
                      ))}
                  </div>
                )}
                {!!focusedJob.evidence?.plan && (
                  <details className="jobPlan">
                    <summary>展开本轮计划</summary>
                    <pre>{focusedJob.evidence.plan}</pre>
                  </details>
                )}
                <div className="row">
                  <button
                    className="outline"
                    disabled={!focusedJob.thread || d.busy}
                    onClick={async () => {
                      await call('choose', { id, thread: focusedJob.thread })
                      props.openChat()
                    }}
                  >
                    回到相关对话
                  </button>
                  {focusedJob.mode === '自主制作' &&
                    d.tasks.some((t) => t.id === focusedJob.task && t.status === '待审查') && (
                      <small>事项已进入待审查，确认结果后可在制作计划中更新状态。</small>
                    )}
                </div>
              </section>
            )}
            <h3 className="sub">最近工作</h3>
            {[
              ...d.plays.map((r) => ({
                time: r.time,
                icon: Terminal,
                text: (r.test ? '测试 · ' : '试玩 · ') + r.entry,
                label: states[r.status],
                tab: '运行记录',
                job: undefined,
              })),
              ...d.jobs.map((j) => ({
                time: j.time,
                icon: GitBranch,
                text: j.title,
                label: states[j.status],
                tab: '版本变更',
                job: j,
              })),
              ...d.decisions.map((v) => ({
                time: v.time,
                icon: CheckCircle2,
                text: v.text || '画面审查',
                label: v.choice,
                tab: '成果审查',
                job: undefined,
              })),
              ...d.tasks.map((t) => ({
                time: t.updated,
                icon: Clock3,
                text: t.title,
                label: t.status,
                tab: '制作计划',
                job: undefined,
              })),
            ]
              .sort((a, b) => b.time - a.time)
              .slice(0, 6)
              .map((r, i) => (
                <button
                  key={i}
                  className="listRow"
                  onClick={() => (r.job ? props.viewJob(r.job) : jump(r.tab))}
                >
                  <r.icon />
                  <span className="cut">{r.text}</span>
                  <span className="spacer" />
                  <small>
                    {r.label}　{time(r.time)}
                  </small>
                </button>
              ))}
            {!d.tasks.length && !d.plays.length && !d.jobs.length && !d.decisions.length && (
              <p>从一次试玩或一条委托开始。</p>
            )}
          </div>
        )}
        {tab === '成果审查' && (
          <Review
            desk={d}
            patch={patch}
            send={async (r, overlay) => {
              props.openChat()
              await call('send', { id, text: r.text, review: r, overlay })
              toast('已发送画面和反馈')
            }}
            decide={async (choice, review) => {
              await call('decide', { id, choice, review })
              toast('已记录这张画面的决定')
            }}
            src={(image) => call('src', { id, image })}
            add={() => add()}
          />
        )}
        {tab === '制作计划' && (
          <div className="pad">
            <div className="row">
              <select value={group} onChange={(e) => setGroup(e.target.value)}>
                <option value="">全部里程碑</option>
                {[...new Set(d.tasks.map((t) => t.milestone).filter(Boolean))].map((g) => (
                  <option key={g}>{g}</option>
                ))}
              </select>
              <span className="spacer" />
              <button className="primary" onClick={() => show('新建事项')}>
                <Plus />
                新建事项
              </button>
            </div>
            {phases.map((phase) => {
              const list = d.tasks.filter((t) => t.status === phase && (!group || group === t.milestone))
              return (
                !!list.length && (
                  <section key={phase}>
                    <h4>{phase}</h4>
                    {list.map((t) => (
                      <div key={t.id} className="item">
                        <div className="row">
                          <strong>{t.title}</strong>
                          <small>{t.milestone}</small>
                          <span className="spacer" />
                          <button disabled={d.busy} onClick={() => selectTask(t)}>
                            继续
                          </button>
                          <button title="编辑事项" onClick={() => show('编辑:' + t.id)}>
                            <PenLine />
                          </button>
                        </div>
                        {t.notes && <p>{t.notes}</p>}
                      </div>
                    ))}
                  </section>
                )
              )
            })}
            {!group && d.jobs.some((j) => !j.task) && (
              <section>
                <h4>尚未归组的工作</h4>
                {d.jobs
                  .filter((j) => !j.task)
                  .map((j) => (
                    <div key={j.id} className="row item">
                      <button className="cut" onClick={() => props.viewJob(j)}>
                        <span className="cut">{workName(j)}</span>
                      </button>
                      <span className="spacer" />
                      <button disabled={d.busy} onClick={() => call('organize', { id, job: j.id })}>
                        收为事项
                      </button>
                    </div>
                  ))}
              </section>
            )}
            {!d.tasks.length && !d.jobs.length && (
              <p>添加一件想完成的小事，或让 Codex 根据当前工程给出建议。</p>
            )}
          </div>
        )}
        {tab === '运行记录' && (
          <div className="pad">
            <PlayButtons {...props} />
            <p>每个工程有独立的试玩数据目录。脚本自行写入的路径按项目逻辑处理。</p>
            {d.plays.map((r, i) => (
              <details className="record" key={r.id} open={i === 0}>
                <summary>
                  <span className={r.status}>{states[r.status]}</span>　{r.entry}　
                  <small>{time(r.time)}</small>
                </summary>
                <p>
                  {r.edition} · {r.revision} · PID {r.pid || '—'} · 退出码 {r.code ?? '—'}{' '}
                  {rev && r.revision !== rev && (r.targetId ?? id) === d.target?.id
                    ? '· 源码有变化，待复测'
                    : ''}
                </p>
                <pre>{r.log || '等待输出…'}</pre>
              </details>
            ))}
            {!log && <p>还没有运行记录。</p>}
          </div>
        )}
        {tab === '项目文件' && (
          <div className="pad">
            <input
              placeholder="搜索图片与文档"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
            <p>
              {d.contents.docs.length} 份文档 · {d.contents.images.length} 张图片{' '}
              {d.contents.truncated ? '· 扫描不完整' : ''} · 最多显示前 300 项
            </p>
            {files.map((f) => {
              const doc = d.contents.docs.includes(f)
              return (
                <button
                  key={f}
                  className="listRow"
                  title={doc ? f : '收录到审查 · ' + f}
                  onClick={async () =>
                    doc ? open(f, await call('document', { id, file: f }), true) : add(f)
                  }
                >
                  {doc ? <FileText /> : <Image />}
                  <span className="cut">{f}</span>
                </button>
              )
            })}
          </div>
        )}
        {tab === '版本变更' && (
          <div className="pad">
            <div className="row">
              <GitBranch />
              <b>{git?.branch || '未发现 Git 仓库'}</b>
              <small>{rev}</small>
              <span className="spacer" />
              {git && !git.root && (
                <button
                  className="outline"
                  onClick={async () => {
                    await call('init', { id })
                    refresh()
                  }}
                >
                  初始化 Git
                </button>
              )}
            </div>
            <p>{git?.error || git?.root}</p>
            <h4>工作目录 · {git?.files.length || 0} 项变化</h4>
            {git?.files.slice(0, 500).map((f) => (
              <button
                className="listRow"
                key={f.file}
                onClick={async () => open(f.file, await call('diff', { id, file: f.file }))}
              >
                <span className="accent">{f.status}</span>
                <span className="cut">{f.file}</span>
              </button>
            ))}
            {git && git.files.length > 500 && <p>仅显示前 500 项。</p>}
            <h4>Codex 执行记录</h4>
            <p>
              每次开始前保留常用源码的副本，可打开文件夹取回单个文件。星号表示达到采集上限。工作目录还可能包含外部修改和嵌套工程。
            </p>
            {d.jobs.map((j) => (
              <details className="record" key={j.id}>
                <summary>
                  <span className={j.status}>{states[j.status]}</span>　{j.title}　
                  <small>{time(j.time)}</small>
                </summary>
                <p>
                  {j.edition} · {j.entry} · {j.revision} · {d.tasks.find((t) => t.id === j.task)?.title}
                </p>
                <p>{j.error || j.summary}</p>
                <div className="row">
                  {j.revision && <button onClick={() => show('快照:' + j.id)}>比较与取回源码</button>}
                  {j.thread && (
                    <button disabled={d.busy} onClick={() => call('choose', { id, thread: j.thread })}>
                      打开对话
                    </button>
                  )}
                </div>
                <pre>{j.diff || '此轮没有返回差异，请核对工作目录。'}</pre>
              </details>
            ))}
          </div>
        )}
      </div>
      {modal.startsWith('快照:') && <Snapshot id={id} job={modal.slice(3)} close={close} />}
      {modal === '详情' && (
        <Modal title={detail.title} close={close}>
          {detail.markdown ? (
            <MarkdownView text={detail.body} workspace={id} open={(file) => props.openFile(file)} />
          ) : (
            <Diff body={detail.body} />
          )}
        </Modal>
      )}
      {(modal === '新建事项' || modal === '编辑事项' || modal.startsWith('编辑:')) && (
        <TaskEditor
          show={show}
          desk={d}
          task={modal === '编辑事项' ? task : d.tasks.find((t) => '编辑:' + t.id === modal)}
        />
      )}
      {modal === '试玩入口' && (
        <Modal title="工程与试玩入口" close={close}>
          <p>{d.target?.cwd ?? d.ws.cwd}</p>
          <label>
            版本用途
            <select
              value={p.edition}
              disabled={d.busy}
              onChange={(e) => patch({ edition: e.target.value as typeof p.edition })}
            >
              {editions.map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
          <label>
            场景
            <select value={p.scene} disabled={d.busy} onChange={(e) => patch({ scene: e.target.value })}>
              <option value="">完整游戏 · {d.target?.mainScene || '默认入口'}</option>
              {d.target?.scenes.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          {!!p.scene && (
            <div className="row">
              <input
                placeholder="为这个入口命名"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
              <button
                disabled={!name.trim()}
                onClick={() => {
                  patch({
                    entries: [
                      ...p.entries.filter((e) => e.scene !== p.scene),
                      { name: name.trim(), scene: p.scene },
                    ],
                  })
                  setName('')
                }}
              >
                保存入口
              </button>
            </div>
          )}
          {p.entries.map((e) => (
            <div className="row" key={e.scene}>
              <button disabled={d.busy} onClick={() => patch({ scene: e.scene })}>
                {e.name}
              </button>
              <small>{e.scene}</small>
              <span className="spacer" />
              <button onClick={() => patch({ entries: p.entries.filter((i) => i !== e) })}>移除</button>
            </div>
          ))}
          <label>
            Headless 测试
            <select value={p.test} onChange={(e) => patch({ test: e.target.value })}>
              <option value="">选择工程中的独立脚本</option>
              {d.target?.tests.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
          <div className="row">
            <button
              className="outline"
              disabled={!p.test || !!isPlaying(d)}
              onClick={async () => {
                close()
                jump('运行记录')
                await call('play', { id, test: true, target: d.target?.id })
              }}
            >
              <FlaskConical />
              运行测试
            </button>
            <span className="spacer" />
            <button className="primary" onClick={close}>
              完成
            </button>
          </div>
        </Modal>
      )}
    </main>
  )
}
