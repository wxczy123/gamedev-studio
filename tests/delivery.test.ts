import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readDelivery } from '../src/main/delivery'
import { selectedSkill, type Prefs } from '../src/shared'

const target = {
  id: 'a',
  cwd: 'D:/sample/Godot',
  relative: 'Godot',
  scenes: ['塔前.tscn'],
  tests: ['tests/smoke.gd'],
}
const valid = {
  version: 1,
  project: 'Godot',
  scene: '塔前.tscn',
  test: 'tests/smoke.gd',
  title: '点灯',
  controls: 'E',
  goal: '检查光束',
}
function fence(patch: object = {}) {
  return ['交付', '```gamedev-studio', JSON.stringify({ ...valid, ...patch }), '```'].join('\r\n')
}

test('Studio delivery requires a unique validated project, scene and test', () => {
  assert.deepEqual(readDelivery(fence(), target, 'a'), valid)
  assert.equal(readDelivery('咨询', target), undefined)
  for (const patch of [
    { version: 2 },
    { project: '.' },
    { scene: '../塔前.tscn' },
    { scene: 'missing.tscn' },
    { test: 'game.gd' },
    { command: 'anything' },
  ]) {
    assert.throws(() => readDelivery(fence(patch), target))
  }
  assert.throws(() => readDelivery(fence(), target, 'b'))
  assert.throws(() => readDelivery(fence(), undefined))
  assert.throws(() => readDelivery(fence() + '\n' + fence(), target))
})

test('Only the selected installed skill is passed explicitly', () => {
  const play = { name: 'sample', plugin: 'example', path: 'sample', description: '' }
  const select = (skill: string) => selectedSkill({ skill } as Prefs, [play])
  assert.equal(select('sample'), play)
  assert.equal(select('gone'), undefined)
  assert.equal(select(''), undefined)
})
