const $ = (s) => document.querySelector(s)
const screenEl = $('#screen'),
  sheet = $('#sheet')
const esc = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[c],
  )
const base = (p) => p.split('/').pop(),
  dir = (p) => p.split('/').slice(0, -1).join('/')
const join = (d, n) => (d ? d + '/' + n : n)
const inside = (file, d) => !d || file === d || file.startsWith(d + '/')
const md = (f) => /\.(md|markdown|mdown)$/i.test(f)
const getProject = (id) => state.projects.find((p) => p.id === id)
const projectName = (p) => p.alias || p.name
let seq = 0
const events = new Map()
function act(fn) {
  const id = ++seq
  events.set(id, fn)
  return 'data-event="' + id + '"'
}
function btn(label, fn, cls = '', attr = '') {
  return `<button class="${cls}" ${act(fn)} ${attr}>${label}</button>`
}
const ib = (name, label, fn, cls = '', size = 22, attr = '') =>
  btn(icon(name, size), fn, 'icon ' + cls, `aria-label="${label}" title="${label}" ${attr}`)
const opt = (name, label, fn, desc = '', selected = false) =>
  btn(
    icon(name, 21) +
      '<span>' +
      esc(label) +
      (desc ? '<small>' + esc(desc) + '</small>' : '') +
      '</span>' +
      (selected ? icon('check', 19) : ''),
    fn,
    'option' + (selected ? ' selected' : ''),
  )
const actions = (label, fn, danger = false, other = '取消', cancel = closeSheet) =>
  '<div class="actions">' +
  btn(other, cancel, 'secondary') +
  btn(label, fn, 'primary' + (danger ? ' danger' : '')) +
  '</div>'
const badge = (name, size = 22) => '<span class="badge">' + icon(name, size) + '</span>'
const empty = (name, title, text = '', action = '') =>
  `<div class="empty">${badge(name, 32)}<h3>${title}</h3>${text}${action}</div>`
let toastTimer
function toast(s) {
  $('#toast').textContent = s
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => ($('#toast').textContent = ''), 2400)
}
let state = JSON.parse(localStorage.getItem('library') || 'null') || {
  projects: [],
  removed: [],
  recent: [],
  size: 16,
  sort: 0,
}
function persist() {
  const metadata = state.projects.map(
    ({ id, name, alias, location, color, stars, order, expanded, account, last, noPush }) => ({
      id,
      name,
      alias,
      location,
      color,
      stars,
      order,
      expanded,
      account,
      last,
      noPush,
    }),
  )
  try {
    localStorage.setItem('library', JSON.stringify({ ...state, projects: metadata }))
  } catch {
    toast('本地空间不足，项目列表和阅读进度未保存')
  }
}
let view = { page: 'home', tab: 0 },
  stack = [],
  modalStart = 0
const current = () => getProject(view.id)
function release(start) {
  for (const id of events.keys()) if (id > start) events.delete(id)
}
function closeSheet() {
  if (!sheet.open) return
  sheet.close()
  panel.inert = false
  screenEl.inert = drawerOpen()
  release(modalStart)
  sheet.innerHTML = ''
}
function show(title, content) {
  // Content is built before replacing the previous sheet.
  if (!sheet.open) modalStart = screenEnd
  sheet.innerHTML = '<h2>' + esc(title) + '</h2>' + content
  screenEl.inert = true
  panel.inert = drawerOpen()
  if (!sheet.open) sheet.show()
  sheet.scrollTop = 0
}
// Dismiss only a sheet that was already open before the tapped control ran.
document.addEventListener(
  'click',
  (e) => {
    if (sheet.open && !sheet.contains(e.target)) {
      closeSheet()
      e.stopPropagation()
    }
  },
  true,
)
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-event]')
  if (el && !busy) events.get(+el.dataset.event)?.(e, el)
})
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    e.preventDefault()
    back()
  }
  if (e.key === 'Enter' && sheet.open && e.target.tagName === 'INPUT' && e.target.type === 'text')
    sheet.querySelector('.primary')?.click()
})
function go(next) {
  view.y = $('.scroll')?.scrollTop || 0
  stack.push(view)
  view = next
  render()
}
function back() {
  if (cancelFileDrag()) return
  if (sheet.open) return closeSheet()
  if (drawerOpen()) return closeDrawer()
  if (view.edit) return finish()
  if (stack.length) {
    view = stack.pop()
    render()
  } else if (view.tab) home(0)
}
function home(tab = 0) {
  stack = []
  view = { page: 'home', tab }
  render()
}
window.androidBack = () => {
  if (busy) return true
  if (!sheet.open && !drawerOpen() && !stack.length && !view.tab) return false
  back()
  return true
}
const header = (title, end = '') =>
  `<header class="bar">${ib('arrow-left', '返回', back)}${view.page === 'files' ? drawerButton() : ''}<h1 class="clip fill">${esc(title)}</h1>${end}</header>`
