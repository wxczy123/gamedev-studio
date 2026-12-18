import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { realpath, readFile, stat, readdir, writeFile, mkdir } from 'node:fs/promises'
import { relative, join, resolve, isAbsolute, dirname, basename } from 'node:path'
import { createHash } from 'node:crypto'
import { createTwoFilesPatch } from 'diff'
import type { GitInfo } from '../shared'
const execute = promisify(execFile)
const privateFile =
  /(^|[\\/])(\.git|\.env[^\\/]*|\.ssh|\.codex|credentials[^\\/]*|auth\.json|secrets?[^\\/]*|[^\\/]+\.(pem|pfx|key))([\\/]|$)/i
export function inside(base: string, target: string) {
  const part = relative(base, target)
  return !isAbsolute(part) && !/^\.\.([\\/]|$)/.test(part)
}
export async function localFile(cwd: string, file: string, max = 1024 * 1024) {
  const target = await realpath(resolve(cwd, file))
  if (!inside(cwd, target) || privateFile.test(relative(cwd, target)))
    throw Error('文件不在可查看的工程范围内。')
  const s = await stat(target)
  if (!s.isFile() || s.size > max) throw Error('文件过大或无法预览。')
  return target
}
async function git(cwd: string, ...args: string[]) {
  return (
    await execute(
      'git',
      [
        '--no-optional-locks',
        '--literal-pathspecs',
        '-c',
        'core.quotepath=false',
        '-c',
        'core.fsmonitor=false',
        ...args,
      ],
      { cwd, windowsHide: true, timeout: 15000, maxBuffer: 4 * 1024 * 1024 },
    )
  ).stdout
}
export async function initGit(cwd: string) {
  await git(cwd, 'init', '-b', 'main')
}
export async function status(cwd: string): Promise<GitInfo> {
  const info: GitInfo = { root: '', branch: '', head: '', files: [] }
  try {
    info.root = (await git(cwd, 'rev-parse', '--show-toplevel')).trim()
    info.head = await git(cwd, 'rev-parse', '--short', 'HEAD').then(
      (x) => x.trim(),
      () => '',
    )
    info.branch = await git(cwd, 'symbolic-ref', '--short', 'HEAD').then(
      (x) => x.trim(),
      () => info.head,
    )
    const raw = await git(cwd, 'status', '--porcelain=v1', '-z', '--no-renames', '-uall', '--', '.')
    for (const item of raw.split('\0')) {
      if (!item) continue
      const target = resolve(info.root, item.slice(3))
      const file = relative(cwd, target).replaceAll('\\', '/')
      if (inside(cwd, target) && !privateFile.test(file))
        info.files.push({ file, status: item.slice(0, 2).trim() })
    }
  } catch (e) {
    if (!String(e).includes('not a git repository')) info.error = String(e)
  }
  return info
}
export async function diff(cwd: string, file: string) {
  const info = await status(cwd)
  const item = info.files.find((f) => f.file === file)
  if (!item) throw Error('变更已经失效，请刷新。')
  if (item.status === '??' || !info.head) {
    const body = await readFile(await localFile(cwd, file), 'utf8')
    return body.includes('\0') ? '二进制文件' : createTwoFilesPatch('/dev/null', file, '', body)
  }
  return git(cwd, 'diff', '--no-ext-diff', '--no-textconv', 'HEAD', '--', file)
}
export async function baselineFiles(folder: string) {
  const files = await readdir(folder, { recursive: true, withFileTypes: true })
  return files
    .filter((f) => f.isFile())
    .map((f) => relative(folder, join(f.parentPath, f.name)).replaceAll('\\', '/'))
    .sort()
}
export async function compareBaseline(cwd: string, folder: string, file: string) {
  const before = await readFile(await localFile(folder, file), 'utf8')
  let after: string
  try {
    after = await readFile(await localFile(cwd, file), 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    after = ''
  }
  if (before === after) return '当前内容与任务开始时一致。'
  return (
    createTwoFilesPatch('任务前/' + file, '当前/' + file, before, after, '', '', { timeout: 1500 }) ??
    '文件差异较大，请用外部工具比对。'
  )
}
const source =
  /\.(gd|tscn|tres|godot|gdshader|json|ini|cfg|md|txt|ts|cs|js|lua|py|cpp|h|html|css|toml|yml|csv)$/i
export async function checkpoint(cwd: string, destination?: string) {
  if (destination && inside(cwd, destination)) throw Error('请将 Studio 数据目录放在目标工程以外。')
  const digest = createHash('sha256')
  let bytes = 0,
    count = 0,
    limited = false
  async function walk(base: string): Promise<void> {
    const entries = await readdir(base, { withFileTypes: true })
    if (
      base !== cwd &&
      entries.some(
        (e) =>
          e.name === 'project.godot' ||
          e.name.endsWith('.uproject') ||
          e.name === 'ProjectSettings' ||
          e.name === 'studio.sqlite',
      )
    )
      return
    for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (count >= 4000 || bytes >= 32 * 1024 * 1024) {
        limited = true
        return
      }
      if (e.name.startsWith('.') || privateFile.test(e.name) || e.isSymbolicLink()) continue
      const path = join(base, e.name)
      if (e.isDirectory()) {
        if (!/^(node_modules|Library|Temp|Intermediate|obj|dist|builds|target|release)$/i.test(e.name))
          await walk(path)
      } else if (e.isFile() && source.test(e.name)) {
        if ((await stat(path)).size > 1024 * 1024) {
          limited = true
          continue
        }
        const data = await readFile(path)
        bytes += data.length
        count++
        const file = relative(cwd, path)
        digest.update(file + '\0' + data.length + '\0').update(data)
        if (destination) {
          const out = join(destination, file)
          await mkdir(dirname(out), { recursive: true })
          await writeFile(out, data, { flag: 'wx' })
        }
      }
    }
  }
  await walk(cwd)
  const info = await status(cwd)
  return [info.head, digest.digest('hex').slice(0, 8) + (limited ? '*' : '')].filter(Boolean).join(' · ')
}
export async function seedGit(cwd: string) {
  await initGit(cwd)
  await git(cwd, 'add', '--', '.')
  await git(
    cwd,
    '-c',
    'user.name=Gamedev Studio',
    '-c',
    'user.email=studio@localhost',
    'commit',
    '--no-gpg-sign',
    '-m',
    '导入独立示例 ' + basename(cwd),
  )
}
