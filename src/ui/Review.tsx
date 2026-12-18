import { useEffect, useEffectEvent, useRef, useState, type PointerEvent } from 'react'
import {
  Check,
  ChevronsLeftRight,
  CircleDashed,
  Columns2,
  History,
  ImagePlus,
  MousePointer2,
  RotateCcw,
  Send,
  Undo2,
} from 'lucide-react'
import {
  decisions,
  type Decision,
  type Desk,
  type Mark,
  type Prefs,
  type Review as Feedback,
  type ReviewDraft,
  type Shot,
} from '../shared'
import './review.css'

interface Props {
  desk: Desk
  patch(p: Partial<Prefs>): void
  send(r: Feedback, overlay?: string): Promise<void>
  decide(choice: Decision['choice'], draft: Feedback): Promise<void>
  add(): void
  src(shotId: string): Promise<string>
}

const options = [Check, CircleDashed, RotateCcw]
const date = new Intl.DateTimeFormat('zh-CN', {
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
})

function usePhoto(id: string, src: Props['src']) {
  const [state, set] = useState<{ id: string; url?: string; error?: string }>()
  const load = useEffectEvent(src)
  useEffect(() => {
    if (!id) {
      set(undefined)
      return
    }
    let active = true
    load(id).then(
      (url) => {
        if (active) set({ id, url })
      },
      (error) => {
        if (active) set({ id, error: String(error) })
      },
    )
    return () => {
      active = false
    }
  }, [id])
  return state?.id === id ? state : undefined
}

type Point = Pick<Mark, 'x' | 'y'>

function position(e: PointerEvent<HTMLCanvasElement>): Point {
  const bounds = e.currentTarget.getBoundingClientRect()
  const clamp = (n: number) => Math.min(1, Math.max(0, n))
  return {
    x: clamp((e.clientX - bounds.left) / bounds.width),
    y: clamp((e.clientY - bounds.top) / bounds.height),
  }
}

function selection(from: Point, e: PointerEvent<HTMLCanvasElement>): Mark {
  const to = position(e)
  const w = Math.abs(to.x - from.x)
  const h = Math.abs(to.y - from.y)
  if (w * e.currentTarget.clientWidth < 5 || h * e.currentTarget.clientHeight < 5) {
    return { ...from, w: 0, h: 0 }
  }
  return { x: Math.min(from.x, to.x), y: Math.min(from.y, to.y), w, h }
}

function drawMarks(ctx: CanvasRenderingContext2D, marks: Mark[]) {
  const { width, height } = ctx.canvas
  const unit = Math.max(width, height) / 800
  ctx.lineJoin = 'round'
  ctx.font = 'bold ' + unit * 14 + 'px sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  marks.forEach(({ x, y, w, h }, index) => {
    const left = x * width
    const top = y * height
    ctx.beginPath()
    if (w === 0) ctx.arc(left, top, 8 * unit, 0, Math.PI * 2)
    else ctx.rect(left, top, w * width, h * height)
    ctx.strokeStyle = '#31131d99'
    ctx.lineWidth = 5 * unit
    ctx.stroke()
    ctx.strokeStyle = '#ff5466'
    ctx.lineWidth = 3 * unit
    ctx.stroke()
    const radius = (index >= 99 ? 16 : 12) * unit
    const labelX = Math.max(radius, Math.min(width - radius, left + radius))
    const labelY = top > radius * 2 ? top - radius : Math.min(height - radius, top + radius)
    ctx.beginPath()
    ctx.arc(labelX, labelY, radius, 0, Math.PI * 2)
    ctx.fillStyle = '#df2548'
    ctx.fill()
    ctx.fillStyle = 'white'
    ctx.fillText(String(index + 1), labelX, labelY + unit)
  })
}

function overlay(image: HTMLImageElement, marks: Mark[]) {
  const canvas = document.createElement('canvas')
  const scale = Math.min(
    1,
    4096 / Math.max(image.naturalWidth, image.naturalHeight),
    Math.sqrt(7_000_000 / (image.naturalWidth * image.naturalHeight)),
  )
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
  const ctx = canvas.getContext('2d')
  if (!ctx) throw Error('无法生成标注图，请重试。')
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
  drawMarks(ctx, marks)
  return canvas.toDataURL('image/png')
}

function ShotSelect({
  label,
  shots,
  selected,
  choose,
}: {
  label: string
  shots: Shot[]
  selected: Shot
  choose(id: string): void
}) {
  return (
    <select
      className="rv-select"
      aria-label={label}
      value={selected.id}
      title={selected.name + ' · ' + date.format(selected.time)}
      onChange={(e) => choose(e.target.value)}
    >
      {shots.map((s) => (
        <option key={s.id} value={s.id}>
          {s.name} · {date.format(s.time)}
        </option>
      ))}
    </select>
  )
}