const searchBtn = (id) => ib('search', '搜索', () => go({ page: 'search', id, q: '' }), '', 23)
const fab = (fn, text) => ib('plus', text, fn, 'fab', 30)
const read = (id, path) => go({ page: 'read', id, path })
const openFolder = (id, path = '') => go({ page: 'files', id, path })
let screenEnd = 0
function render() {
  closeDrawer()
  closeSheet()
  events.clear()
  if (view.id && !current()) return home()
  if (view.page === 'read' && typeof current().files[view.path] !== 'string') {
    view.edit = false
    return back()
  }
  screenEl.innerHTML = {
    home: dashboard,
    search: searchPage,
    files: filesPage,
    read: reader,
    git: gitPage,
    settings: settingsPage,
  }[view.page]()
  if (view.page === 'read') bindReader()
  else if (view.page === 'search') bindSearch()
  screenEnd = seq
  if (view.y && view.page !== 'read') $('.scroll').scrollTop = view.y
}
function dashboard() {
  const tab = view.tab,
    tabs = ['项目', '最近', '收藏'],
    sorts = ['最近打开', '项目名称', '存储位置']
  let content = ''
  if (!tab) {
    const recent = state.recent[0]
    if (recent) {
      const [id, path, progress] = recent,
        p = getProject(id)
      content = btn(
        `<span class="line">${icon('book-open', 17)}继续阅读</span>
        <strong class="clip">${esc(base(path))}</strong>
        <span class="path clip">${esc([projectName(p), ...path.split('/').slice(0, -1)].join(' / '))}</span>
        <span class="progress"><span><i style="width:${progress}%"></i></span>${progress}%</span>`,
        () => read(id, path),
        'hero',
      )
    }
    const list = [...state.projects]
    if (state.sort === 1) list.sort((a, b) => projectName(a).localeCompare(projectName(b), 'zh-CN'))
    if (state.sort === 2) list.sort((a, b) => a.location.localeCompare(b.location, 'zh-CN'))
    content += `<div class="pair section"><h2>我的项目</h2>${btn(
      icon('arrow-down-wide-narrow', 17) + sorts[state.sort],
      () =>
        show(
          '项目排序',
          sorts
            .map((v, i) =>
              opt(
                ['clock', 'arrow-up-a-z', 'hard-drive'][i],
                v,
                () => {
                  state.sort = i
                  persist()
                  render()
                },
                '',
                i === state.sort,
              ),
            )
            .join(''),
        ),
      'sort',
    )}</div>
    <div class="stack">${list
      .map(
        (p) =>
          `<div class="tile">${btn(
            folder(p.color) +
              `<span class="fill"><span class="title clip">${esc(projectName(p))}</span><span class="meta">${icon(p.branch ? 'git-branch' : 'folder', 14)}${esc(p.issue ? '需要重新授权' : p.gitIssue ? 'Git 受限' : p.branch || '普通目录')}<em></em>${p.location}</span></span>`,
            () => openProject(p),
            'fill',
          )}${ib('ellipsis-vertical', esc(projectName(p)) + ' 更多', () => projectMenu(p), '', 20)}</div>`,
      )
      .join('')}</div>`
    if (!list.length)
      content =
        empty('folder-open', '打开你的第一个项目', '从仓库或手机文件夹开始阅读') +
        btn(icon('git-fork') + '克隆仓库', cloneSheet, 'primary') +
        ' ' +
        btn(icon('folder-open') + '打开已有文件夹', pickFolder, 'secondary')
  } else {
    const items = tab === 1 ? state.recent : state.projects.flatMap((p) => p.stars.map((f) => [p.id, f]))
    content = items.length
      ? '<div class="group">' + items.map(([id, f]) => docRow(getProject(id), f, true)).join('') + '</div>'
      : empty(
          tab === 1 ? 'clock' : 'star',
          tab === 1 ? '还没有阅读记录' : '还没有收藏',
          '打开文档后，可以在菜单中收藏',
        )
  }
  return `<header class="bar">${drawerButton()}${tab ? '<h1 class="fill">' + tabs[tab] + '</h1>' : '<div class="brand fill">LookMD</div>'}${searchBtn()}${ib('settings', '设置', () => go({ page: 'settings' }), '', 23)}</header>
  <div class="scroll">${content}</div>${!tab && state.projects.length ? fab(addProject, '添加项目') : ''}
  <nav class="nav">${tabs.map((t, i) => btn('<span>' + icon(['folder', 'clock', 'star'][i], 22) + '</span>' + t, () => home(i), i === tab ? 'active' : '')).join('')}</nav>`
}
function openProject(p) {
  if (p.issue) return projectMenu(p)
  touch(p)
  openFolder(p.id)
}
function touch(p) {
  state.projects = [p, ...state.projects.filter((o) => o !== p)]
  persist()
}
function toggleStar(p, f) {
  if (p.stars.includes(f)) p.stars = p.stars.filter((s) => s !== f)
  else p.stars.push(f)
  persist()
  toast(p.stars.includes(f) ? '已收藏' : '已取消收藏')
}
function docRow(p, f, star = false, snippet = '') {
  const on = p.stars.includes(f)
  return `<div class="row">${btn(badge('file-text') + '<span class="fill"><b class="clip">' + esc(base(f)) + '</b><small>' + esc(join(projectName(p), f)) + '</small>' + snippet + '</span>', () => read(p.id, f), 'fill')}${
    star
      ? ib(
          'star',
          on ? '取消收藏' : '收藏',
          () => {
            toggleStar(p, f)
            render()
          },
          on ? 'star' : 'sub',
          19,
        )
      : ''
  }</div>`
}
function searchPage() {
  const p = current()
  const hint = p ? '搜索文件名或正文' : '搜索项目名、别称、文件名或正文'
  return `<header class="bar">${ib('arrow-left', '返回', back)}<input id="query" type="search" value="${esc(view.q)}" placeholder="${hint}" aria-label="${hint}"></header><div class="scroll"><p class="sub">搜索范围 · ${esc(p ? projectName(p) : '全部项目')}</p><div id="results"></div></div>`
}
function bindSearch() {
  const input = $('#query'),
    start = seq
  input.oninput = () => {
    release(start)
    view.q = input.value
    const q = view.q.trim().toLowerCase(),
      projects = [],
      results = []
    for (const p of current() ? [current()] : state.projects) {
      if (!view.id && q && projectMatches(p, q)) {
        projects.push(opt('folder', projectName(p), () => openProject(p), projectLocation(p)))
      }
      for (const [f, s] of Object.entries(p.files)) {
        if (!md(f) || typeof s !== 'string') continue
        const i = s.toLowerCase().indexOf(q)
        if (!base(f).toLowerCase().includes(q) && i < 0) continue
        results.push(
          docRow(
            p,
            f,
            false,
            i < 0 || !q
              ? ''
              : '<small>' +
                  esc(s.slice(Math.max(0, i - 12), i)) +
                  '<mark>' +
                  esc(s.slice(i, i + q.length)) +
                  '</mark>' +
                  esc(s.slice(i + q.length, i + q.length + 24)) +
                  '</small>',
          ),
        )
      }
    }
    const group = (rows) => (rows.length ? '<div class="group">' + rows.join('') + '</div>' : '')
    $('#results').innerHTML =
      group(projects) + group(results) ||
      empty('search', view.id ? '没有找到文档' : '没有找到项目或文档', '试试其他关键词')
    screenEnd = seq
  }
  input.oninput()
  if (!view.q) input.focus()
}
function settingsPage() {
  return (
    header('设置') +
    '<div class="scroll"><div class="group">' +
    opt(
      'github',
      state.user ? 'GitHub · ' + state.user : '使用 GitHub 登录',
      () =>
        state.user
          ? show(
              '退出登录',
              '<p>本地项目和待推送的提交将保留。</p>' +
                actions('退出登录', async () => {
                  await call('credential', { url: 'https://github.com', account: state.user, token: '' })
                  state.user = ''
                  persist()
                  render()
                }),
            )
          : login(false),
      '使用系统浏览器授权',
    ) +
    opt('type', '阅读字号', fontSheet, state.size + ' px') +
    '</div><p class="sub">LookMD · Android 0.1.4</p></div>'
  )
}
function fontSheet() {
  show(
    '阅读字号',
    [14, 16, 18, 20, 22]
      .map((n) =>
        opt(
          'type',
          n + ' px',
          () => {
            state.size = n
            persist()
            render()
          },
          '',
          n === state.size,
        ),
      )
      .join(''),
  )
}
