import type { Dirent } from 'node:fs'
import { lstat, open, readdir, realpath } from 'node:fs/promises'
import { basename, join, relative, sep } from 'node:path'
import type { Copy, Contents, Engine } from './types'

const ignored = new Set(['node_modules', 'library', 'obj', 'intermediate', 'deriveddatacache', 'temp'])
const numeric = new Intl.Collator('zh-CN', { numeric: true })

interface Directory {
  cwd: string
  files: string[]
  dirs: string[]
  engine?: Engine
}

function identify(files: string[], dirs: string[], root: boolean): Engine | undefined {
  if (files.includes('project.godot')) return 'Godot'
  if (files.some((name) => name.endsWith('.uproject'))) return 'Unreal'
  if (dirs.includes('ProjectSettings') && dirs.includes('Assets')) return 'Unity'
  if (files.includes('index.html') && (root || files.includes('package.json'))) return 'Web'
}

// Fan out a bounded batch at a time, including ignored-by-Git builds but no junctions or caches.
async function walk(root: string, visit: (dir: Directory) => Promise<boolean>) {
  const queue = [root]
  let skipped = false
  while (queue.length) {
    await Promise.all(
      queue.splice(0, 24).map(async (cwd) => {
        let entries: Dirent[]
        try {
          entries = await readdir(cwd, { withFileTypes: true })
        } catch (error) {
          if (root === cwd) throw error
          skipped = true
          return
        }
        const files: string[] = []
        const dirs: string[] = []
        for (const entry of entries) {
          if (entry.name.startsWith('.') || entry.isSymbolicLink()) continue
          if (entry.isFile()) files.push(entry.name)
          if (entry.isDirectory() && !ignored.has(entry.name.toLowerCase())) dirs.push(entry.name)
        }
        const engine = identify(files, dirs, root === cwd)
        if (await visit({ cwd, files, dirs, engine })) {
          for (const dir of dirs) queue.push(join(cwd, dir))
        }
      }),
    )
  }
  return skipped
}

async function readHeader(file: string) {
  const handle = await open(file, 'r')
  try {
    const { buffer, bytesRead } = await handle.read({ length: 8192 })
    return buffer.toString('utf8', 0, bytesRead)
  } finally {
    await handle.close()
  }
}

const relativeTo = (root: string, cwd: string) => relative(root, cwd).split(sep).join('/') || '.'

export async function scanProject(path: string): Promise<Copy[]> {
  const root = await realpath(path)
  const copies: Copy[] = []
  await walk(root, async ({ cwd, engine }) => {
    if (engine || cwd === root) {
      const copy: Copy = {
        cwd,
        engine: engine ?? 'Folder',
        name: basename(cwd),
        relative: relativeTo(root, cwd),
      }
      if (engine === 'Godot') {
        const source = await readHeader(join(cwd, 'project.godot'))
        copy.name = source.match(/^config\/name\s*=\s*"(.+)"/m)?.[1] || copy.name
        copy.version = source.match(/^config\/features\s*=.*?"([0-9.]+)"/m)?.[1]
        copy.mainScene = source.match(/^run\/main_scene\s*=\s*"(.+)"/m)?.[1]?.replace(/^res:\/\//, '')
      } else if (engine === 'Unity') {
        const settings = join(cwd, 'ProjectSettings', 'ProjectVersion.txt')
        if ((await lstat(settings).catch(() => null))?.isFile()) {
          copy.version = (await readHeader(settings)).match(/^m_EditorVersion:\s*(\S+)/m)?.[1]
        } else copy.engine = 'Folder'
      }
      copies.push(copy)
    }
    return true
  })
  return copies.sort((a, b) => {
    if (a.cwd === root) return -1
    if (b.cwd === root) return 1
    return numeric.compare(a.relative, b.relative)
  })
}

const isTest = /(?:^|\/)(?:tests?|checks?|validation)(?:[./_-]|$)|[_-](?:test|runner|check)\.gd$/i
const evidence =
  /(?:^|\/)(?:screenshots?|shots?|captures?|builds?|review|preview|outputs?|验证|截图)(?:[./_-]|$)/i
function orderImages(images: string[]) {
  // Large projects may contain tens of thousands of animation frames from older builds.
  // Surface current review sheets before those sequences, without stat'ing every asset.
  const ranked = images.map((path) => ({
    path,
    review: Number(evidence.test(path)),
    date: path.match(/20\d{2}-\d{2}-\d{2}/)?.[0] ?? '',
    depth: path.split('/').length,
  }))
  ranked.sort(
    (a, b) =>
      b.review - a.review ||
      b.date.localeCompare(a.date) ||
      a.depth - b.depth ||
      numeric.compare(a.path, b.path),
  )
  return ranked.slice(0, 5000).map((item) => item.path)
}

export async function inspect(path: string): Promise<Contents> {
  const root = await realpath(path)
  const result: Contents = { scenes: [], tests: [], images: [], docs: [], truncated: false }
  const candidates: string[] = []
  result.truncated = await walk(root, async ({ cwd, files, engine }) => {
    if (engine && cwd !== root) return false
    for (const file of files) {
      const item = relativeTo(root, join(cwd, file))
      if (/\.(tscn|scn)$/i.test(file)) result.scenes.push(item)
      if (/\.(png|jpe?g|webp)$/i.test(file)) result.images.push(item)
      if (/\.(md|txt)$/i.test(file)) result.docs.push(item)
      if (/\.gd$/i.test(file) && isTest.test(item)) candidates.push(item)
    }
    return true
  })
  // A .gd script attached to a node cannot be used as a --script entry point.
  for (let offset = 0; offset < candidates.length; offset += 24) {
    await Promise.all(
      candidates.slice(offset, offset + 24).map(async (item) => {
        try {
          if (/^\s*extends\s+(SceneTree|MainLoop)\b/m.test(await readHeader(join(root, item)))) {
            result.tests.push(item)
          }
        } catch {
          result.truncated = true
        }
      }),
    )
  }
  result.scenes.sort(numeric.compare)
  result.tests.sort(numeric.compare)
  result.docs.sort(numeric.compare)
  if (result.images.length > 5000) result.truncated = true
  result.images = orderImages(result.images)
  return result
}
