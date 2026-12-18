import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import {
  baselineFiles,
  compareBaseline,
  checkpoint,
  diff,
  localFile,
  seedGit,
  status,
} from '../src/main/version'

async function fixture(t: TestContext) {
  const lab = resolve('.lab')
  await mkdir(lab, { recursive: true })
  const root = await mkdtemp(join(lab, 'version-'))
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 3 }))
  const main = join(root, '星灯 海岸')
  const copy = join(main, '灯塔 审样')
  await mkdir(copy, { recursive: true })
  for (const folder of [main, copy]) {
    await writeFile(join(folder, 'project.godot'), 'config_version=5\n')
    await writeFile(join(folder, '目标 提示.gd'), 'var title = "收集星光"\n')
  }
  await seedGit(main)
  return { main, copy, snapshot: join(root, 'snapshot') }
}

test('Git returns Chinese paths and precise diffs relative to the selected nested workspace', async (t) => {
  const { main, copy } = await fixture(t)
  const name = '目标 提示.gd'
  await writeFile(join(main, name), 'var title = "正式版手改"\n')
  await writeFile(join(copy, name), 'var title = "试验版手改"\n')
  await writeFile(join(copy, '新建 说明.md'), '未跟踪的内容\n')
  const changes = await status(copy)
  assert.equal(changes.branch, 'main')
  assert.deepEqual(changes.files.map((f) => f.file).sort(), ['新建 说明.md', name].sort())
  const patch = await diff(copy, name)
  assert.match(patch, /-var title = "收集星光"/)
  assert.match(patch, /\+var title = "试验版手改"/)
  assert.doesNotMatch(patch, /正式版手改/)
  assert.match(await diff(copy, '新建 说明.md'), /\+未跟踪的内容/)
  await assert.rejects(diff(copy, '../' + name))
  await assert.rejects(localFile(copy, join(main, name)))
})

test('Checkpoint preserves manual changes and omits private files and nested Godot projects', async (t) => {
  const { main, copy, snapshot } = await fixture(t)
  const script = join(main, '目标 提示.gd')
  const first = await checkpoint(main)
  await writeFile(script, '手工改动\n')
  await writeFile(join(main, '未跟踪.md'), '保留\n')
  const manual = await checkpoint(main)
  assert.notEqual(first, manual)
  await writeFile(join(copy, '目标 提示.gd'), '修改子工程\n')
  for (const name of ['auth.json', '.env.local', 'secrets.json', 'credentials.json']) {
    await writeFile(join(main, name), '{}')
    await assert.rejects(localFile(main, name))
    assert.ok(!(await status(main)).files.some((f) => f.file === name))
  }
  assert.equal(await checkpoint(main, snapshot), manual)
  assert.deepEqual(
    (await readdir(snapshot)).sort(),
    ['project.godot', '目标 提示.gd', '未跟踪.md'].sort(),
  )
  await writeFile(script, '另一次手工改动\n')
  await assert.rejects(checkpoint(main, join(main, 'baseline')))
  assert.ok((await baselineFiles(snapshot)).includes('目标 提示.gd'))
  const changes = await compareBaseline(main, snapshot, '目标 提示.gd')
  assert.match(changes, /-手工改动/)
  assert.match(changes, /\+另一次手工改动/)
  await assert.rejects(checkpoint(main, snapshot), { code: 'EEXIST' })
  assert.equal(await readFile(join(snapshot, '目标 提示.gd'), 'utf8'), '手工改动\n')
  assert.equal(await readFile(script, 'utf8'), '另一次手工改动\n')
})
