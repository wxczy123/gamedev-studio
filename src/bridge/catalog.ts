import type { AppServer } from './transport'
import type { Capabilities, McpInfo } from './types'

interface WireModel {
  id: string
  model: string
  displayName: string
  supportedReasoningEfforts: { reasoningEffort: string }[]
  defaultReasoningEffort: string
  inputModalities: string[]
  isDefault: boolean
}
interface Skills {
  data: {
    errors: { message: string }[]
    skills: { name: string; path: string; description: string; enabled: boolean; pluginId?: string }[]
  }[]
}
interface WireMcp {
  name: string
  runtimeStatus?: string
  tools: Record<string, unknown>
  toolsError?: string
  authStatus: string
}
interface Config {
  config: { model?: string; model_provider?: string; model_reasoning_effort?: string }
}

export async function pages<T>(
  server: AppServer,
  method: string,
  params: object,
  limit = 80,
): Promise<T[]> {
  const items: T[] = []
  let cursor: string | null = null
  do {
    const page: { data: T[]; nextCursor: string | null } = await server.request(method, {
      ...params,
      limit: Math.min(limit - items.length, 50),
      cursor,
    })
    items.push(...page.data)
    cursor = page.nextCursor
  } while (cursor && items.length < limit)
  return items
}

async function mcpStatus(server: AppServer, threadId?: string): Promise<McpInfo[]> {
  const servers = await pages<WireMcp>(server, 'mcpServerStatus/list', {
    detail: 'toolsAndAuthOnly',
    threadId,
  })
  return servers.map((s) => ({
    name: s.name,
    tools: Object.keys(s.tools).sort(),
    status: s.runtimeStatus ?? 'unknown',
    auth: s.authStatus,
    error: s.toolsError ?? undefined,
  }))
}

export async function discover(
  server: AppServer,
  version: string,
  cwd: string,
  threadId?: string,
): Promise<Capabilities> {
  const warnings: string[] = []
  function optional<T>(label: string, rpc: Promise<T>, fallback: T) {
    return rpc.catch((error) => {
      warnings.push(label + ' · ' + error.message)
      return fallback
    })
  }
  const [account, config, models, skills, mcp] = await Promise.all([
    optional(
      '账户',
      server.request<{ account: { type: string } | null }>('account/read', { refreshToken: false }),
      { account: null },
    ),
    optional('配置', server.request<Config>('config/read', { cwd }), { config: {} }),
    optional('模型', pages<WireModel>(server, 'model/list', {}), []),
    optional('技能', server.request<Skills>('skills/list', { cwds: [cwd] }), { data: [] }),
    optional('MCP', mcpStatus(server, threadId), []),
  ])
  const model = config.config.model ?? models.find((m) => m.isDefault)?.model ?? ''
  const entry = skills.data[0]
  for (const err of entry?.errors ?? []) warnings.push('技能 · ' + err.message)
  return {
    version,
    auth: account.account?.type ?? '未登录或未知',
    provider: config.config.model_provider ?? '默认',
    model,
    effort:
      config.config.model_reasoning_effort ??
      models.find((m) => m.model === model)?.defaultReasoningEffort ??
      '',
    models: models.map((m) => ({
      id: m.model || m.id,
      name: m.displayName,
      efforts: m.supportedReasoningEfforts.map((e) => e.reasoningEffort),
      defaultEffort: m.defaultReasoningEffort,
      image: m.inputModalities?.includes('image'),
      isDefault: m.isDefault,
    })),
    skills: (entry?.skills ?? [])
      .filter((s) => s.enabled)
      .map((s) => ({
        name: s.name,
        description: s.description,
        path: s.path,
        plugin: s.pluginId ?? '',
      })),
    mcp,
    warnings,
  }
}
