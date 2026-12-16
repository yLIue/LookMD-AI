function login(forClone = true) {
  task('申请授权码', async () => {
    const { code, interval } = await call('login')
    show(
      '使用 GitHub 登录',
      '<p>请在 GitHub 输入设备码，授权后回到 LookMD。</p><h2 id="device">' +
        esc(code) +
        '</h2>' +
        actions('打开 GitHub', () => call('browse', { url: 'https://github.com/login/device' })),
    )
    const marker = $('#device')
    let seconds = interval
    async function poll() {
      if (!marker.isConnected) return
      try {
        const user = await call('poll')
        if (!marker.isConnected) return
        if (user === 'slow_down') seconds += 5
        if (user === 'authorization_pending' || user === 'slow_down') return setTimeout(poll, seconds * 1000)
        state.user = user
        persist()
        if (forClone) repos()
        else render()
      } catch (e) {
        report(e)
      }
    }
    setTimeout(poll, seconds * 1000)
  })
}
function repos(page = 1) {
  task('读取 GitHub 仓库', async () => {
    const list = await call('repos', { account: state.user, page })
    show(
      '选择 GitHub 仓库',
      list
        .map((item) =>
          opt(
            item.private ? 'lock-keyhole' : 'book-marked',
            item.name,
            () => storage(base(item.name), item.url, state.user, !item.push),
            (item.private ? '私有' : '公开') + (item.push ? '' : ' · 只读'),
          ),
        )
        .join('') +
        (!list.length ? '<p>没有更多仓库</p>' : '') +
        (page > 1 ? btn('上一页', () => repos(page - 1), 'link') : '') +
        (list.length === 50 ? btn('下一页', () => repos(page + 1), 'link') : ''),
    )
  })
}
const tokenFields = (account = '') =>
  field('账号（公开仓库可留空）', 'account', account) +
  '<label for="secret" class="field">访问令牌</label><input id="secret" type="password" autocomplete="off" placeholder="请勿输入账号密码">'
async function saveCredential(url) {
  const account = $('#account').value.trim(),
    token = $('#secret').value.trim()
  if (token && !account) throw Error('请填写账号')
  if (token) await call('credential', { url, account, token })
  return account
}
function credentials(p) {
  show(
    '访问凭据',
    '<p>' +
      esc(p.remote) +
      '</p>' +
      tokenFields(p.account) +
      actions('保存', async () => {
        p.account = await saveCredential(p.remote)
        p.noPush = false
        persist()
        render()
      }) +
      (p.account
        ? btn(
            '清除此账号令牌',
            async () => {
              await call('credential', { url: p.remote, account: p.account, token: '' })
              p.account = ''
              persist()
              render()
            },
            'link',
          )
        : ''),
  )
}
function cloneSheet() {
  show(
    '克隆仓库',
    btn(
      icon('github') + (state.user ? '选择 GitHub 仓库' : '使用 GitHub 登录'),
      () => (state.user ? repos() : login()),
      'secondary',
      'style="width:100%"',
    ) +
      field('或输入 HTTPS 仓库地址', 'url', '', 'https://gitee.com/user/repo.git') +
      tokenFields() +
      actions('下一步', async () => {
        let u
        try {
          u = new URL($('#url').value.trim())
        } catch {}
        if (
          !u ||
          u.protocol !== 'https:' ||
          u.username ||
          u.password ||
          u.search ||
          u.hash ||
          !u.pathname.slice(1)
        )
          return toast('请输入不含凭据的 HTTPS 仓库地址')
        const url = u.href.replace(/\/$/, '')
        const manual = await saveCredential(url)
        const github = u.origin === 'https://github.com' && state.user && $('#useGithub')?.checked
        storage(base(url).replace(/\.git$/, ''), url, manual || (github ? state.user : ''))
      }),
  )
  if (state.user) {
    const field = $('#url')
    field.insertAdjacentHTML(
      'afterend',
      '<label id="githubOption" hidden><input type="checkbox" id="useGithub" checked> 使用 GitHub 账号 ' +
        esc(state.user) +
        '</label>',
    )
    const update = () => {
      let github = false
      try {
        github = new URL(field.value.trim()).origin === 'https://github.com'
      } catch {}
      $('#githubOption').hidden = !github || !!$('#account').value.trim() || !!$('#secret').value
    }
    for (const input of [field, $('#account'), $('#secret')]) input.oninput = update
  }
}
function storage(name, url, account, noPush = false) {
  show(
    '选择存储位置',
    '<p>' +
      esc(url) +
      '</p><p>访问账号 · ' +
      esc(account || '匿名访问') +
      '</p>' +
      field('项目名称', 'projectName', name) +
      opt('hard-drive', '应用内部', () => choose(false), '卸载应用会删除本地副本，未推送的内容可能丢失。') +
      opt('folder-open', '手机公共目录', () => choose(true), '选择父目录，在其中创建项目文件夹。'),
  )
  function choose(shared) {
    const name = $('#projectName').value.trim()
    if (!valid(name)) return toast('请输入有效的项目名称')
    task('检查目录', async () => {
      const parent = shared ? await call('pick') : null
      const destination = { name, parent: parent?.id || '' }
      const found = await call('destination', destination)
      const retry = (root) => task('正在重试克隆', () => cloneInto(root, url, account, noPush))
      if (found.emptyInternal) {
        return show(
          '目标目录为空',
          '<p>可在应用内部的空目录 ' +
            esc(name) +
            ' 中重新克隆。</p>' +
            actions('重试克隆', () => retry(found)) +
            btn('直接打开', () => task('打开项目', () => enterProject(found)), 'link'),
        )
      }
      if (found.exists)
        return show(
          '目标已存在',
          '<p>保留现有文件，可改名或直接打开。</p>' +
            actions(
              '直接打开',
              () => task('打开项目', () => enterProject(found)),
              false,
              '改名',
              () => storage(name + '-2', url, account, noPush),
            ),
        )
      show(
        '确认克隆',
        '<p>' +
          esc(url) +
          '</p><p class="note">' +
          esc((parent?.name || '应用内部') + ' / ' + name) +
          '</p>' +
          actions('克隆', () =>
            task('正在克隆仓库', async () => {
              const root = await call('destination', { ...destination, create: true })
              await cloneInto(root, url, account, noPush)
            }),
          ),
      )
    })
  }
}

async function cloneInto(root, url, account, noPush) {
  const existing = getProject(root.id)
  if (existing) await ensureClean(existing)
  if (draftsFor(root).length) throw Error('有未保存草稿，请先处理草稿')
  await call('prepareClone', { id: root.id })
  try {
    await repo({ ...root, account }).clone(url)
  } catch (error) {
    await enterProject(root, { account, noPush })
    const project = getProject(root.id)
    const empty = root.internal && !project.git && !Object.keys(project.files).length
    const retry = () => task('正在重试克隆', () => cloneInto(root, url, account, noPush))
    show(
      '克隆未完成',
      '<p class="note warning">' +
        esc(error.message) +
        '</p>' +
        '<p>已保留目标目录 · ' +
        esc(root.name) +
        '</p>' +
        (empty ? actions('重试克隆', retry, false, '关闭') : btn('关闭', closeSheet, 'link')),
    )
    return
  }
  await enterProject(root, { account, noPush, last: new Date().toLocaleString('zh-CN') })
}
