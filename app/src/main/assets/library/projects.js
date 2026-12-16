const field = (name, id, value = '', placeholder = '') =>
  `<label class="field" for="${id}">${name}</label><input type="text" id="${id}" value="${esc(value)}" placeholder="${esc(placeholder)}">`
const valid = (n) => n && !/[\\/:*?"<>|]/.test(n) && !['.', '..', '.git'].includes(n.toLowerCase())
const goGit = (p) =>
  task('检查仓库', async () => {
    await ensureClean(p)
    await refresh(p)
    if (p.gitIssue) throw Error(p.gitIssue)
    go({ page: 'git', id: p.id })
  })
function addProject() {
  show(
    '添加项目',
    opt('git-fork', '克隆仓库', cloneSheet, 'GitHub、Gitee 或自建 Git 服务') +
      opt('folder-open', '打开已有文件夹', pickFolder, '在原位置读写手机中的文件'),
  )
}

function pickFolder() {
  if (!state.removed.length) return selectTree()
  show(
    '打开已有文件夹',
    opt('folder-open', '选择手机文件夹', selectTree) +
      state.removed
        .map((p) =>
          opt(
            'folder',
            projectName(p),
            () => task('打开项目', () => enterProject(p, p)),
            '重新关联 · ' + projectLocation(p),
          ),
        )
        .join(''),
  )
}
function selectTree() {
  task('请选择目录', async () => enterProject(await call('pick')))
}
const projectLocation = (p) => (p.alias ? p.name + ' · ' : '') + p.location
function projectMatches(p, query, path = '') {
  return (
    join(p.name, path).toLowerCase().includes(query) ||
    (p.alias && join(p.alias, path).toLowerCase().includes(query))
  )
}
function editProjectAlias(p) {
  show(
    '修改项目别称',
    field('项目别称', 'project-alias', p.alias, p.name) +
      '<p>仅在本机显示，不会重命名文件夹。留空恢复原名「' +
      esc(p.name) +
      '」。</p>' +
      actions('保存', () => {
        const alias = $('#project-alias').value.trim()
        p.alias = alias === p.name ? '' : alias
        persist()
        render()
      }),
  )
  $('#project-alias').focus()
}
function projectMenu(p) {
  show(
    projectName(p),
    '<p>' +
      esc(projectLocation(p)) +
      ' · ' +
      esc(p.issue || p.gitIssue || p.remote || p.branch || '普通目录') +
      '</p>' +
      (p.issue
        ? opt('folder-open', '重新选择原目录', selectTree)
        : opt('folder-open', '打开项目', () => task('读取项目', () => enterProject(p)))) +
      opt('pencil', '修改项目别称', () => editProjectAlias(p)) +
      (draftsFor(p).length ? opt('files', '处理未保存草稿', () => recoverDrafts(p)) : '') +
      (p.branch
        ? opt(
            'git-branch',
            '版本管理',
            () => goGit(p),
            changes(p).length + ' 个本地修改 · ' + p.pending.length + ' 个待推送提交',
          )
        : '') +
      opt('folder-minus', '从项目列表移除', () => removeProject(p, false), '仅解除关联，保留所有文件') +
      (p.readonly ? '' : opt('trash-2', '删除本地文件', () => removeProject(p, true))),
  )
}
function removeProject(p, del) {
  show(
    del ? '删除本地文件？' : '从项目列表移除？',
    '<p>' +
      esc(p.alias ? p.alias + '（' + p.name + '）' : p.name) +
      ' · ' +
      (del
        ? '将删除该目录下的全部原文件，此操作不可撤销。'
        : '保留本地文件，可通过打开已有文件夹重新关联。') +
      '</p>' +
      (del && p.gitIssue
        ? '<p class="note warning">仓库状态未知，可能丢失未提交和未推送的内容。</p>'
        : del && p.branch
          ? '<p class="note warning">未提交文件 ' +
            changes(p).length +
            ' 个，待推送提交 ' +
            p.pending.length +
            ' 个。删除后将丢失本地改动。</p>'
          : '') +
      actions(
        del ? '确认删除' : '移除',
        () =>
          task('更新项目', async () => {
            if (del) {
              await ensureClean(p)
              await call('removeRoot', { id: p.id })
            } else {
              const { id, name, alias, location, color, account, stars, last, noPush } = p
              state.removed.push({ id, name, alias, location, color, account, stars, last, noPush })
            }
            state.projects = state.projects.filter((o) => o !== p)
            state.recent = state.recent.filter((r) => r[0] !== p.id)
            persist()
            home()
          }),
        del,
      ),
  )
}
