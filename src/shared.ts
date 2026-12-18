import type { Copy, Contents } from './engine/types'
import type { ThreadInfo, Prompt, TurnStatus, SkillInfo } from './bridge/types'
export function selectedSkill(p: Prefs, skills: SkillInfo[] = []) {
  return skills.find((s) => s.path === p.skill)
}
export const modes = ['引导制作', '阶段审查', '自主制作', '自由开发'] as const
export const phases = ['待开始', '进行中', '待审查', '已完成', '有问题', '已搁置'] as const
export const editions = ['主工程', '正式版', '隔离实验版', '审样版', '历史版本'] as const
export const decisions = ['认可', '部分认可', '要求返修'] as const
export interface Project {
  id: string
  root: string
  name: string
  active: string
  copies: Workspace[]
  visited: number
}
export interface Workspace extends Copy {
  id: string
  identity?: string
}
export interface Task {
  id: string
  title: string
  notes: string
  milestone: string
  status: (typeof phases)[number]
  updated: number
  thread?: string
}
export interface Mark {
  x: number
  y: number
  w: number
  h: number
}
export interface ReviewDraft {
  text: string
  marks: Mark[]
}
export interface Prefs {
  focusJob?: string
  edition: (typeof editions)[number]
  mode: (typeof modes)[number]
  scene: string
  test: string
  thread: string
  task: string
  image: string
  tab: string
  model: string
  effort: string
  skill: string
  draft: string
  attachments: string[]
  feedback: Record<string, ReviewDraft>
  entries: { name: string; scene: string }[]
}
export type LaunchTarget = {
  id: string
  cwd: string
  relative: string
  mainScene?: string
  scenes: string[]
  tests: string[]
}
export type Evidence = {
  files: string[]
  links: { label: string; file: string }[]
  checks: { name: string; status: string; detail: string }[]
  plan: string
}
export type Scope = {
  id: string
  time: number
  task: string
  revision: string
  entry: string
  edition: string
}
export type Shot = Scope & {
  name: string
  file: string
  run?: string
  width: number
  height: number
  job?: string
  source?: string
  hash?: string
}
export type Decision = ReviewDraft & {
  id: string
  time: number
  image: string
  task: string
  choice: (typeof decisions)[number]
  thread: string
}
export type Play = Scope & {
  embedded?: boolean
  job?: string
  targetId?: string
  target?: string
  test: boolean
  status: 'starting' | 'running' | 'exited' | 'failed' | 'stopped' | 'unknown'
  pid?: number
  code?: number | null
  log: string
}
export type Job = Scope & {
  delivery?: Delivery
  deliveryIssue?: string
  targetId?: string
  taskUpdated?: number
  evidence?: Evidence
  mode?: Prefs['mode']
  thread: string
  turn: string
  title: string
  status: TurnStatus | 'starting' | 'unknown'
  error?: string
  image?: string
  diff?: string
  summary?: string
  originTab?: string
}
export type Delivery = {
  version: 1
  project: string
  scene: string
  title: string
  controls: string
  goal: string
  test?: string
  next?: string
}
export type Viewport = { x: number; y: number; width: number; height: number }
export type Review = ReviewDraft & { image: string }
export interface Records {
  prefs: Prefs
  tasks: Task[]
  shots: Shot[]
  plays: Play[]
  decisions: Decision[]
  jobs: Job[]
  threads: ThreadInfo[]
}
export type Desk = Records & {
  ws: Workspace
  target?: LaunchTarget
  docked?: string
  godotCount: number
  contents: Contents
  busy: boolean
  prompts: Prompt[]
  engine: string
  cli: string
}
export type Notice = {
  id: string
  type: 'data' | 'files' | 'state' | 'chat' | 'offline'
  message?: string
}
export type Hub = { projects: Project[]; active: string; alerts: { id: string; label: string }[] }
export type GitInfo = {
  branch: string
  head: string
  root: string
  files: { status: string; file: string }[]
  error?: string
}
export type Result<T> = { ok: true; value: T } | { ok: false; message: string }
import type { commands } from './main/api'
type Calls = ReturnType<typeof commands>
export type Client = <K extends keyof Calls>(
  method: K,
  params: Parameters<Calls[K]>[0],
) => Promise<Awaited<ReturnType<Calls[K]>>>
declare global {
  interface Window {
    studio: { call: Client; on: (cb: (n: Notice) => void) => () => void }
  }
}
