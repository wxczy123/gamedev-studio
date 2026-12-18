import { build } from 'esbuild'
import { copyFile } from 'node:fs/promises'
const common = { bundle: true, logLevel: 'info', charset: 'utf8' }
await Promise.all([
  build({
    ...common,
    entryPoints: { main: 'src/main/index.ts', preload: 'src/main/preload.ts' },
    platform: 'node',
    format: 'cjs',
    target: 'node24',
    external: ['electron', 'koffi'],
    outdir: 'dist',
    outExtension: { '.js': '.cjs' },
  }),
  build({
    ...common,
    entryPoints: ['src/ui/ui.tsx'],
    platform: 'browser',
    target: 'chrome140',
    minify: true,
    outdir: 'dist',
  }),
])
await copyFile('src/ui/index.html', 'dist/index.html')
