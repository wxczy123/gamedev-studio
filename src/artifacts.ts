import type { ChatItem } from './bridge/types'
import type { Evidence, Job } from './shared'

export const imageFile = /\.(png|jpe?g|webp)$/i
export const textFile = /\.(md|txt|json|gd|tscn|tres|gdshader|godot|js|css|html|cs|ts|csv|ini|toml|py)$/i

// Accept Codex's /D:/... links and escaped relative paths. Only the main process opens files.
export function projectPath(raw: string) {
  let path = raw.trim().replace(/^<|>$/g, '').split(/[?#]/)[0]
  try {
    path = decodeURIComponent(path)
  } catch {
    return ''
  }
  path = path.replaceAll('\\', '/').replace(/^file:\/\//i, '')
  path = path.replace(/^\/(?=[a-z]:\/)/i, '').replace(/^res:\/\//i, '')
  path = path.replace(/:\d+(?::\d+)?$/, '')
  if (/[\x00-\x1f]/.test(path) || path.split('/').includes('..')) return ''
  if (/^[a-z]:\//i.test(path)) return path
  if (/^\/|:/.test(path)) return ''
  return path
}

export function gather(items: ChatItem[]): Evidence {
  const files = new Set<string>()
  const links = new Map<string, string>()
  const checks: Evidence['checks'] = []
  let plan = ''
  function add(raw: string, label = '') {
    const path = projectPath(raw)
    if (path && (imageFile.test(path) || textFile.test(path))) {
      if (label || !links.has(path)) links.set(path, label || path.split('/').at(-1)!)
    }
  }
  for (const item of items) {
    if (item.kind === 'plan') plan = item.text.slice(0, 3000)
    if (item.kind === 'assistant') {
      for (const match of item.text.matchAll(/!?\[([^\]\n]*)\]\(\s*(<[^>\n]+>|[^\s)]+)\s*\)/g))
        add(match[2], match[1])
    }
    if (item.kind === 'file') for (const path of item.files ?? []) files.add(path)
    if (item.kind === 'tool') for (const path of item.images ?? []) add(path)
    if (
      item.kind === 'command' &&
      /(?:--script\s+["']?(?:res:\/\/)?(?:tests?\/|[^\s]*_test\.gd)|\b(?:npm(?:\.cmd)?|pnpm|yarn|go|cargo|dotnet)\s+(?:run\s+)?test\b|\bpytest\b|\bnode\s+--test\b)/i.test(
        item.text,
      )
    ) {
      const name = item.text.match(/--script\s+["']?([^'"\s]+\.gd)/i)?.[1] ?? item.text.slice(-95)
      checks.push({
        name,
        status:
          item.exitCode == null ? (item.status ?? 'unknown') : item.exitCode === 0 ? 'exited' : 'failed',
        detail: item.detail?.slice(-1600) ?? '',
      })
    }
  }
  return {
    links: [...links].map(([file, label]) => ({ file, label })).slice(0, 100),
    files: [...files].slice(0, 400),
    checks: checks.slice(-30),
    plan,
  }
}
export function evidence(job: Job) {
  return (
    job.evidence ?? gather([{ kind: 'assistant', text: job.summary || '', id: '', turnId: job.turn }])
  )
}
export function workName(job: Job) {
  const raw = job.title
    .trim()
    .split(/\r?\n/)[0]
    .replace(/^(?:Codex|用户|任务|标题|委托|Request|Task)[：:]\s*/i, '')
    .replace(/^(\d+[.、]\s*|请先|请帮我|我想做个)/, '')
  return raw.split(/[。\n！!?？]/)[0].slice(0, 55) || job.title.slice(0, 40)
}