export function Review(props: Props) {
  const { desk, add } = props
  const shot = desk.shots.find((s) => s.id === desk.prefs.image) ?? desk.shots[0]
  if (!shot)
    return (
      <div className="rv-empty">
        <ImagePlus size={30} />
        <strong>还没有审样画面</strong>
        <span>试玩时截取游戏画面，或从电脑选择一张图片。</span>
        <button className="primary" onClick={add}>
          收录图片
        </button>
      </div>
    )
  return <Editor key={shot.id} {...props} shot={shot} />
}

function Editor({ desk, patch, send, decide, add, src, shot }: Props & { shot: Shot }) {
  const { prefs, shots } = desk
  const history = desk.decisions.filter((d) => d.image === shot.id)
  const [baseId, setBase] = useState('')
  const [split, setSplit] = useState(50)
  const [drag, setDrag] = useState<Mark>()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [record, setRecord] = useState<Decision>()
  const canvas = useRef<HTMLCanvasElement>(null)
  const image = useRef<HTMLImageElement>(null)
  const anchor = useRef<Point | null>(null)
  const alternatives = shots.filter((s) => s.id !== shot.id)
  const base = alternatives.find((s) => s.id === baseId)
  const current = usePhoto(shot.id, src)
  const before = usePhoto(base?.id ?? '', src)
  const { text, marks } = prefs.feedback[shot.id] ?? { text: '', marks: [] }
  const aspect = shot.width / shot.height
  const task = desk.tasks.find((t) => t.id === shot.task)
  const imageError = current?.error ?? before?.error
  const canSend = Boolean(current?.url && text.trim() && !pending)

  useEffect(() => {
    const ctx = canvas.current?.getContext('2d')
    if (!ctx) return
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height)
    drawMarks(ctx, record?.marks ?? (drag ? [...marks, drag] : marks))
  }, [marks, drag, current?.url, base, record])

  function edit(draft: Partial<ReviewDraft>) {
    patch({ feedback: { ...prefs.feedback, [shot.id]: { text, marks, ...draft } } })
    setError('')
    setNotice('')
  }

  async function submit(choice?: Decision['choice']) {
    if (pending || (!choice && !canSend)) return
    setPending(true)
    setError('')
    setNotice('')
    const review = { text, marks, image: shot.id }
    try {
      if (choice) {
        await decide(choice, review)
        setNotice('已记录 · ' + choice)
      } else {
        const original = image.current
        if (!original?.naturalWidth) throw Error('图片正在加载，请稍候。')
        await send(review, marks.length ? overlay(original, marks) : undefined)
        setNotice('已发送反馈')
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setPending(false)
    }
  }

  function compare() {
    const match = alternatives.find(
      (s) =>
        s.time < shot.time &&
        s.width === shot.width &&
        s.height === shot.height &&
        s.entry === shot.entry,
    )
    setBase(base ? '' : (match ?? alternatives[0]).id)
    setRecord(undefined)
    setSplit(50)
    setDrag(undefined)
    anchor.current = null
  }

  const different: string[] = []
  if (base) {
    if (shot.entry !== base.entry) different.push('入口')
    if (shot.width !== base.width || shot.height !== base.height) different.push('尺寸')
    if (shot.edition !== base.edition) different.push('工程版本')
  }
  return (
    <div className="rv-review">
      <div className="rv-top">
        <ShotSelect
          label="当前画面"
          shots={shots}
          selected={shot}
          choose={(image) => patch({ image })}
        />
        <button onClick={add} title="从电脑选择图片">
          <ImagePlus />
          收录图片
        </button>
        <button
          aria-pressed={!!base}
          disabled={!alternatives.length}
          title={alternatives.length ? '拖动分隔线对比两张原图' : '再收录一张图片即可对比'}
          onClick={compare}
        >
          <Columns2 />
          {base ? '退出对比' : '对比'}
        </button>
      </div>

      <div className="rv-meta">
        <span>{shot.edition}</span>
        <span className="rv-cut" title={shot.entry}>
          {shot.entry}
        </span>
        <span>
          {shot.width} × {shot.height}
        </span>
        <span className="rv-cut" title={shot.revision}>
          {shot.revision}
        </span>
      </div>
      {base && (
        <div className="rv-compare">
          <div className="rv-row">
            <span>左侧参照</span>
            <ShotSelect label="参照画面" shots={alternatives} selected={base} choose={setBase} />
            <span className="rv-cut" title={base.entry}>
              {base.entry}
            </span>
            <span>
              {base.width} × {base.height}
            </span>
          </div>
          <div className="rv-row">
            <span className="rv-cut" title={base.revision}>
              {base.edition} · {base.revision}
            </span>
            {different.length ? (
              <span className="rv-warn">{different.join('、')}不同，仅供参考</span>
            ) : (
              <span>{base.run && shot.run ? '入口与尺寸相同' : '含导入图片，拍摄条件待核实'}</span>
            )}
          </div>
        </div>
      )}

      <div className="rv-stage">
        {imageError ? (
          <span className="rv-warn">{imageError}</span>
        ) : !current?.url || (base && !before?.url) ? (
          <span>正在读取画面…</span>
        ) : (
          <div
            className="rv-frame"
            style={{ aspectRatio: aspect, width: 'min(100cqw, ' + aspect * 100 + 'cqh)' }}
          >
            <img ref={image} src={current.url} alt={shot.name} draggable={false} />
            {base ? (
              <>
                <img
                  src={before?.url}
                  alt={base.name}
                  draggable={false}
                  style={{ clipPath: 'inset(0 ' + (100 - split) + '% 0 0)' }}
                />
                <div className="rv-divider" style={{ left: split + '%' }}>
                  <ChevronsLeftRight />
                </div>
                <input
                  aria-label="对比位置"
                  type="range"
                  min="0"
                  max="100"
                  value={split}
                  onChange={(e) => setSplit(Number(e.target.value))}
                />
              </>
            ) : (
              <canvas
                ref={canvas}
                aria-label="点击标记或拖动框选"
                width={Math.round(1600 * Math.min(1, aspect))}
                height={Math.round(1600 / Math.max(1, aspect))}
                onPointerDown={(e) => {
                  if (record || !e.isPrimary || e.button !== 0 || marks.length >= 200) return
                  e.currentTarget.setPointerCapture(e.pointerId)
                  anchor.current = position(e)
                }}
                onPointerMove={(e) => {
                  if (anchor.current && e.isPrimary) setDrag(selection(anchor.current, e))
                }}
                onPointerUp={(e) => {
                  if (!anchor.current || !e.isPrimary) return
                  const mark = selection(anchor.current, e)
                  anchor.current = null
                  setDrag(undefined)
                  edit({ marks: [...marks, mark] })
                }}
                onLostPointerCapture={() => {
                  anchor.current = null
                  setDrag(undefined)
                }}
              />
            )}
          </div>
        )}
      </div>

      <div className="rv-tools">
        {record ? (
          <>
            <History />
            <span>
              {date.format(record.time)} · {record.choice}
            </span>
            <button onClick={() => setRecord(undefined)}>返回草稿</button>
          </>
        ) : base ? (
          <>
            <ChevronsLeftRight />
            <span>左侧参照 · 右侧当前</span>
            <button onClick={compare}>标注当前图</button>
          </>
        ) : (
          <>
            <MousePointer2 />
            <span>
              {marks.length >= 200
                ? '已达 200 处标注上限'
                : marks.length
                  ? '已标注 ' + marks.length + ' 处'
                  : '点击标记，拖动框选'}
            </span>
            <button disabled={!marks.length} onClick={() => edit({ marks: marks.slice(0, -1) })}>
              <Undo2 />
              撤销
            </button>
          </>
        )}
        {task && (
          <span className="rv-cut rv-task" title={task.title}>
            {task.title}
          </span>
        )}
      </div>

      {record ? (
        <div className="rv-compose rv-past">{record.text || '本次仅记录了决定'}</div>
      ) : (
        <div className="rv-compose">
          <textarea
            aria-label="审样反馈"
            maxLength={10000}
            rows={3}
            value={text}
            placeholder="描述这张图里想保留或修改的地方…"
            onChange={(e) => edit({ text: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && e.ctrlKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                void submit()
              }
            }}
          />
          <div className="rv-actions">
            {decisions.map((choice, i) => {
              const Icon = options[i]
              return (
                <button
                  key={choice}
                  disabled={pending || !current?.url}
                  aria-pressed={history[0]?.choice === choice}
                  title={'记录本图审样决定 · ' + choice}
                  onClick={() => submit(choice)}
                >
                  <Icon />
                  {choice}
                </button>
              )
            })}
            <button
              className="primary"
              disabled={!canSend}
              title="发送当前原图、标注和反馈给 Codex · Ctrl+Enter"
              onClick={() => submit()}
            >
              <Send />
              {desk.busy ? '追加反馈' : '发送给 Codex'}
            </button>
          </div>
          {error && (
            <div role="alert" className="rv-warn">
              {error}
            </div>
          )}
          {notice && (
            <span className="rv-notice" role="status">
              {notice}
            </span>
          )}
        </div>
      )}

      {history.length > 0 && (
        <details className="rv-history">
          <summary>
            <History />
            审样记录 · {history.length}
            <span>
              {history[0].choice} · {date.format(history[0].time)}
            </span>
          </summary>
          {history.map((d) => (
            <div key={d.id} className="rv-record">
              <div className="rv-row">
                <strong>{d.choice}</strong>
                <span>{date.format(d.time)}</span>
                <button
                  onClick={(e) => {
                    setBase('')
                    setRecord(d)
                    e.currentTarget.closest('details')?.removeAttribute('open')
                  }}
                >
                  查看记录 · {d.marks.length} 处
                </button>
              </div>
              {d.text && <p>{d.text}</p>}
            </div>
          ))}
        </details>
      )}
    </div>
  )
}
