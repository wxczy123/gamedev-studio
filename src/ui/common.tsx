import { useState, useEffect, useRef, type ReactNode, type PointerEvent } from 'react'
import { X } from 'lucide-react'
import Markdown from 'react-markdown'
import gfm from 'remark-gfm'
import { imageFile, textFile, projectPath } from '../artifacts'
import type { Desk, Prefs, GitInfo } from '../shared'
export const call = window.studio.call
export function time(value: number) {
  return new Date(value).toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
}
export const fileName = (path: string) => path.split(/[\\/]/).at(-1)
export const states = {
  completed: '已完成',
  unknown: '待核对',
  failed: '失败',
  starting: '启动中',
  inProgress: '执行中',
  interrupted: '已中断',
  running: '运行中',
  exited: '已退出',
  stopped: '已停止',
}
export interface Actions {
  openFile: (file: string, turn?: string) => Promise<void>
  viewJob: (job: import('../shared').Job) => Promise<void>
  suggest: (text: string) => void
  desk: Desk
  patch: (p: Partial<Prefs>) => void
  git?: GitInfo
  refresh: () => void
  show: (name: string) => void
  toast: (text: string) => void
  openChat: () => void
}
export function Modal({
  title,
  close,
  children,
}: {
  title: string
  close: () => void
  children: ReactNode
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [message, setMessage] = useState('')
  useEffect(() => {
    const listener = (e: Event) => setMessage((e as CustomEvent<string>).detail)
    window.addEventListener('studio-message', listener)
    return () => window.removeEventListener('studio-message', listener)
  }, [])
  useEffect(() => {
    dialog.current?.showModal()
  }, [])
  return (
    <dialog
      ref={dialog}
      onCancel={close}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <div className="modal">
        <div className="bar">
          <b>{title}</b>
          <span className="spacer" />
          <button title="关闭" onClick={close}>
            <X />
          </button>
        </div>
        {message && (
          <p role="alert" className="modalMessage">
            {message}
          </p>
        )}
        <div className="modalBody">{children}</div>
      </div>
    </dialog>
  )
}
export function ArtifactThumbnail({
  file,
  alt,
  workspace,
  open,
}: {
  file: string
  alt: string
  workspace?: string
  open?: (file: string) => void
}) {
  const path = projectPath(file)
  const [url, setUrl] = useState('')
  useEffect(() => {
    let live = true
    setUrl('')
    if (workspace && path && imageFile.test(path)) {
      call('thumb', { id: workspace, file: path })
        .then((value) => {
          if (live) setUrl(value)
        })
        .catch(() => {})
    }
    return () => {
      live = false
    }
  }, [workspace, path])
  if (!url)
    return (
      <button className="artifactLink" disabled={!path || !open} onClick={() => open?.(path)}>
        {alt || fileName(path) || '图片'}
      </button>
    )
  return (
    <button className="artifactThumb" title="在成果审查中打开" onClick={() => open?.(path)}>
      <img src={url} alt={alt || fileName(path)} />
      <span>{alt || fileName(path)}</span>
    </button>
  )
}

export function MarkdownView({
  text,
  open,
  workspace,
}: {
  text: string
  open?: (file: string) => void
  workspace?: string
}) {
  function link(raw: string | undefined, label: ReactNode) {
    const file = projectPath(raw ?? '')
    if (!file || !open || !(imageFile.test(file) || textFile.test(file)))
      return <span title={raw}>{label}</span>
    if (imageFile.test(file))
      return (
        <ArtifactThumbnail
          file={file}
          alt={typeof label === 'string' ? label : ''}
          workspace={workspace}
          open={open}
        />
      )
    return (
      <button className="artifactLink" title={file} onClick={() => open(file)}>
        {label || fileName(file)}
      </button>
    )
  }
  return (
    <div className="markdown">
      <Markdown
        remarkPlugins={[gfm]}
        urlTransform={(url) => url}
        components={{
          pre: ({ children, node }) =>
            node?.children.some(
              (n) =>
                n.type === 'element' &&
                String(n.properties.className).includes('language-gamedev-studio'),
            ) ? (
              <details>
                <summary>Studio 试玩单</summary>
                <pre>{children}</pre>
              </details>
            ) : (
              <pre>{children}</pre>
            ),
          a: ({ children, href }) => link(href, children),
          img: ({ alt, src }) =>
            typeof src === 'string' ? (
              <ArtifactThumbnail file={src} alt={alt || ''} workspace={workspace} open={open} />
            ) : (
              <span>{alt || '图片'}</span>
            ),
        }}
      >
        {text}
      </Markdown>
    </div>
  )
}
export function useWidth(key: string, initial: number, min: number, max: number) {
  const [width, set] = useState(Number(localStorage.getItem(key)) || initial)
  function resize(e: PointerEvent) {
    const start = e.clientX
    const move = (m: globalThis.PointerEvent) => {
      const px = Math.min(max, Math.max(min, width + (m.clientX - start) * (key === 'left' ? 1 : -1)))
      set(px)
      localStorage.setItem(key, String(px))
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', () => window.removeEventListener('pointermove', move), {
      once: true,
    })
  }
  return { width, resize }
}
