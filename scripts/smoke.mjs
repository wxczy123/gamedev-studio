import assert from 'node:assert/strict'
import { cp, mkdir, mkdtemp } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { _electron as electron } from 'playwright-core'

await mkdir('.lab', { recursive: true })
const profile = await mkdtemp(resolve('.lab/smoke-'))
const errors = []
const first = '星灯海岸'
const second = '双项目测试'
const note = '下次检查塔前提示'
const comment = '图标保留，修改文字'
console.log('回归目录', profile)

async function launch(check) {
  const run = await electron.launch({
    executablePath: createRequire(import.meta.url)('electron'),
    args: ['.'],
    env: { ...process.env, STUDIO_PROFILE: profile },
    timeout: 20000,
  })
  const page = await run.firstWindow()
  page.setDefaultTimeout(12000)
  page.on('pageerror', (e) => errors.push(e.message))
  const click = (name) => page.getByRole('button', { name, exact: true }).first().click()
  const project = page.locator('nav .project')
  const draft = page.locator('.compose textarea')
  const ready = async (name) => {
    await project.getByText(name, { exact: true }).waitFor()
    await draft.waitFor()
  }
  const state = () =>
    page.evaluate(async () => {
      const call = window.studio.call
      const hub = await call('hub', {})
      const id = hub.projects.find((p) => p.id === hub.active).active
      return call('desk', { id })
    })
  try {
    assert.equal(await run.evaluate(({ app }) => app.getPath('userData')), profile)
    await check({ page, run, project, click, ready, draft, state })
    assert.deepEqual(errors, [])
  } catch (e) {
    await page.screenshot({ path: join(profile, 'error.png') })
    console.error((await page.locator('body').innerText()).slice(-500))
    throw e
  } finally {
    await run.close()
  }
}

await launch(async ({ page, click, ready, state, draft, project }) => {
  await page.locator('.toast').waitFor({ state: 'hidden' })
  await click('体验示例 · 星灯海岸')
  await ready(first)
  const a = await state()
  assert(a.ws.cwd.startsWith(profile))
  assert.equal(a.prefs.test, 'tests/smoke.gd')
  await click('运行记录')
  await click('测试')
  let play
  const deadline = Date.now() + 60000
  do {
    await delay(300)
    play = (await state()).plays[0]
  } while ((!play || ['starting', 'running'].includes(play.status)) && Date.now() < deadline)
  assert(play, '没有收到运行记录')
  assert.equal(play.status, 'exited', play.log)
  assert.equal(play.code, 0)
  assert.match(play.log, /Beacon: 14 passed, 0 failed/)
  await draft.fill(note)
  await click('成果审查')
  await page.getByLabel('审样反馈').fill(comment)
  await page.locator('canvas').click({ position: { x: 25, y: 25 } })
  const marked = await state()
  assert.equal(marked.prefs.feedback[marked.prefs.image]?.marks.length, 1)
  await project.click()
  await click('新建项目')
  await page.getByPlaceholder('输入游戏名称').fill(second)
  await page.getByLabel('项目模板').selectOption('sample')
  await click('在 Studio 示例目录创建')
  await ready(second)
  const b = await state()
  assert.notEqual(a.ws.id, b.ws.id)
  assert.notEqual(a.ws.cwd, b.ws.cwd)
  assert.equal(await draft.inputValue(), '')
  assert.deepEqual(b.prefs.feedback, {})
  assert.equal(b.plays.length, 0)
  assert.equal(b.jobs.length, 0)
  await draft.fill(second)
  assert.equal((await state()).prefs.draft, second)
})

await launch(async ({ page, run, project, ready, draft, state, click }) => {
  await ready(second)
  assert.equal(await draft.inputValue(), second)
  await run.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(960, 620))
  await page.waitForFunction(() => innerWidth === 960 && innerHeight === 620)
  await page.screenshot({ path: join(profile, 'narrow.png') })
  const overflow = await page.evaluate(() =>
    [...document.querySelectorAll('html,body,.shell,header,.body,footer,.rightPane')]
      .filter((el) => el.scrollWidth > el.clientWidth + 1)
      .map((el) => el.tagName + '.' + el.className),
  )
  assert.deepEqual(overflow, [])
  await click('启动游戏')
  await page.locator('.gameViewport').waitFor()
  await page.getByText('截图反馈', { exact: true }).filter({ visible: true }).waitFor()
  await page.waitForFunction(() => !document.querySelector('.gameStage .primary')?.disabled, undefined, {
    timeout: 60000,
  })
  const docked = (await state()).docked
  assert(docked)
  await project.click()
  await page.locator('.projectList').filter({ hasText: first }).click()
  await ready(first)
  assert.equal(await draft.inputValue(), note)
  assert.equal(await page.getByLabel('审样反馈').inputValue(), comment)
  const d = await state()
  assert(!d.docked)
  assert.equal(d.prefs.feedback[d.prefs.image].marks.length, 1)
  assert.equal(d.plays[0].status, 'exited')
  assert.equal(d.jobs.length, 0)
  await page.screenshot({ path: join(profile, 'restored.png') })
  await project.click()
  await page.locator('.projectList').filter({ hasText: second }).click()
  await ready(second)
  assert.equal((await state()).docked, docked)
  await delay(1500)
  await click('截图反馈')
  await page.locator('canvas').waitFor()
  const captured = (await state()).shots[0]
  assert.equal(captured.run, docked)
  assert(captured.width > 100 && captured.height > 100)
  await click('停止')

  // Replace only the OS folder picker. Creation, discovery and switching still use Studio's UI and IPC.
  const pick = (path) =>
    run.evaluate(({ dialog }, folder) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] })
    }, path)
  const blank = '空白游戏'
  const root = join(profile, blank)
  await pick(profile)
  await project.click()
  await click('新建项目')
  await page.getByPlaceholder('输入游戏名称').fill(blank)
  await page.getByLabel('项目模板').selectOption('godot')
  await click('选择存放位置并创建')
  await ready(blank)
  assert.equal((await state()).ws.cwd, root)
  const copy = join(root, 'builds', '独立副本')
  await cp(resolve('samples/Beacon'), copy, { recursive: true })
  await pick(root)
  await project.click()
  await click('打开已有项目')
  await page.locator('.projectList').first().waitFor({ state: 'hidden' })
  await page.locator('header .version').click()
  await page.locator('.projectList').filter({ hasText: '独立副本' }).click()
  await page.locator('header .version').filter({ hasText: '独立副本' }).waitFor()
  const imported = await state()
  assert.equal(imported.ws.cwd, copy)
  assert(imported.contents.tests.includes('tests/smoke.gd'))
  assert.equal(imported.prefs.draft, '')
})

console.log('Electron 已通过双项目隔离、Godot headless、重启恢复、窄窗和多副本回归')
