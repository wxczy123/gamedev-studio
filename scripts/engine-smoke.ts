import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { PNG } from 'pngjs'
import { findGodot, GodotRunner, inspect, scanProject, type RunEvent } from '../src/engine'

const project = [
  'config_version=5',
  '[application]',
  'config/name="Studio isolation check"',
  'run/main_scene="res://main.tscn"',
  'config/features=PackedStringArray("4.7", "GL Compatibility")',
  '[display]',
  'window/size/viewport_width=420',
  'window/size/viewport_height=200',
  '[rendering]',
  'renderer/rendering_method="gl_compatibility"',
].join('\n')

function scene(color: string, label: string) {
  return [
    '[gd_scene load_steps=2 format=3]',
    '[ext_resource type="Script" path="res://scene.gd" id="1"]',
    '[node name="View" type="Node2D"]',
    'script = ExtResource("1")',
    '[node name="Panel" type="ColorRect" parent="."]',
    'offset_right=420.0',
    'offset_bottom=200.0',
    'color=Color(' + color + ',1)',
    '[node name="Label" type="Label" parent="."]',
    'offset_left=40.0',
    'offset_top=40.0',
    'text="' + label + '"',
  ].join('\n')
}

const marker =
  '    if OS.has_environment("STUDIO_TEST_API_KEY"): push_error("Unexpected environment variable")\n    print("STUDIO_USER=", ProjectSettings.globalize_path("user://"))\n'

async function fixture(path: string) {
  await mkdir(path, { recursive: true })
  await writeFile(join(path, 'project.godot'), project)
  await writeFile(join(path, 'scene.gd'), 'extends Node2D\nfunc _ready():\n' + marker)
  await writeFile(join(path, 'main.tscn'), scene('0.2,0.4,0.8', 'Primary (main)'))
  await writeFile(join(path, 'sample.tscn'), scene('0.2,0.8,0.4', 'Isolated (scene)'))
  const test = 'extends SceneTree\nfunc _initialize() -> void:\n' + marker
  await writeFile(join(path, 'test_ok.gd'), test + '    quit(0)\n')
  await writeFile(join(path, 'test_fail.gd'), test + '    push_error("expected")\n    quit(0)\n')
  await writeFile(join(path, 'test_node.gd'), 'extends Node\n')
}

async function smoke() {
  process.env.STUDIO_TEST_API_KEY = 'fixture'
  const exe = findGodot()
  assert(exe, '请先设置 GODOT_BIN 为 Godot 4 可执行文件')
  const lab = resolve('.lab/engine')
  await mkdir(lab, { recursive: true })
  const root = await mkdtemp(join(lab, 'check-'))
  const dataDir = join(root, 'data')
  const primary = join(root, '测试 工程')
  const duplicate = join(primary, 'builds/试玩')
  await fixture(primary)
  await fixture(duplicate)
  const copies = await scanProject(primary)
  assert.deepEqual(
    copies.map((c) => c.relative),
    ['.', 'builds/试玩'],
  )
  const entries = await inspect(primary)
  assert.deepEqual(entries.scenes, ['main.tscn', 'sample.tscn'])
  assert.deepEqual(entries.tests, ['test_fail.gd', 'test_ok.gd'])

  const runner = new GodotRunner()
  async function start(id: string, cwd: string, extra: { scene?: string; test?: string }) {
    const exit = Promise.withResolvers<Extract<RunEvent, { type: 'exit' }>>()
    let log = ''
    await runner.run({ id, cwd, dataDir, exe, ...extra }, (event) => {
      if (event.type === 'log') log += event.text
      if (event.type === 'exit') exit.resolve(event)
    })
    const deadline = Date.now() + 30_000
    while (!log.includes('STUDIO_USER=') && Date.now() < deadline) await delay(100)
    const location = log.match(/STUDIO_USER=(.+)/)?.[1]
    assert(location && resolve(location).startsWith(dataDir + '\\'), log)
    console.log(id, location)
    return { exit: exit.promise, location }
  }
  try {
    await assert.rejects(start('invalid', primary, { scene: 'builds/试玩/main.tscn' }))
    await assert.rejects(start('traversal', duplicate, { scene: '../../sample.tscn' }))
    const events: RunEvent[] = []
    const pending = runner.run({ id: 'cancel', cwd: primary, exe, dataDir }, (event) =>
      events.push(event),
    )
    runner.stop('cancel')
    await pending
    assert.deepEqual(events, [{ type: 'exit', status: 'stopped', code: null }])
    const main = await start('main', primary, {})
    const other = await start('sample', duplicate, { scene: 'sample.tscn' })
    assert.notEqual(main.location, other.location)
    await assert.rejects(start('same', primary, {}))
    await assert.rejects(runner.capture('unknown', join(root, 'none.png')))
    const primaryImage = join(root, 'main.png')
    const otherImage = join(root, 'sample.png')
    await runner.capture('main', primaryImage)
    runner.stop('main')
    assert.equal((await main.exit).status, 'stopped')
    await runner.capture('sample', otherImage)
    runner.stop('sample')
    assert.equal((await other.exit).status, 'stopped')
    for (const image of [primaryImage, otherImage]) {
      const { width, height, data } = PNG.sync.read(await readFile(image))
      assert(width >= 420 && height >= 200)
      assert(image === primaryImage ? data[2] > data[1] : data[1] > data[2])
    }
    const test = await start('ok', primary, { test: 'test_ok.gd' })
    assert.notEqual(test.location, main.location)
    assert.equal((await test.exit).status, 'exited')
    const failure = await start('fail', primary, { test: 'test_fail.gd' })
    const event = await failure.exit
    assert.equal(event.status, 'failed')
    assert.equal(event.code, 0)
    console.log('Godot checks passed', root)
  } finally {
    runner.close()
  }
}

smoke().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
