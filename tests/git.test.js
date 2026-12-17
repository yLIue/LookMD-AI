import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'

// Exercise the exact JS bundle shipped in the APK, without a native Node Buffer.
const context = vm.createContext({
  URL,
  crypto: globalThis.crypto,
  TextDecoder,
  TextEncoder,
  setTimeout,
  clearTimeout,
  console,
  Uint8Array,
  ArrayBuffer,
  DataView,
})
const { repository } = vm.runInContext(
  fs.readFileSync('app/src/main/assets/vendor/git.js', 'utf8') + ';GitEngine',
  context,
)

function testServer(root) {
  const git = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).trim()
  git('init', '-q', '-b', 'main')
  git('config', 'user.name', 'Desktop')
  git('config', 'user.email', 'desktop@example.org')
  git('config', 'receive.denyCurrentBranch', 'updateInstead')
  git('config', 'core.autocrlf', 'false')
  return {
    git,
    request: ({ url, method, body }) => {
      const advertise = method === 'GET'
      const service = advertise ? new URL(url).searchParams.get('service') : url.split('/').at(-1)
      const cmd = [service.slice(4), '--stateless-rpc']
      if (advertise) cmd.push('--advertise-refs')
      const response = execFileSync('git', [...cmd, '.'], { cwd: root, input: Buffer.from(body, 'base64') })
      const line = '# service=' + service + '\n'
      const prefix = advertise ? (line.length + 4).toString(16).padStart(4, '0') + line + '0000' : ''
      return {
        type: 'application/x-' + service + (advertise ? '-advertisement' : '-result'),
        body: Buffer.concat([Buffer.from(prefix), response]).toString('base64'),
      }
    },
  }
}
function adapter(root, server) {
  return async (op, args) => {
    if (op === 'http') return server.request(args)
    const file = path.join(root, args.path)
    assert.ok(file === root || file.startsWith(root + path.sep))
    if (op === 'restore') {
      const current = fs.existsSync(file) ? fs.readFileSync(file).toString('base64') : null
      if (current !== args.original) throw Error('文件在预览后已更改')
      return fs.writeFileSync(file, Buffer.from(args.data, 'base64'))
    }
    try {
      switch (args.action) {
        case 'stat': {
          const s = fs.statSync(file)
          return { directory: s.isDirectory(), size: s.size, modified: Math.floor(s.mtimeMs) }
        }
        case 'readdir':
          return fs.readdirSync(file)
        case 'read':
          return fs.readFileSync(file).toString('base64')
        case 'write':
          return fs.writeFileSync(file, Buffer.from(args.data, 'base64'))
        case 'mkdir':
          return fs.mkdirSync(file)
        case 'rmdir':
          return fs.rmdirSync(file)
        case 'unlink':
          return fs.unlinkSync(file)
        case 'rename':
          return fs.renameSync(file, path.join(root, args.to))
        default:
          throw Error(args.action)
      }
    } catch (e) {
      throw Error(e.code)
    }
  }
}
test('clone, independent worktree changes, selected commit, explicit push and conflict', async (t) => {
  fs.mkdirSync('build', { recursive: true })
  const dir = fs.mkdtempSync(path.resolve('build', 'git-test-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const phone = path.join(dir, 'phone'),
    desktop = path.join(dir, 'desktop')
  fs.mkdirSync(phone)
  fs.mkdirSync(desktop)
  const server = testServer(desktop)
  const write = (root, name, value) => fs.writeFileSync(path.join(root, name), value)
  const read = (root, name) => fs.readFileSync(path.join(root, name), 'utf8')
  const save = () => {
    server.git('add', '.')
    server.git('commit', '-qm', 'desktop')
  }
  fs.mkdirSync(path.join(desktop, '笔记'))
  const first = '笔记/第一章.md',
    second = '笔记/第二章.md'
  write(desktop, first, 'first')
  write(desktop, second, 'second')
  save()
  const p = { id: 'test' }
  const repo = repository(p, adapter(phone, server))
  const refresh = async () => Object.assign(p, await repo.status())
  await repo.clone('https://example.org/demo/book.git')
  await refresh()
  assert.equal(p.branch, 'main')
  assert.equal(p.matrix.length, 0)
  write(phone, first, '本地修改')
  write(desktop, second, '远端修改')
  save()
  await repo.pull()
  assert.equal(read(phone, first), '本地修改')
  assert.equal(read(phone, second), '远端修改')
  write(phone, 'draft.md', 'draft')
  await refresh()
  assert.equal(p.matrix.length, 2)
  await repo.commit([first], '手机提交')
  await refresh()
  assert.equal(p.pending.length, 1)
  assert.equal(p.matrix[0][0], 'draft.md')
  assert.equal(read(desktop, first), 'first')
  await repo.push()
  await refresh()
  assert.equal(read(desktop, first), '本地修改')
  assert.equal(p.pending.length, 0)
  write(desktop, first, '新远端内容')
  save()
  write(phone, first, '另一份本地内容')
  await assert.rejects(repo.pull(), (e) => e.code === 'CheckoutConflictError')
  assert.equal(read(phone, first), '另一份本地内容')
  assert.equal(read(desktop, first), '新远端内容')
  execFileSync('git', ['-C', phone, 'fsck', '--full'])
})

test('history follows edited renames and moves, restoring only to the current path', async (t) => {
  fs.mkdirSync('build', { recursive: true })
  const dir = fs.mkdtempSync(path.resolve('build', 'renames-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const { git } = testServer(dir)
  const old = 'Day 04 12.15 介词.md'
  const renamed = 'Day 04 12.16 介词.md'
  const file = '英语/' + renamed
  const write = (name, text) => fs.writeFileSync(path.join(dir, name), text)
  const save = (msg) => {
    git('add', '-A')
    git('commit', '-qm', msg)
  }
  const first = '# Day 04\n' + '练习句子\n'.repeat(10)
  write(old, first)
  write('无关.md', '单独删除的文件\n')
  save('first')
  git('mv', old, renamed)
  git('rm', '-q', '无关.md')
  write(renamed, first + '补充例句\n')
  save('rename with edits')
  fs.mkdirSync(path.join(dir, '英语'))
  git('mv', renamed, file)
  save('move')
  write(old, '旧路径已被其他笔记占用')
  save('reuse old path')
  const p = { id: 'test', locked: [] }
  const repo = repository(p, adapter(dir))
  Object.assign(p, await repo.status())
  const expected = git('log', '--follow', '--format=%H', '--', file).split(/\r?\n/)
  const entries = await repo.history(file)
  assert.deepEqual(
    Array.from(entries, (e) => e.oid),
    expected,
  )
  assert.deepEqual(
    Array.from(entries, (e) => e.filepath),
    [file, renamed, old],
  )
  assert.deepEqual(
    Array.from(await repo.history(file, 2), (e) => e.oid),
    expected.slice(0, 2),
  )
  const original = entries[2]
  const preview = await repo.previewRestore(file, original.oid, original.filepath)
  assert.equal(preview.same, false)
  await preview.restore()
  assert.equal(fs.readFileSync(path.join(dir, file), 'utf8'), first)
  assert.equal(fs.readFileSync(path.join(dir, old), 'utf8'), '旧路径已被其他笔记占用')
  assert.ok(!fs.existsSync(path.join(dir, renamed)))
  assert.equal(git('show', ':' + file), first + '补充例句')
  assert.equal(git('rev-parse', 'HEAD'), p.head)
})

test('history does not follow copies, ambiguous deletions or unrelated replacements', async (t) => {
  fs.mkdirSync('build', { recursive: true })
  const dir = fs.mkdtempSync(path.resolve('build', 'copies-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const { git } = testServer(dir)
  const write = (name, text) => fs.writeFileSync(path.join(dir, name), text)
  write('kept.md', 'copy source')
  for (const name of ['one.md', 'two.md', 'three.md']) write(name, 'common content\n')
  git('add', '.')
  git('commit', '-qm', 'initial')
  git('rm', '-q', 'one.md', 'two.md', 'three.md')
  write('copy.md', 'copy source')
  write('ambiguous.md', 'common content\nmore\n')
  write('other.md', 'unrelated')
  git('add', '.')
  git('commit', '-qm', 'add and remove')
  const head = git('rev-parse', 'HEAD')
  const repo = repository({ id: 'test', matrix: [], head }, adapter(dir))
  for (const file of ['copy.md', 'ambiguous.md', 'other.md']) {
    assert.deepEqual(
      Array.from(await repo.history(file), (e) => e.oid),
      [head],
    )
  }
})

test('file history restores one worktree file, preserving HEAD, index, bytes and other edits', async (t) => {
  fs.mkdirSync('build', { recursive: true })
  const dir = fs.mkdtempSync(path.resolve('build', 'history-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const { git } = testServer(dir)
  const file = '笔记/第一章.md'
  const target = path.join(dir, file)
  const other = path.join(dir, '第二章.md')
  fs.mkdirSync(path.dirname(target))
  const p = { id: 'test', locked: [] }
  const repo = repository(p, adapter(dir))
  const refresh = async () => Object.assign(p, await repo.status())
  const save = (msg) => {
    git('add', '.')
    git('commit', '-qm', msg)
    return git('rev-parse', 'HEAD')
  }
  fs.writeFileSync(other, '初稿')
  save('before')
  const first = '\uFEFF# 第一版\r\n'
  fs.writeFileSync(target, first)
  fs.writeFileSync(path.join(dir, 'a.png'), Buffer.from([0, 255, 9]))
  const old = save('first')
  fs.writeFileSync(other, '不相关')
  save('unrelated')
  fs.writeFileSync(target, '第二版')
  const head = save('second')
  fs.writeFileSync(target, '工作区')
  fs.writeFileSync(other, '暂存')
  git('add', '第二章.md')
  fs.writeFileSync(other, '未暂存')
  fs.writeFileSync(path.join(dir, 'new.md'), 'untracked')
  await refresh()
  assert.equal((await repo.history('new.md', 20)).length, 0)
  assert.equal((await repo.history(file, 1)).length, 1)
  assert.deepEqual(
    Array.from(await repo.history(file, 20), (v) => v.oid),
    [head, old],
  )
  const preview = await repo.previewRestore(file, old)
  assert.equal(preview.parts.find((part) => part.added).value, first)
  assert.equal(preview.parts.find((part) => part.removed).value, '工作区')
  assert.equal(fs.readFileSync(target, 'utf8'), '工作区')
  fs.writeFileSync(target, '外部修改')
  await assert.rejects(preview.restore(), /预览后已更改/)
  assert.equal(fs.readFileSync(target, 'utf8'), '外部修改')
  const plan = await repo.previewRestore(file, old)
  p.locked = [file]
  await assert.rejects(plan.restore(), /只读/)
  p.locked = []
  await plan.restore()
  assert.equal(fs.readFileSync(target, 'utf8'), first)
  assert.equal((await repo.previewRestore(file, old)).same, true)
  assert.equal(git('rev-parse', 'HEAD'), head)
  assert.equal(git('show', ':' + file), '第二版')
  assert.equal(git('show', ':第二章.md'), '暂存')
  assert.equal(fs.readFileSync(other, 'utf8'), '未暂存')
  fs.unlinkSync(target)
  const deleted = await repo.previewRestore(file, head)
  assert.equal(deleted.missing, true)
  await deleted.restore()
  assert.equal(fs.readFileSync(target, 'utf8'), '第二版')
  fs.writeFileSync(path.join(dir, 'a.png'), 'local')
  const binary = await repo.previewRestore('a.png', old)
  assert.equal(binary.parts, null)
  await binary.restore()
  assert.deepEqual(fs.readFileSync(path.join(dir, 'a.png')), Buffer.from([0, 255, 9]))
  fs.writeFileSync(target, '暂存版')
  git('add', file)
  await assert.rejects((await repo.previewRestore(file, old)).restore(), /暂存/)
  git('commit', '-qm', 'new head')
  await assert.rejects(plan.restore(), /分支/)
  assert.equal(fs.readFileSync(target, 'utf8'), '暂存版')
})
