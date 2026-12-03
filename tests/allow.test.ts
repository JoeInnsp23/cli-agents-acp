import { expect, test } from 'claude-code/testing'
import { isAllowable, isDeletion } from '../hooks/allow'
import { askedOf } from '../hooks/view'

test('a request is taken for a deletion when its kind says so or its command is one that removes or discards, and anything unsure asks', () => {
  const asks = (kind: string, title: string) => isDeletion({ kind, title })
  expect(asks('delete', 'Delete old.ts')).toBe(true)
  expect(
    [
      'ls -la src',
      'cat a.ts | grep rm_rf',
      'git status && git diff',
      'grep -rn "remove" src',
      'npm test',
      'echo done > out.txt',
      'mkdir -p build',
      'grep -n "delete\\|destroy" src/a.ts',
      "node -e 'setTimeout(() => r.destroy(), 50); server.close()'",
      'git log --oneline -- src/clean.ts',
    ].filter(title => asks('execute', title)),
  ).toEqual([])
  expect(
    [
      'rm -rf build',
      'sudo rm x',
      'rmdir old',
      'git clean -fd',
      'git reset --hard HEAD~1',
      'git checkout -- src',
      'git restore .',
      'find . -name "*.log" -delete',
      'find . -exec rm {} +',
      'git push --force',
      'git branch -D old',
      'git stash drop',
      'truncate -s 0 a.log',
      'kubectl delete pod x',
      'make clean',
      'trash notes.txt',
      'docker system prune',
      'npm uninstall left-pad',
      'terraform destroy',
      'make clean; make all',
      'make all && make clean',
      '(cd build && rm -rf out)',
    ].filter(title => !asks('execute', title)),
  ).toEqual([])
  expect([
    asks('read', 'Read rm.ts'),
    asks('edit', 'Write note.txt'),
    asks('other', 'rm -rf x'),
  ]).toEqual([false, false, true])
})

test('what /acp allow answers for the person is never a change of mode nor a deletion, and for a roundtable’s seat never a write', () => {
  const ok = (kind: string, title: string, isSeat = false) => isAllowable({ kind, title }, isSeat)
  expect([
    ok('read', 'Read a.ts'),
    ok('execute', 'ls -la'),
    ok('edit', 'Write note.txt'),
    ok('fetch', 'GET example.com'),
  ]).toEqual([true, true, true, true])
  // Leaving plan mode is how a seat held to a discussion would get out of it.
  expect([
    ok('switch_mode', 'ExitPlanMode'),
    ok('switch_mode', 'ExitPlanMode', true),
    ok('execute', 'rm -rf build'),
    ok('delete', 'Delete a.ts'),
  ]).toEqual([false, false, false, false])
  expect([
    ok('read', 'Read a.ts', true),
    ok('execute', 'git show HEAD', true),
    ok('edit', 'Write note.txt', true),
    ok('move', 'Rename a.ts', true),
  ]).toEqual([true, true, false, false])
  // A seat is answered for only where the request says it reads or runs: one of a kind that says
  // nothing, as a grant of wider access is, comes to the person.
  expect([
    ok('other', 'Additional sandbox permissions', true),
    isAllowable({ title: 'Additional sandbox permissions' }, true),
    ok('other', 'Additional sandbox permissions'),
  ]).toEqual([false, false, true])
})

test('a permission question says what is asked in the agent’s own words on one line, with what it would touch', () => {
  const asked = {
    type: 'permission' as const,
    requestId: '1',
    title: 'Additional sandbox\npermissions',
    kind: 'execute',
    locations: ['/repo/src', '/repo/package.json'],
    input: '{"permissions":{"network":true}}',
    options: [],
  }
  expect(askedOf('codex, not Claude,', asked)).toBe(
    'The ACP agent codex, not Claude, asks leave for what it calls "Additional sandbox permissions" (execute; touching /repo/src, /repo/package.json; with {"permissions":{"network":true}}). Allow it?',
  )
  expect(
    askedOf('agy, not Claude,', {
      ...asked,
      title: 'ls -la',
      kind: undefined,
      locations: undefined,
      input: undefined,
    }),
  ).toBe('The ACP agent agy, not Claude, asks leave for what it calls "ls -la". Allow it?')
})
