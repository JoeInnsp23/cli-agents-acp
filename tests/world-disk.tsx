import type { On } from './kit'
import type { Options, Recorded } from './world'

// The folders and files the files tab's tree lists and reads.
const DISK: Record<string, string | string[]> = {
  '/repo': ['src/', 'README.md', 'logo.png'],
  '/repo/src': ['parser.ts'],
  '/repo/README.md': '# Title\n\nSome text.\n',
  '/repo/src/parser.ts': 'const a = 1\nconst b = 3\n',
}
// What a path really is: a link's own name says nothing of where it leads.
const REAL: Record<string, { isLink?: true; size?: number; realPath?: string }> = {
  '/repo/link.pdf': { isLink: true, realPath: '/etc/passwd' },
  '/repo/big.ts': { size: 3_000_000 },
}
// The lock file this version of the mod carries, in its own folder.
const LOCK = '/mods/acp/bridge/package-lock.json'

/** What a folder of the mod's own files lists: the names under it, a folder where more is under. */
function listed(files: Record<string, string>, folder: string) {
  const under = Object.keys(files)
    .filter(path => path.startsWith(`${folder}/`))
    .map(path => path.slice(folder.length + 1).split('/'))
  return [...new Set(under.map(parts => parts[0] ?? ''))].map(name => ({
    name,
    kind: under.some(parts => parts[0] === name && parts.length > 1)
      ? ('dir' as const)
      : ('file' as const),
    size: 1,
    mtimeMs: 0,
    isLink: false,
  }))
}

/** The files the mod writes and the folder the files tab reads. */
function filesOf(on: On, w: Options, s: Recorded) {
  on('fs.write', ($, e) => {
    s.files[e.path] = e.text
    return { value: undefined }
  })
  on('fs.copy', ($, e) => {
    s.files[e.to] = e.from === LOCK ? (w.lock ?? '') : (s.files[e.from] ?? '')
    return { value: undefined }
  })
  // Packages once installed are still there.
  on('fs.exists', ($, e) => ({ value: e.path in s.files || e.path.endsWith('/node_modules') }))
  on('fs.list', ($, e) => {
    if (e.path.startsWith('/data')) return { value: listed(s.files, e.path) }
    s.looked.push(`list ${e.path}`)
    const names = DISK[e.path]
    return {
      value: (Array.isArray(names) ? names : []).map(name => ({
        name: name.replace('/', ''),
        kind: name.endsWith('/') ? ('dir' as const) : ('file' as const),
        size: 12_000,
        mtimeMs: 0,
        isLink: false,
      })),
    }
  })
  on('fs.stat', ($, e) => {
    s.looked.push(`stat ${e.path}`)
    const isDir = Array.isArray(DISK[e.path]) || e.path === '/repo'
    return {
      value: {
        kind: isDir ? ('dir' as const) : ('file' as const),
        size: REAL[e.path]?.size ?? 12_000,
        mtimeMs: 0,
        isLink: REAL[e.path]?.isLink ?? false,
        realPath: REAL[e.path]?.realPath ?? e.path,
      },
    }
  })
  on('fs.read', ($, e) => {
    if (e.path in s.files) return { value: s.files[e.path] ?? '' }
    s.looked.push(`read ${e.path}`)
    return { value: String(DISK[e.path] ?? '') }
  })
}

/** The programs the mod runs: git as the files tab runs it, npm, and the bridge's own process. */
function programs(on: On, w: Options, s: Recorded) {
  const ended = (exitCode: number, stdout: string, stderr: string) => ({
    value: { exitCode, stdout, stderr, isStdoutTruncated: false, isStderrTruncated: false },
  })
  on('process.run', ($, e) => {
    s.ran.push([...e.argv, e.init?.cwd ?? ''])
    if (e.argv[0] === 'npm') return ended(w.npmFails ? 1 : 0, '', w.npmFails ?? '')
    // A call the host refuses rejects with its reason.
    if (w.gitFails) return { deny: 'spawn git ENOENT' }
    // What git prints, or its refusal for a folder that is no repository.
    const stdout = w.git?.(e.argv.slice(1))
    return stdout === undefined
      ? ended(128, '', 'fatal: not a git repository')
      : ended(0, stdout, '')
  })
  on('process.hookEnv', () => ({
    value: {
      CLAUDE_PLUGIN_ROOT: '/mods/acp',
      CLAUDE_PID: '7',
      CLAUDE_PLUGIN_DATA: '/data',
      CLAUDE_CODE_SESSION_ID: 's1',
    },
  }))
  on('process.spawn', async function* ($, e, next) {
    s.spawned.push([...e.argv])
    if (w.bridgeError) {
      yield { stream: 'stderr' as const, text: w.bridgeError }
      return { value: { code: 1, signal: null } }
    }
    // The bridge makes its own folder under the one it is given, and says where its socket is.
    yield { stream: 'stdout' as const, text: 'listening /tmp/acp-x/s\n' }
    await new Promise<void>(resolve => {
      s.stop = resolve
      next.signal.addEventListener('abort', () => resolve())
    })
    return { value: { code: null, signal: 'SIGTERM' } }
  })
}

/** The machine beneath the mod: its files and its programs. */
export function disked(on: On, w: Options, s: Recorded) {
  filesOf(on, w, s)
  programs(on, w, s)
}
