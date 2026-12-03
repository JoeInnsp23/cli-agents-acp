export type Permission = {
  type: 'permission'
  requestId: string
  title: string
  kind?: string
  locations?: string[]
  input?: string
  options: { optionId: string; name: string; kind?: string }[]
}

// A command that removes files or discards work, as far as its words show: a word such as delete
// counts where it stands alone, as a command's own, and not inside code or a pattern searched for.
// No such list is complete: a script that deletes is not caught.
const REMOVES =
  /(^|[\s;&|(`])(sudo\s+)?(rm|rmdir|unlink|shred|trash|truncate|mkfs\S*|dd)([\s;&|)]|$)|(^|[\s;&|(])(delete|destroy|purge|prune|wipe|uninstall|clean)([\s;&|)]|$)|-delete\b|\breset\s+--hard\b|\bcheckout\s+--(\s|$)|\bgit\s+restore\b|\bpush\b.*(--force|\s-f\b)|\bbranch\s+-d\b|\bstash\s+(drop|clear)\b|\bdrop\s+(table|database)\b/i

/** Whether what an agent asks leave for removes or discards something: by the kind it gives, and
 * for a command or a kind that says nothing, by the command's own words. */
export function isDeletion(asked: { kind?: string; title: string }): boolean {
  if (asked.kind === 'delete') return true
  return asked.kind === undefined || asked.kind === 'execute' || asked.kind === 'other'
    ? REMOVES.test(asked.title)
    : false
}

/** Whether a request is one `/acp allow` answers for the person: never a change of mode, which is
 * how a seat held to a discussion would leave it, never one that removes or discards, and for a
 * seat only what reads or runs. */
export function isAllowable(asked: { kind?: string; title: string }, isSeat: boolean): boolean {
  if (asked.kind === 'switch_mode' || isDeletion(asked)) return false
  // A seat is answered for only where the request says it reads or runs: a kind that says nothing
  // can be a grant of wider access.
  return !isSeat || ['read', 'search', 'fetch', 'think', 'execute'].includes(asked.kind ?? '')
}
