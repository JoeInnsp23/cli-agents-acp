import type { EngineInterface } from 'claude-code'
import {
  changesOf,
  linesOf,
  listed,
  opened,
  read as readAs,
  refreshed,
  selected,
  unreadableOf,
  viewableOf,
  withinOf,
} from './files'
import { messageOf } from '../bridge'
import { allOf, alter, cwd } from '../state'

let isMac: boolean | undefined
// A diff longer than this is cut: the pane draws a window of it, but the state holds it all.
const DIFF_LINES = 4000

/** Asks git what changed in the folder the files tab looks at, the session's own unless it was
 * turned to an agent's; a folder git will not read says so there. */
export async function refresh($: EngineInterface) {
  const root = (await allOf($)).files.root || cwd
  const git = (args: string[]) => $.process.run(['git', ...args], { cwd: root })
  // Every file of a folder git does not track, not the folder alone; and only what is under this
  // folder, which may sit inside its repository.
  const status = await git(['status', '--porcelain=v1', '-z', '-uall', '--', '.']).catch(
    async error => {
      // A git that cannot be run leaves its reason in the tab, as one that ran and refused does:
      // the failure's toast is soon gone.
      await alter($, all => ({
        ...all,
        files: refreshed(
          { ...all.files, home: cwd, root },
          [],
          `git could not run: ${messageOf(error)}`,
        ),
      }))
      throw error
    },
  )
  const prefix = status.exitCode ? '' : (await git(['rev-parse', '--show-prefix'])).stdout.trim()
  const counted = status.exitCode ? undefined : await git(['diff', '--numstat', 'HEAD', '--', '.'])
  const changes = counted
    ? changesOf(status.stdout, counted.stdout, prefix, status.isStdoutTruncated)
    : []
  const failed = /not a git repository/.test(status.stderr)
    ? 'not a git repository'
    : status.stderr.trim().split('\n')[0] || 'git failed'
  const note = status.exitCode
    ? failed
    : status.isStdoutTruncated
      ? 'more than git could list at once'
      : ''
  // Asked once: only macOS has an opener that takes any file as text.
  isMac ??= await $.session.machine().then(
    machine => machine.sysname === 'Darwin',
    () => false,
  )
  await alter($, all => ({
    ...all,
    files: refreshed({ ...all.files, home: cwd, root, hasEditor: isMac === true }, changes, note),
  }))
  const { files } = await allOf($)
  // The file open is read again where it stood, so an agent's edit to it is seen as it lands.
  if (files.open !== null) {
    await openFile($, files.open, files.as)
    await alter($, all => ({
      ...all,
      files: { ...all.files, top: Math.max(0, Math.min(files.top, all.files.lines.length - 1)) },
    }))
  }
  // The tree's folders are listed again too, so a file an agent made shows.
  if (files.mode === 'tree') for (const path of ['', ...files.expanded]) await list($, path)
}

// A folder of more entries than this lists its first: the pane is no place to page through
// thousands.
const ENTRIES = 500

/** Lists one folder of the files tab's tree, by its path from the root; one that cannot be listed
 * is left empty. */
export async function list($: EngineInterface, path: string) {
  const { root } = (await allOf($)).files
  const entries = await $.fs.list(path ? `${root}/${path}` : root).catch(() => [])
  const items = entries
    .flatMap(entry =>
      entry.kind === 'other'
        ? []
        : [{ name: entry.name, isDir: entry.kind === 'dir', size: entry.size }],
    )
    .slice(0, ENTRIES)
  await alter($, all => ({ ...all, files: listed(all.files, path, items) }))
}

/** A file of the files tab's folder as it really is, for what reads it or hands it on: where it
 * is and its size, or why it is neither. A link is not followed, since its name says nothing of
 * where it leads, and nothing outside the folder is touched. */
async function fileOf(
  $: EngineInterface,
  path: string,
): Promise<{ at: string; size: number } | { refusal: string }> {
  const { root } = (await allOf($)).files
  const at = `${root}/${path}`
  const [home, file] = await Promise.all([
    $.fs.stat(root, { resolve: true }),
    $.fs.stat(at, { resolve: true }),
  ]).catch(() => [])
  if (!home || !file) return { refusal: `${path} is not there to open.` }
  if (file.isLink) return { refusal: `${path} is a link, which the pane does not follow.` }
  if (file.kind !== 'file') return { refusal: `${path} is not a file.` }
  if (!withinOf(home.realPath ?? root, file.realPath ?? at))
    return { refusal: `${path} is outside the folder.` }
  return { at, size: file.size }
}

/** Opens a file of the files tab's folder in the program the machine opens it with; as text where
 * asked, so that nothing a file names is run. */
export async function outside($: EngineInterface, path: string, isText: boolean) {
  const file = await fileOf($, path)
  if ('refusal' in file) return $.ui.toast(file.refusal)
  const flags = isText ? ['-t'] : []
  let ran = await $.process.run(['open', ...flags, file.at])
  // Where there is no `open`, the desktop's own opener.
  if (ran.exitCode && !isText) ran = await $.process.run(['xdg-open', file.at])
  $.ui.toast(
    ran.exitCode
      ? `${path} could not be opened: ${ran.stderr.trim().split('\n')[0] || 'no program took it'}`
      : `Sent ${path} to ${isText ? 'your text editor' : 'the program that opens it'}.`,
  )
}

/** Opens a changed file in the files tab as its diff against the last commit; one git does not
 * track is shown whole, as added. */
export async function openFile($: EngineInterface, path: string, as?: 'diff' | 'file') {
  const { files } = await allOf($)
  // A picture is not text to draw here: the machine's own viewer shows it.
  if (viewableOf(path)) return outside($, path, false)
  if ((as ?? (files.mode === 'tree' ? 'file' : 'diff')) === 'file') {
    // Read only once it is known to be a file of this folder, of a size and kind the pane holds:
    // wherever it was picked from.
    const file = await fileOf($, path)
    const refusal = 'refusal' in file ? file.refusal : unreadableOf(path, file.size)
    const text = refusal
      ? ''
      : await $.fs
          .read(`${files.root}/${path}`)
          .catch(error => `could not be read: ${messageOf(error)}`)
    // Why it is not shown is said in the file's place, as the file: the button beside it still
    // turns to its diff.
    await alter($, all => ({
      ...all,
      files: selected(
        refusal
          ? { ...opened(all.files, path, [{ kind: 'meta', text: refusal }]), as: 'file' }
          : readAs(all.files, path, text),
        path,
      ),
    }))
    return
  }
  const isNew = files.changes.find(change => change.path === path)?.how === 'untracked'
  const diff = await $.process.run(
    ['git', 'diff', ...(isNew ? ['--no-index', '--', '/dev/null', path] : ['HEAD', '--', path])],
    { cwd: files.root },
  )
  const lines = linesOf(diff.stdout)
  const shown =
    lines.length > DIFF_LINES
      ? [
          ...lines.slice(0, DIFF_LINES),
          {
            kind: 'meta' as const,
            text: `… ${lines.length - DIFF_LINES} more lines are not shown`,
          },
        ]
      : lines
  await alter($, all => ({
    ...all,
    files: selected(
      opened(
        all.files,
        path,
        shown.length
          ? shown
          : [{ kind: 'meta', text: diff.stderr.trim() || 'git shows no difference for this file' }],
      ),
      path,
    ),
  }))
}
