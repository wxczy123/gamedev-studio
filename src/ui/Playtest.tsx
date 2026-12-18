import { useLayoutEffect, useRef } from 'react'
import {
  Gamepad2,
  Play,
  FlaskConical,
  Camera,
  Square,
  Terminal,
  ArrowLeft,
  ListPlus,
} from 'lucide-react'
import type { Desk, Job } from '../shared'
import { call, states, type Actions } from './common'
import { workName } from '../artifacts'

export const isPlaying = (d: Desk) => d.plays.find((x) => ['running', 'starting'].includes(x.status))

export function Handoff({ desk, patch, suggest, show, job }: Actions & { job?: Job }) {
  const {
    prefs,
    target,
    ws: { id },
  } = desk
  const run = isPlaying(desk)
  const delivery = job?.delivery
  const entry = delivery?.scene || prefs.scene || target?.mainScene
  const last = job && desk.plays.find((play) => play.job === job.id)
  const sceneMissing =
    !!delivery &&
    (!target?.scenes.includes(delivery.scene) ||
      job?.targetId !== target.id ||
      (!!delivery.test && !target.tests.includes(delivery.test)))
  async function start(test: boolean) {
    if (!desk.engine) return show('设置')
    await call('play', {
      id,
      test,
      embedded: !test,
      target: target?.id,
      job: delivery ? job?.id : undefined,
    })
    patch({ tab: test ? '运行记录' : '游戏试玩' })
  }
  if (!target && !job && !desk.godotCount) return null
  return (
    <section className="handoff">
      <div className="row">
        <Gamepad2 className="accent" />
        <strong className="cut">{delivery?.title || (job ? workName(job) : '游戏试玩')}</strong>
        <span className="spacer" />
        {job && <small>委托{states[job.status]}</small>}
      </div>
      {target && (
        <small title={target.cwd}>
          {delivery ? 'Codex 交付 · 当前文件' : prefs.scene ? '手选场景' : '工程自动识别'}
          {' · '}
          {target.relative === '.' ? '' : target.relative + '/'}
          {entry || '未设置主场景'}
        </small>
      )}
      {delivery && (
        <>
          <p>
            <b>操作</b>
            {delivery.controls}
          </p>
          <p>
            <b>验收</b>
            {delivery.goal}
          </p>
        </>
      )}
      {job?.deliveryIssue && <p className="orange">{job.deliveryIssue}</p>}
      {sceneMissing && <p className="orange">交付入口已变化，请核对工程并补交。</p>}
      <div className="row handoffActions">
        {run ? (
          <button
            className="primary"
            onClick={() => patch({ tab: run.embedded ? '游戏试玩' : '运行记录' })}
          >
            <Gamepad2 />
            {run.embedded ? '回到试玩' : '查看运行'}
          </button>
        ) : target && entry ? (
          <button className="primary" disabled={sceneMissing} onClick={() => start(false)}>
            <Play fill="currentColor" />
            启动游戏
          </button>
        ) : target || desk.godotCount > 1 ? (
          <button className="outline" onClick={() => show(target ? '试玩入口' : '工程')}>
            {target ? '选择场景' : '选择工程'}
          </button>
        ) : null}
        {delivery?.test && (
          <button
            className="outline"
            title={delivery.test}
            disabled={!!run || sceneMissing}
            onClick={() => start(true)}
          >
            <FlaskConical />
            复测
          </button>
        )}
        {last && (
          <button onClick={() => patch({ tab: '运行记录' })}>
            {last.test ? '测试' : '试玩'} · {states[last.status]}
          </button>
        )}
        {target && (!delivery || sceneMissing) && (
          <button
            disabled={desk.busy}
            onClick={() =>
              suggest(
                '请核对当前 Godot 工程' +
                  target.relative +
                  '，仅补交可用的 Studio 试玩单，包含操作、验收目标和已有测试。无需改文件。',
              )
            }
          >
            请 Codex 补交入口
          </button>
        )}
        {job && !job.task && (
          <button disabled={desk.busy} onClick={() => call('organize', { id, job: job.id })}>
            <ListPlus />
            收为事项
          </button>
        )}
      </div>
    </section>
  )
}

export function Playtest({ desk, patch, hidden }: Actions & { hidden: boolean }) {
  const viewport = useRef<HTMLDivElement>(null)
  const id = desk.ws.id
  const run = desk.plays.find((r) => r.id === desk.docked)
  const delivery = desk.jobs.find((j) => j.id === run?.job)?.delivery
  useLayoutEffect(() => {
    const node = viewport.current
    if (hidden || !node || !run || run.status !== 'running') return
    const send = (hide = false) => {
      const { x, y, width, height } = node.getBoundingClientRect()
      void call('viewport', {
        id,
        run: run.id,
        bounds: hide || !width || !height ? undefined : { x, y, width, height },
      })
    }
    const observer = new ResizeObserver(() => send())
    observer.observe(node)
    if (node.parentElement) observer.observe(node.parentElement)
    send()
    return () => {
      observer.disconnect()
      send(true)
    }
  }, [hidden, id, run?.id, run?.status, delivery?.controls])
  const back = () => patch({ tab: '工作台' })
  const logs = () => patch({ tab: '运行记录' })
  if (!run)
    return (
      <div className="pad">
        <h3>试玩已结束</h3>
        <p>{desk.plays[0]?.log.trim().split('\n').at(-1)}</p>
        <div className="row">
          <button className="outline" onClick={back}>
            返回工作台
          </button>
          <button onClick={logs}>查看运行记录</button>
        </div>
      </div>
    )
  return (
    <div className="gameStage column">
      <div className="row">
        <button title="返回工作台" onClick={back}>
          <ArrowLeft />
        </button>
        <b className="cut" title={run.target}>
          {delivery?.title || run.entry}
        </b>
        <span className="spacer" />
        <button title="运行日志" onClick={logs}>
          <Terminal />
        </button>
        <button
          className="primary"
          disabled={run.status !== 'running'}
          onClick={async () => {
            const shot = await call('image', { id, run: run.id })
            if (shot) patch({ image: shot.id, tab: '成果审查' })
          }}
        >
          <Camera />
          截图反馈
        </button>
        <button title="停止试玩" onClick={() => call('stop', { id, run: run.id })}>
          <Square />
        </button>
      </div>
      <div className="gameArea">
        <div ref={viewport} className="gameViewport">
          正在准备 Godot 画面…
        </div>
      </div>
      <div className="gameHint">
        <b>点击画面操作</b>　{delivery?.controls || desk.tasks.find((t) => t.id === run.task)?.notes}
        {delivery && <p>{delivery.goal}</p>}
      </div>
    </div>
  )
}
