import {
  cp,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

if (process.platform !== 'win32') throw new Error('请在 Windows 上运行此打包脚本。')
const root = await realpath(fileURLToPath(new URL('..', import.meta.url)))
const source = (name) => join(root, name)
const json = async (name) => JSON.parse(await readFile(source(name), 'utf8'))
const { name, productName, version, main } = await json('package.json')
const release = source('release')
const output = source('release/Gamedev Studio')
await mkdir(release, { recursive: true })
if ((await realpath(release)) !== release) throw new Error('release 目录不可重定向。')
const staging = await mkdtemp(join(release, '.package-'))
const app = join(staging, 'resources/app')
const nativeKoffi = 'node_modules/@koromix/koffi-win32-' + process.arch

// Keep the license text from each production package, even when only part of it is bundled.
async function notices() {
  const { packages } = await json('package-lock.json')
  const sections = []
  for (const [path, pkg] of Object.entries(packages)) {
    if (!path || pkg.dev) continue
    // Koffi publishes one native build per platform, under the parent package's MIT license.
    if (path.startsWith('node_modules/@koromix/koffi-')) {
      if (path === nativeKoffi) sections.push(path + '@' + pkg.version + ' (MIT, see koffi)')
      continue
    }
    const files = (await readdir(source(path))).filter((file) =>
      /^(licen[cs]e|notice)(\.|$)/i.test(file),
    )
    if (!files.length) throw new Error('缺少第三方许可文件 ' + path)
    sections.push(path.replace(/^node_modules\//, '') + '@' + pkg.version + ' (' + pkg.license + ')')
    for (const file of files) sections.push(await readFile(source(join(path, file)), 'utf8'))
  }
  return sections.join('\n\n')
}

async function stage() {
  // Electron 43 downloads its runtime on first use, including on a clean npm ci.
  const electron = createRequire(import.meta.url)('electron')
  await cp(dirname(electron), staging, {
    recursive: true,
    filter: (path) => basename(path) !== 'default_app.asar',
  })
  await rename(join(staging, 'electron.exe'), join(staging, 'Gamedev Studio.exe'))
  await mkdir(app, { recursive: true })
  await cp(source(nativeKoffi), join(app, nativeKoffi), { recursive: true })
  for (const file of [
    'package.json',
    'index.cjs',
    'LICENSE.txt',
    'src/koffi/index.cjs',
    'src/koffi/src/static.cjs',
  ]) {
    const path = join('node_modules/koffi', file)
    await cp(source(path), join(app, path))
  }
  for (const path of ['dist', 'assets', 'samples/Beacon']) {
    await cp(source(path), join(app, path), {
      recursive: true,
      filter: (file) => !basename(file).startsWith('.') && !file.endsWith('.import'),
    })
  }
  for (const file of [main, 'dist/preload.cjs', 'dist/index.html', 'dist/ui.js', 'dist/ui.css']) {
    if (!(await lstat(join(app, file))).isFile()) throw new Error('缺少构建文件 ' + file)
  }
  await writeFile(
    join(app, 'package.json'),
    JSON.stringify({ name, productName, version, main }, null, 2),
  )
  await cp(source('LICENSE'), join(staging, 'LICENSE-Gamedev-Studio.txt'))
  await writeFile(join(staging, 'THIRD-PARTY-NOTICES.txt'), await notices())
}

// Swap only the application directory. StudioData is a sibling and survives every update.
async function publish() {
  if (!existsSync(output)) {
    await rename(staging, output)
    return
  }
  const previous = resolve(staging + '-previous')
  if (
    (await realpath(output)) !== output ||
    (await json('release/Gamedev Studio/resources/app/package.json')).name !== name
  ) {
    throw new Error('发行目录中已有其他文件，请检查位置。')
  }
  await rename(output, previous)
  try {
    await rename(staging, output)
  } catch (error) {
    await rename(previous, output)
    throw error
  }
  if ((await realpath(previous)) === previous) await rm(previous, { recursive: true })
}

try {
  await stage()
  await publish()
  console.log(join(output, 'Gamedev Studio.exe'))
} finally {
  if (existsSync(staging) && (await realpath(staging)) === staging)
    await rm(staging, { recursive: true })
}
