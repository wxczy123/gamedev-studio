import assert from 'node:assert/strict'
import test from 'node:test'
import { gather, projectPath, workName } from '../src/artifacts'
import type { ChatItem } from '../src/bridge/types'
import type { Job } from '../src/shared'

test('project image and text links accept Windows paths but reject traversal', () => {
  assert.equal(projectPath('file:///D:/Game%20Files/art/screen.png'), 'D:/Game Files/art/screen.png')
  assert.equal(projectPath('res://art/海湾.png'), 'art/海湾.png')
  assert.equal(projectPath('../../outside.png'), '')
  assert.equal(projectPath('/etc/passwd'), '')
})

test('Codex turn evidence collects linked images, changed files, plans and test commands', () => {
  const items: ChatItem[] = [
    {
      id: 'plan',
      turnId: 'turn',
      kind: 'plan',
      text: '实现并复测',
    },
    {
      id: 'answer',
      turnId: 'turn',
      kind: 'assistant',
      text: '结果见 ![新画面](res://art/preview.png) 和 [运行记录](docs/test.md)',
    },
    {
      id: 'files',
      turnId: 'turn',
      kind: 'file',
      text: '修改脚本',
      files: ['game.gd'],
    },
    {
      id: 'command',
      turnId: 'turn',
      kind: 'command',
      text: 'godot --headless --script tests/smoke.gd',
      exitCode: 0,
      detail: '2 passed',
    },
  ]
  assert.deepEqual(gather(items), {
    links: [
      { label: '新画面', file: 'art/preview.png' },
      { label: '运行记录', file: 'docs/test.md' },
    ],
    files: ['game.gd'],
    checks: [{ name: 'tests/smoke.gd', status: 'exited', detail: '2 passed' }],
    plan: '实现并复测',
  })
})

test('work labels stay readable when Codex prefixes a request title', () => {
  const job = { title: 'Codex：实现塔前点灯\n支持调参' } as Job
  assert.equal(workName(job), '实现塔前点灯')
})
