async function reloadLibrary() {
  for (const p of state.projects) {
    p.files ??= {}
    p.pending ??= []
    p.matrix ??= []
    p.locked ??= []
    p.last ||= '尚未拉取'
    await drainSaves(p)
    try {
      await refresh(p)
    } catch (e) {
      p.issue = e.message
      p.readonly = true
    }
  }
  if (view.edit && (isReadOnly() || typeof current().files[view.path] !== 'string')) view.edit = false
  render()
  const pending = state.projects.find((p) => !p.issue && draftsFor(p).length)
  if (pending) recoverDrafts(pending)
}
window.onBackground = () => {
  if (view.edit && !composing) flush()
  if (current()) drainSaves(current())
  persist()
}
window.onForeground = () => {
  if (!busy && !composing && !sheet.open && !drawerOpen()) task('检查外部修改', reloadLibrary)
}
window.addEventListener('unhandledrejection', (e) => report(e.reason))
window.addEventListener('DOMContentLoaded', () => task('正在打开项目', reloadLibrary))
