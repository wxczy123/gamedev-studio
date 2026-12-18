import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, renameSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { canonical, Store } from '../src/main/store'
import { Collaboration } from '../src/main/collaboration'
import type { Copy } from '../src/engine/types'

function fixture(t: TestContext) {
  const lab = resolve('.lab')
  mkdirSync(lab, { recursive: true })
  const dir = mkdtempSync(join(lab, 'store-'))
  const home = join(dir, 'state')
  const copy = (root: string, relative = '.'): Copy => {
    const folder = join(dir, root, relative)
    mkdirSync(folder, { recursive: true })
    return { cwd: canonical(folder), name: '同名工程', engine: 'Godot', relative }
  }
  let db = new Store(home)
  t.after(() => {
    db.close()
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
  })
  return {
    db,
    copy,
    reopen() {
      db.close()
      db = new Store(home)
      return db
    },
  }
}

test('Reopening keeps project, copy, feedback and thread drafts isolated by real path', (t) => {
  const { db, copy, reopen } = fixture(t)
  const main = copy('海岸')
  const variant = copy('海岸', 'builds/审样')
  const second = copy('另一项目')
  const first = db.register(main.cwd, [main, variant])
  const [a, b] = first.copies
  const other = db.register(second.cwd, [second])
  const draft = { text: '字号偏小', marks: [{ x: 0.2, y: 0.1, w: 0.3, h: 0.4 }] }
  const prefs = db.data(b.id).prefs
  prefs.draft = '继续修改'
  prefs.feedback.shot = draft
  prefs.thread = 'thread-a'
  prefs.scene = 'lantern.tscn'
  db.save(b.id)
  assert.throws(() => db.select(other.id, b.id))
  assert.equal(db.active, other.id)
  db.select(first.id, b.id)
  const restored = reopen()
  assert.equal(restored.active, first.id)
  const scanned = restored.register(main.cwd, [variant, main])
  assert.equal(scanned.id, first.id)
  assert.equal(scanned.active, b.id)
  assert.deepEqual(restored.data(b.id).prefs, prefs)
  for (const id of [a.id, other.active]) {
    const separate = restored.data(id).prefs
    assert.equal(separate.thread, '')
    assert.equal(separate.draft, '')
    assert.deepEqual(separate.feedback, {})
    assert.notEqual(restored.dir(id, 'runs'), restored.dir(b.id, 'runs'))
  }
})

test('Replacing a project at the same path cannot inherit a previous thread', (t) => {
  const { db, copy } = fixture(t)
  const ws = copy('旧目录')
  const old = db.register(ws.cwd, [ws]).active
  db.data(old).prefs.thread = 'previous-thread'
  renameSync(ws.cwd, ws.cwd + '-备份')
  mkdirSync(ws.cwd)
  assert.throws(() => db.workspace(old))
  const next = db.register(ws.cwd, [ws]).active
  assert.notEqual(old, next)
  assert.equal(db.data(next).prefs.thread, '')
})

test('An old screenshot cannot rebind its task to a free conversation', async (t) => {
  const { db, copy } = fixture(t)
  const ws = copy('审查')
  const { active } = db.register(ws.cwd, [ws])
  db.set('cli', join(ws.cwd, 'missing.exe'))
  const ai = new Collaboration(db, () => {})
  t.after(() => ai.close())
  const data = db.data(active)
  data.prefs.thread = 'free'
  data.tasks.push({
    id: 'intro',
    title: '序章',
    thread: 'original',
    milestone: '',
    notes: '',
    status: '待审查',
    updated: 0,
  })
  data.shots.push({
    id: 'frame',
    task: 'intro',
    time: 0,
    edition: '审样版',
    revision: '',
    entry: 'main.tscn',
    width: 10,
    height: 10,
    file: 'frame.png',
    name: '场景',
  })
  for (const task of ['', 'other']) {
    data.prefs.task = task
    await assert.rejects(ai.send(active, '返修', { text: '返修', image: 'frame', marks: [] }), /序章/)
  }
  assert.equal(data.jobs.length, 0)
  assert.equal(data.prefs.thread, 'free')
  assert.equal(data.tasks[0].thread, 'original')
})

test('Restart marks running jobs and playtests unknown and preserves final outcomes', (t) => {
  const { db, copy, reopen } = fixture(t)
  const main = copy('灯塔')
  const { active } = db.register(main.cwd, [main])
  const records = db.data(active)
  const context = {
    time: Date.now(),
    task: '点灯',
    revision: 'abc123',
    entry: 'coast.tscn',
    edition: '主工程',
  }
  for (const status of ['starting', 'running', 'failed', 'exited', 'stopped'] as const) {
    records.plays.push({ ...context, id: status, test: false, log: '保留日志', status })
  }
  for (const status of ['starting', 'inProgress', 'completed', 'failed', 'interrupted'] as const) {
    records.jobs.push({ ...context, id: status, thread: 't', turn: status, title: '测试', status })
  }
  db.save(active)
  const state = reopen().data(active)
  assert.deepEqual(
    state.plays.map((p) => p.status),
    ['unknown', 'unknown', 'failed', 'exited', 'stopped'],
  )
  assert.deepEqual(
    state.jobs.map((j) => j.status),
    ['unknown', 'unknown', 'completed', 'failed', 'interrupted'],
  )
  assert.equal(state.plays[1].log, '保留日志')
  assert.equal(state.jobs[1].turn, 'inProgress')
  assert.deepEqual(reopen().data(active), state)
})
