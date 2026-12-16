const requests = new Map()
let ticket = 0
function call(op, args = {}) {
  return new Promise((resolve, reject) => {
    const id = ++ticket
    requests.set(id, { resolve, reject })
    AndroidHost.request(id, op, JSON.stringify(args))
  })
}
window.receive = (id, { value, error }) => {
  const pending = requests.get(id)
  if (!pending) return
  requests.delete(id)
  if (error) pending.reject(Error(error))
  else pending.resolve(value)
}
let busy = false
function report(error) {
  const conflict = ['CheckoutConflictError', 'MergeConflictError'].includes(error.code)
  const paths = error.data?.filepaths || error.data?.bothModified || []
  const message = conflict ? '远端与本地改动发生冲突。双方版本已保留，请处理冲突后重试。' : error.message
  show(
    conflict ? '已暂停拉取' : '操作未完成',
    '<p class="note warning">' +
      esc(message) +
      '</p><p>' +
      paths.map(esc).join('<br>') +
      '</p>' +
      btn('关闭', closeSheet, 'link'),
  )
}
async function task(label, work) {
  if (busy) return
  busy = true
  phone.dataset.busy = label
  try {
    await work()
  } catch (e) {
    report(e)
  } finally {
    busy = false
    delete phone.dataset.busy
  }
}
const repo = (p) => GitEngine.repository(p, call)
const changes = (p) => p.matrix.map((row) => row[0])
function project(root, extra = {}) {
  return {
    stars: [],
    color: ['purple', 'blue', 'orange', 'green'][state.projects.length % 4],
    location: root.internal ? '应用内部' : '手机公共目录',
    id: root.id,
    name: root.name,
    alias: state.removed.find((p) => p.id === root.id)?.alias,
    files: {},
    locked: [],
    matrix: [],
    pending: [],
    last: '尚未拉取',
    ...extra,
  }
}
async function gitStatus(p) {
  try {
    Object.assign(p, await repo(p).status())
    p.gitIssue = ''
  } catch (e) {
    p.gitIssue = '无法读取 Git 仓库 · ' + e.message
  }
}
async function refresh(p) {
  const data = await call('scan', { id: p.id })
  Object.assign(p, {
    git: false,
    branch: '',
    issue: '',
    gitIssue: '',
    matrix: [],
    pending: [],
    remote: '',
    ...data,
  })
  p.original = { ...p.files }
  p.stars = p.stars.filter((f) => typeof p.files[f] === 'string')
  state.recent = state.recent.filter(([id, f]) => id !== p.id || typeof p.files[f] === 'string')
  if (p.git) await gitStatus(p)
}
async function enterProject(root, extra = {}) {
  const p = getProject(root.id) || project(root, extra)
  await drainSaves(p)
  try {
    await refresh(p)
    Object.assign(p, extra)
  } catch (error) {
    p.issue = error.message
    p.readonly = true
    touch(p)
    home()
    throw error
  }
  state.removed = state.removed.filter((r) => r.id !== p.id)
  touch(p)
  home()
  openFolder(p.id)
  recoverDrafts(p)
}
async function ensureClean(p) {
  await drainSaves(p)
  if (draftsFor(p).length) throw Error('有未保存草稿，请先在项目菜单处理')
}
async function mutate(p, op, args) {
  await ensureClean(p)
  await call(op, { id: p.id, ...args })
  await refresh(p)
  persist()
}
