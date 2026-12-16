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
