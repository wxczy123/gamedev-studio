export type Engine = 'Godot' | 'Unity' | 'Unreal' | 'Web' | 'Folder'

export interface Copy {
  cwd: string
  name: string
  engine: Engine
  /** Relative path within the project, "." for its root. */
  relative: string
  version?: string
  mainScene?: string
}

/** Every result is a relative path (forward slashes, no res:// prefix). */
export interface Contents {
  scenes: string[]
  tests: string[]
  images: string[]
  docs: string[]
  truncated: boolean
}

export interface RunOptions {
  id: string
  cwd: string
  exe: string
  /** Absolute Studio-owned storage outside the selected game. */
  dataDir: string
  scene?: string
  test?: string
  parent?: number
}

export type RunEvent =
  | { type: 'started'; pid: number; importing?: boolean }
  | { type: 'log'; text: string }
  | { type: 'exit'; status: 'exited' | 'failed' | 'stopped'; code: number | null }
