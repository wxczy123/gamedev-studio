/** Renderer-safe subset. Never forward raw account/config or arbitrary RPC. */
export interface ModelInfo {
  id: string
  name: string
  efforts: string[]
  defaultEffort: string
  image: boolean
  isDefault: boolean
}
export interface SkillInfo {
  name: string
  description: string
  path: string
  plugin: string
}
export interface McpInfo {
  name: string
  tools: string[]
  status: string
  auth: string
  error?: string
}
export interface Capabilities {
  version: string
  auth: string
  provider: string
  model: string
  effort: string
  models: ModelInfo[]
  skills: SkillInfo[]
  mcp: McpInfo[]
  warnings: string[]
}
export interface ThreadInfo {
  id: string
  title: string
  cwd: string
  updatedAt: number // milliseconds
  model?: string
  provider?: string
  effort?: string
  approval?: string
  sandbox?: string
}
export type TurnStatus = 'inProgress' | 'completed' | 'failed' | 'interrupted'
export interface ChatItem {
  id: string
  turnId: string
  kind: 'user' | 'assistant' | 'command' | 'file' | 'tool' | 'plan' | 'notice'
  text: string
  detail?: string
  files?: string[]
  images?: string[]
  exitCode?: number | null
  status?: string
}
export interface ThreadView extends ThreadInfo {
  items: ChatItem[]
  lastTurn?: { id: string; status: TurnStatus; error?: string }
}
export interface TurnInput {
  text: string
  images?: string[] // absolute paths
  files?: string[] // absolute paths passed as file references
  skill?: Pick<SkillInfo, 'name' | 'path'>
  model?: string
  effort?: string
}
export interface Prompt {
  id: string
  title: string
  detail: string
  questions?: { id: string; question: string; options: string[] }[]
  canAccept: boolean
}
export interface Answer {
  accept: boolean
  answers?: Record<string, string>
}
type ScopedEvent = {
  threadId: string
  turnId: string
} & (
  | { type: 'item'; item: ChatItem } // upsert by turnId + item.id, includes streamed deltas
  | { type: 'turn'; status: TurnStatus; error?: string }
  | { type: 'prompt'; prompt: Prompt }
  | { type: 'resolved'; id: string }
  | { type: 'diff'; diff: string }
)
export type BridgeEvent = ScopedEvent | { type: 'offline'; error: string }

export interface Bridge {
  capabilities(cwd: string): Promise<Capabilities>
  list(cwd: string): Promise<ThreadInfo[]>
  start(cwd: string, model?: string): Promise<ThreadView>
  read(cwd: string, threadId: string): Promise<ThreadView>
  resume(cwd: string, threadId: string): Promise<ThreadView>
  fork(cwd: string, threadId: string): Promise<ThreadView>
  send(threadId: string, input: TurnInput): Promise<string> // turnId
  steer(threadId: string, turnId: string, input: TurnInput): Promise<void>
  interrupt(threadId: string, turnId: string): Promise<void>
  answer(threadId: string, id: string, answer: Answer): void
  dispose(): void
}
