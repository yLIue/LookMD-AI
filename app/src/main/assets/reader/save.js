// The base snapshot travels with each draft, including across process death.
const saves = new Map()
const draftKey = (p, path) => 'draft/' + p.id + '/' + path
function draftsFor(p) {
  const keys = new Set([...Object.keys(localStorage), ...saves.keys()])
  return [...keys].filter((k) => k.startsWith(draftKey(p, '')))
}
function cacheDraft(job, key, text, original) {
  job.snapshot = { text, original }
  try {
    localStorage.setItem(key, JSON.stringify(job.snapshot))
  } catch {
    toast('草稿空间不足，请勿退出应用')
  }
}
function saveLabel(p, path, message) {
  if (view.id === p.id && view.path === path && $('#saved')) $('#saved').textContent = message
}
function scheduleSave(p, path) {
  const key = draftKey(p, path)
  const job = saves.get(key) || {}
  saves.set(key, job)
  clearTimeout(job.timer)
  saveLabel(p, path, '保存中…')
  cacheDraft(job, key, p.files[path], p.original[path])
  job.timer = setTimeout(() => saveNow(p, path), 400)
}
function saveNow(p, path) {
  const key = draftKey(p, path)
  const job = saves.get(key)
  if (!job || job.failed) return
  clearTimeout(job.timer)
  if (job.active) return job.active
  job.active = (async () => {
    try {
      while (true) {
        const text = p.files[path]
        const result = await call('save', { id: p.id, path, text, original: p.original[path] })
        if (result.conflict !== undefined) throw Error('外部版本已更改，已暂停自动保存')
        p.original[path] = text
        if (text === p.files[path]) break
        cacheDraft(job, key, p.files[path], text)
      }
      localStorage.removeItem(key)
      saves.delete(key)
      saveLabel(p, path, '已保存到本地')
      if (p.git) {
        await gitStatus(p)
        if (view.page === 'files' && current() === p && !sheet.open && !drawerOpen()) render()
      }
    } catch (e) {
      job.failed = true
      if (view.id === p.id && view.path === path && view.edit && !composing) {
        view.edit = false
        render()
      }
      saveLabel(p, path, '未保存 · 草稿待处理')
      if (!sheet.open) compareDraft(p, key, e.message)
    }
  })()
  return job.active
}
async function drainSaves(p) {
  for (const key of [...saves.keys()]) {
    if (key.startsWith(draftKey(p, ''))) await saveNow(p, key.slice(draftKey(p, '').length))
  }
}
function recoverDrafts(p) {
  const key = draftsFor(p)[0]
  if (key) compareDraft(p, key, '上次写入未完成')
}
function compareDraft(p, key, reason) {
  const path = key.slice(draftKey(p, '').length)
  const draft = saves.get(key)?.snapshot ?? JSON.parse(localStorage.getItem(key) || 'null')
  if (!draft) return
  const content =
    '<p>' +
    esc(path) +
    ' · ' +
    esc(reason) +
    '</p><h3>本地草稿</h3><pre class="diff">' +
    esc(draft.text) +
    '</pre>'
  show(
    '保留草稿',
    content +
      '<div id="external"></div>' +
      field('另存到项目根目录', 'copy', base(path).replace(/\.[^.]+$/, '') + '-草稿.md') +
      actions('另存草稿', () => resolveDraft(true), false, '稍后处理') +
      btn('重试原位置保存', () => resolveDraft(false), 'link'),
  )
  const box = $('#external')
  call('scan', { id: p.id })
    .then(({ files }) => {
      box.innerHTML =
        '<h3>外部版本</h3><pre class="diff">' + esc(files[path] ?? '文件已移动或删除') + '</pre>'
    })
    .catch(() => {
      box.textContent = '请重新授权后查看外部版本'
    })
  function resolveDraft(copy) {
    task('正在保存', async () => {
      const target = copy ? $('#copy').value.trim() : path
      if (copy) {
        if (!valid(target) || !md(target)) throw Error('请输入有效的 Markdown 文件名')
        await call('create', { id: p.id, path: target })
      }
      const result = await call('save', {
        id: p.id,
        path: target,
        text: draft.text,
        original: copy ? '' : draft.original,
      })
      if (result.conflict !== undefined) throw Error('外部版本仍有改动，请另存草稿')
      clearTimeout(saves.get(key)?.timer)
      saves.delete(key)
      localStorage.removeItem(key)
      view.edit = false
      await refresh(p)
      render()
      toast('已保存到本地')
      recoverDrafts(p)
    })
  }
}
