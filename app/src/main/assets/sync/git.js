function gitPage() {
  const p = current(),
    files = changes(p)
  const list = files
    .map((f, i) => {
      const kind = !p.matrix[i][1] ? '新增' : !p.matrix[i][2] ? '删除' : '修改'
      return (
        '<div class="row"><label class="fill"><input type="checkbox" checked name="commit" value="' +
        i +
        '"><span class="fill">' +
        esc(f) +
        '<small>' +
        kind +
        '</small></span></label>' +
        (p.matrix[i][1] ? btn('历史', () => fileHistory(p, f), 'link') : '') +
        btn('差异', () => diff(p, f), 'link') +
        '</div>'
      )
    })
    .join('')
  return (
    header('版本管理') +
    `<div class="scroll">
    <div class="group"><div class="row">${badge('git-branch')}<span class="fill"><b>${esc(p.branch)}</b><small>${esc(p.remote)}</small></span></div>
    <div class="row"><span class="fill sub">上次拉取 ${esc(p.last)}</span>${btn(icon('arrow-down-to-line', 17) + '拉取', () => pull(p), 'link')}</div></div>
    <div class="pair section"><h2>本地修改 · ${files.length}</h2></div>
    ${
      list
        ? '<div class="group">' +
          list +
          '</div><textarea rows="2" aria-label="提交说明" id="message" placeholder="填写提交说明"></textarea>' +
          actions(
            '提交并推送',
            () => commit(p, true),
            false,
            '仅提交',
            () => commit(p, false),
          )
        : '<p class="sub">没有未提交的修改</p>'
    }
    <div class="pair section"><h2>待推送 · ${p.pending.length}</h2>${p.pending.length ? btn(icon('arrow-up-from-line', 17) + '推送', () => push(p), 'link') : ''}</div>
    ${p.pending.length ? '<div class="group">' + p.pending.map((m) => '<div class="row">' + icon('git-commit-horizontal') + esc(m) + '</div>').join('') + '</div>' : '<p class="sub">没有待推送的提交</p>'}
    <p class="sub" style="margin-top:24px">仅在主动确认后推送。项目文件始终保留在原目录。</p>
    ${p.remote ? opt('lock-keyhole', '访问凭据', () => credentials(p), p.account || '匿名访问') : '<p class="note">未配置可用的 HTTPS 远端，只能本地提交。</p>'}
  </div>`
  )
}
function diffHtml(parts) {
  return (
    '<pre class="diff">' +
    parts
      .map((part) => {
        const value = esc(part.value)
        if (part.added) return '<span>+ ' + value + '</span>'
        if (part.removed) return '<span class="minus">− ' + value + '</span>'
        return value
      })
      .join('') +
    '</pre>'
  )
}
async function diff(p, path) {
  task('计算差异', async () => {
    const parts = await repo(p).difference(path)
    show(base(path), '<p>' + esc(path) + '</p>' + diffHtml(parts) + btn('关闭', closeSheet, 'link'))
  })
}
function gitAction(p, label, action, next) {
  return task(label, async () => {
    if (p.readonly) throw Error('目录没有写入权限')
    await ensureClean(p)
    try {
      await call('probe', { id: p.id })
    } catch (e) {
      throw Error('无法取得 Git 锁或重命名文件，可继续阅读文档。' + e.message)
    }
    try {
      await action(repo(p))
    } finally {
      await refresh(p)
      persist()
      render()
    }
    next?.()
  })
}
function commit(p, andPush) {
  const msg = $('#message').value.trim(),
    files = changes(p)
  const selected = [...document.querySelectorAll('input[name=commit]:checked')].map((c) => files[+c.value])
  if (!selected.length) return toast('请选择要提交的文件')
  if (!msg) return toast('请填写提交说明')

  gitAction(
    p,
    '正在提交',
    (r) => r.commit(selected, msg),
    () => {
      if (andPush) push(p)
      else toast('已提交到本地')
    },
  )
}
function push(p) {
  if (!p.remote) return toast('请先配置 HTTPS 远端')
  if (p.noPush) return toast('当前账号没有推送权限')
  show(
    '推送到远端',
    '<p>' +
      esc(p.remote) +
      ' · ' +
      esc(p.upstream) +
      '</p><div class="note">' +
      p.pending.map(esc).join('<br>') +
      '</div>' +
      actions('确认推送', () =>
        gitAction(
          p,
          '正在推送',
          (r) => r.push(),
          () => toast('已推送到远端'),
        ),
      ),
  )
}
function pull(p) {
  if (!p.remote) return toast('请先配置 HTTPS 远端')
  gitAction(
    p,
    '正在拉取',
    async (r) => {
      await r.pull()
      p.last = new Date().toLocaleString('zh-CN')
    },
    () => toast('拉取完成'),
  )
}
