import * as git from 'isomorphic-git'
import { Buffer } from 'buffer'

// Count shared bytes in newline-delimited spans of at most 64 bytes, as in Git's
// rename heuristic. Repeated lines only count as often as they occur on both sides.
function spans(bytes) {
  const counts = new Map()
  const text = Buffer.from(bytes).toString('latin1').replace(/\r\n/g, '\n')
  let start = 0
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== '\n' && i - start < 63 && i + 1 < text.length) continue
    const span = text.slice(start, i + 1)
    counts.set(span, (counts.get(span) || 0) + 1)
    start = i + 1
  }
  return counts
}

async function matchSource(local, target, deleted) {
  const exact = deleted.filter((file) => file.oid === target)
  if (exact.length) return exact.length === 1 ? exact[0].path : undefined

  // Bound approximate matching on mobile. Pure moves above these limits still work.
  if (!deleted.length || deleted.length > 64) return
  const read = async (oid) => (await git.readBlob({ ...local, oid })).blob
  const bytes = await read(target)
  if (!bytes.length || bytes.length > 512 * 1024 || bytes.includes(0)) return
  const wanted = spans(bytes)
  let best = 0
  let source
  for (const file of deleted) {
    const old = await read(file.oid)
    const size = Math.max(bytes.length, old.length)
    if (size > 512 * 1024 || Math.min(bytes.length, old.length) < size / 2 || old.includes(0)) continue
    let shared = 0
    for (const [span, count] of spans(old)) {
      shared += span.length * Math.min(count, wanted.get(span) || 0)
    }
    const score = shared / size
    if (score < 0.5 || score < best) continue
    source = score === best ? undefined : file.path
    best = score
  }
  return source
}

async function previousPath(local, entry, filepath) {
  // A path can start at a merge or shallow boundary with no unique predecessor.
  if (entry.commit.parent.length !== 1) return
  const [, parent] = await git.log({ ...local, ref: entry.oid, depth: 2 })
  if (!parent) return
  const deleted = []
  const added = new Map()
  await git.walk({
    ...local,
    trees: [git.TREE({ ref: parent.oid }), git.TREE({ ref: entry.oid })],
    map: async (path, [before, after]) => {
      if (before && after) {
        if ((await before.oid()) === (await after.oid())) return null
        return
      }
      const item = before || after
      if ((await item.type()) !== 'blob') return
      if (before) deleted.push({ path, oid: await before.oid() })
      else added.set(path, await after.oid())
    },
  })
  const target = added.get(filepath)
  if (!target) return
  // Don't borrow a deleted file that moved intact to a different destination.
  added.delete(filepath)
  const moved = new Set(added.values())
  return matchSource(
    local,
    target,
    deleted.filter((file) => !moved.has(file.oid)),
  )
}

export async function fileHistory(local, ref, filepath, limit) {
  const options = { ...local, cache: {} }
  const versions = []
  while (filepath && versions.length < limit) {
    const depth = limit - versions.length
    let log
    try {
      log = await git.log({ ...options, ref, filepath, depth })
    } catch (e) {
      // Ignored files are absent from the status matrix as well as HEAD.
      if (e.code === 'NotFoundError' && e.data.what.endsWith(':' + filepath + '"')) break
      throw e
    }
    for (const { oid, commit } of log.slice(0, depth)) {
      versions.push({
        oid,
        filepath,
        message: commit.message.split('\n')[0],
        author: commit.author.name,
        timestamp: commit.committer.timestamp,
      })
    }
    if (!log.length || versions.length >= limit) break
    const oldest = log[log.length - 1]
    filepath = await previousPath(options, oldest, filepath)
    ref = oldest.commit.parent[0]
  }
  return versions
}
