import type { ChatItem, TurnInput, TurnStatus } from './types'

// The wire projections only include fields rendered by Studio. See docs/codex.md
// for regenerating the full CLI contract during upgrades.
type Content = { type: string; path?: string; text?: string; name?: string }
type Change = { path: string; diff: string; kind: { type: string; move_path?: string | null } }
export interface WireItem {
  id: string
  type: string
  text?: string
  status?: string
  content?: Content[]
  command?: string
  cwd?: string
  aggregatedOutput?: string | null
  exitCode?: number | null
  changes?: Change[]
  server?: string
  tool?: string
  name?: string
  path?: string
  query?: string
  result?: { content?: Content[] } | null
  error?: { message: string } | null
  kind?: string
  agentPath?: string
  receiverThreadIds?: string[]
}

export interface WireTurn {
  id: string
  status: TurnStatus
  items: WireItem[]
  error?: { message: string } | null
}

export function encode(input: TurnInput) {
  const text = [
    input.skill && '$' + input.skill.name,
    input.text,
    ...(input.files ?? []).map((file) => '附加文件（按需读取） ' + file),
  ]
    .filter(Boolean)
    .join('\n')
  return [
    { type: 'text', text, text_elements: [] },
    ...(input.images ?? []).map((path) => ({ type: 'localImage', path })),
    ...(input.skill ? [{ type: 'skill', name: input.skill.name, path: input.skill.path }] : []),
  ]
}

function contentText(block: Content): string {
  switch (block.type) {
    case 'text':
      return block.text ?? ''
    case 'image':
      return '[图片]'
    case 'localImage':
      return '[图片] ' + block.path
    case 'mention':
      return block.name ?? ''
    default:
      return ''
  }
}

export function clip(text: string) {
  return text.length > 64000 ? '… 仅显示末尾 64,000 个字符\n' + text.slice(-64000) : text
}

export function chatItem(turnId: string, item: WireItem): ChatItem | undefined {
  const base = { id: item.id, turnId, status: item.status }
  switch (item.type) {
    case 'userMessage':
      return {
        ...base,
        kind: 'user',
        images: item.content?.flatMap((c) => (c.type === 'localImage' && c.path ? [c.path] : [])),
        text: (item.content ?? []).map(contentText).filter(Boolean).join('\n'),
      }
    case 'agentMessage':
      return { ...base, kind: 'assistant', text: item.text ?? '' }
    case 'plan':
      return { ...base, kind: 'plan', text: item.text ?? '' }
    case 'commandExecution': {
      const exit = item.exitCode == null ? '' : '\n退出码 ' + item.exitCode
      const output = [item.cwd, item.aggregatedOutput].filter(Boolean).join('\n') + exit
      return {
        ...base,
        kind: 'command',
        text: item.command || '运行命令',
        detail: clip(output),
        exitCode: item.exitCode,
      }
    }
    case 'fileChange': {
      const changes = item.changes ?? []
      const detail = changes
        .map((c) => [c.kind.type, c.path, c.kind.move_path].filter(Boolean).join(' ') + '\n' + c.diff)
        .join('\n')
      return {
        ...base,
        kind: 'file',
        files: changes.map((c) => c.path),
        text: changes.map((c) => c.path).join('、') || '编辑文件',
        detail: clip(detail),
      }
    }
    case 'mcpToolCall': {
      const detail = item.error?.message ?? item.result?.content?.map(contentText).join('\n') ?? ''
      return { ...base, kind: 'tool', text: item.server + ' · ' + item.tool, detail: clip(detail) }
    }
    case 'collabAgentToolCall':
      return {
        ...base,
        kind: 'tool',
        text: '子代理 · ' + item.tool,
        detail: item.receiverThreadIds?.join('\n'),
      }
    case 'subAgentActivity':
      return { ...base, kind: 'tool', text: '子代理 · ' + item.kind, detail: item.agentPath }
    case 'dynamicToolCall':
      return { ...base, kind: 'tool', text: item.tool ?? '扩展工具' }
    case 'webSearch':
      return { ...base, kind: 'tool', text: '搜索 · ' + (item.query ?? '') }
    case 'imageView':
      return {
        ...base,
        kind: 'tool',
        text: '查看图片',
        detail: item.path,
        images: item.path ? [item.path] : [],
      }
    case 'contextCompaction':
      return { ...base, kind: 'notice', text: 'Codex 已压缩上下文' }
    default:
      return undefined
  }
}

export function turnState(turn: WireTurn) {
  return { id: turn.id, status: turn.status, error: turn.error?.message }
}
