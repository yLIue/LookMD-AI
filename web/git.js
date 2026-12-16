import * as git from 'isomorphic-git'
import { Buffer } from 'buffer'
import { diffLines } from 'diff'
import { workspace, transport } from './transport.js'

export function repository(p, call) {
  const fs = workspace(p.id, call)
  const local = { fs, dir: '/' }
  const network = (url) => {
    const u = new URL(url)
    if (u.protocol !== 'https:' || u.username || u.password || u.search || u.hash)
      throw Error('仅支持不含凭据的 HTTPS 远端')
    return { ...local, url, http: transport(p.account, call), singleBranch: true }
  }
  const resolve = async (ref) => {
    try {
      return await git.resolveRef({ ...local, ref })
    } catch (e) {
      if (e.code !== 'NotFoundError') throw e
    }
  }
  const config = (path) => git.getConfig({ ...local, path })
  const author = async () => ({
    name: (await config('user.name')) || p.account || 'LookMD',
    email: (await config('user.email')) || 'reader@lookmd.local',
  })
  async function status() {
    const branch = await git.currentBranch(local)
    if (!branch) throw Error('当前仓库处于分离 HEAD 状态')
    const remoteName = (await config('branch.' + branch + '.remote')) || 'origin'
    const upstream = ((await config('branch.' + branch + '.merge')) || branch).replace(/^refs\/heads\//, '')
    const url = await config('remote.' + remoteName + '.url')
    let remote = ''
    if (url)
      try {
        remote = network(url).url
      } catch {}
    const head = await resolve('HEAD')
    const tracking = 'refs/remotes/' + remoteName + '/' + upstream
    const base = await resolve(tracking)
    const pending = []
    if (head && head !== base) {
      const shared = base ? await git.findMergeBase({ ...local, oids: [head, base] }) : []
      for (const entry of await git.log({ ...local, ref: head })) {
        if (shared.includes(entry.oid)) break
        pending.push(entry.oid.slice(0, 7) + '  ' + entry.commit.message.split('\n')[0])
      }
    }
    const matrix = (await git.statusMatrix(local)).filter(([, h, w, s]) => h !== w || h !== s)
    return { branch, remoteName, remote, upstream, head, pending, matrix }
  }
  async function verify() {
    const latest = await status()
    if (
      latest.head !== p.head ||
      latest.branch !== p.branch ||
      latest.remote !== p.remote ||
      latest.upstream !== p.upstream
    )
      throw Error('分支或远端已更改，请刷新后重试')
    return latest
  }
  async function commit(selected, message) {
    const { matrix } = await verify()
    if (matrix.some(([f, h, w, s]) => h !== s && (!selected.includes(f) || s !== w)))
      throw Error('存在独立的暂存改动，请先使用原 Git 客户端处理')
    for (const filepath of selected) {
      const row = matrix.find(([f]) => f === filepath)
      if (!row) throw Error('文件状态已变化，请刷新')
      if (row[2] === 0) await git.remove({ ...local, filepath })
      else await git.add({ ...local, filepath })
    }
    await git.commit({ ...local, message, author: await author() })
  }
  const target = () => ({ ...network(p.remote), ref: p.branch, remote: p.remoteName, remoteRef: p.upstream })
  async function pull() {
    await verify()
    const { fetchHead } = await git.fetch(target())
    const { matrix } = await verify()
    if (matrix.some(([, h, , s]) => h !== s)) throw Error('请先提交暂存区改动再拉取')
    // Plan the merge without moving HEAD. Checkout checks the worktree before writing.
    const plan = await git.merge({
      ...local,
      ours: p.branch,
      theirs: fetchHead,
      noUpdateBranch: true,
      author: await author(),
    })
    if (plan.alreadyMerged) return
    await git.checkout({ ...local, ref: plan.oid, noUpdateHead: true })
    await git.writeRef({ ...local, ref: 'refs/heads/' + p.branch, value: plan.oid, force: true })
  }
  async function push() {
    await verify()
    const result = await git.push(target())
    if (!result.ok || Object.values(result.refs).some((r) => !r.ok))
      throw Error('远端拒绝推送，请检查权限或先拉取')
  }
  async function difference(filepath) {
    const row = p.matrix.find(([f]) => f === filepath)
    const decoder = new TextDecoder('utf-8', { fatal: true })
    const old = row[1] ? decoder.decode((await git.readBlob({ ...local, oid: p.head, filepath })).blob) : ''
    const next = row[2] ? decoder.decode(await fs.promises.readFile(filepath)) : ''
    return diffLines(old, next)
  }
  async function history(filepath, limit = 20) {
    if (!p.head || p.matrix.some(([f, h]) => f === filepath && !h)) return []
    let log
    try {
      log = await git.log({ ...local, ref: p.head, filepath, depth: limit })
    } catch (e) {
      // Ignored files are absent from the status matrix as well as HEAD.
      if (e.code === 'NotFoundError' && e.data.what.endsWith(':' + filepath + '"')) return []
      throw e
    }
    return log.slice(0, limit).map(({ oid, commit }) => ({
      oid,
      message: commit.message.split('\n')[0],
      author: commit.author.name,
      timestamp: commit.committer.timestamp,
    }))
  }
  async function previewRestore(filepath, oid) {
    const { head, branch } = p
    const target = Buffer.from((await git.readBlob({ ...local, oid, filepath })).blob)
    let original = null
    try {
      original = await fs.promises.readFile(filepath)
    } catch (e) {
      if (e.code !== 'ENOENT') throw e
    }
    const same = original !== null && target.equals(original)
    const parts = same ? [] : previewDiff(original, target)
    // Keep the exact bytes shown in the preview, including BOMs and line endings.
    async function restore() {
      if (p.readonly || p.locked.includes(filepath)) throw Error('文件只读，无法恢复')
      const latest = await verify()
      if (latest.head !== head || latest.branch !== branch) throw Error('分支已更改，请重新选择版本')
      if (latest.matrix.some(([f, h, , s]) => f === filepath && h !== s))
        throw Error('该文件有暂存改动，请先处理暂存区')
      await call('restore', {
        id: p.id,
        path: filepath,
        original: original?.toString('base64') ?? null,
        data: target.toString('base64'),
      })
    }
    return { same, parts, missing: original === null, size: target.length, restore }
  }
  return {
    status,
    commit,
    push,
    pull,
    difference,
    history,
    previewRestore,
    clone: (url) => git.clone(network(url)),
  }
}

function previewDiff(original, target) {
  // Bound the work on the WebView thread even for large or entirely rewritten files.
  if (target.length + (original?.length ?? 0) > 512 * 1024) return null
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
  let before, after
  try {
    before = original ? decoder.decode(original) : ''
    after = decoder.decode(target)
  } catch {
    return null
  }
  if (before.includes('\0') || after.includes('\0')) return null
  return diffLines(before, after, { timeout: 300 }) ?? null
}
