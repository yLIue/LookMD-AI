// A manual order affects only the view. New entries follow the sorted siblings.
function fileComparator(p) {
  const rank = new Map(p.order?.map((path, index) => [path, index]))
  return (a, b) =>
    (rank.get(a) ?? Infinity) - (rank.get(b) ?? Infinity) ||
    Number(p.files[a] !== null) - Number(p.files[b] !== null) ||
    a.localeCompare(b, 'zh-CN', { numeric: true })
}
function filesPage() {
  const p = current(),
    path = view.path
  const folders = ['', ...(path ? path.split('/') : [])]
  const crumbs = folders
    .map((name, i) =>
      btn(
        esc(name || projectName(p)),
        () => {
          view.path = folders.slice(1, i + 1).join('/')
          view.y = 0
          render()
        },
        '',
        'data-into="' + esc(folders.slice(1, i + 1).join('/')) + '"',
      ),
    )
    .join(icon('chevron-right', 14))
  const list = Object.keys(p.files)
    .filter((f) => dir(f) === path)
    .sort(fileComparator(p))
  const changed = changes(p)
  const items = list
    .map((f) => {
      const isDir = p.files[f] === null
      const open = () => (isDir ? openFolder(p.id, f) : md(f) ? read(p.id, f) : zoom(p, f))
      const label = isDir ? folder(p.color, 32) : badge(md(f) ? 'file-text' : 'image', 20)
      const detail = isDir
        ? Object.keys(p.files).filter((k) => dir(k) === f).length + ' 项'
        : changed.includes(f) && p.branch
          ? '未提交修改'
          : md(f)
            ? 'Markdown'
            : imagePath(p, f)
              ? '图片'
              : '文件'
      return (
        '<div class="row" data-item="' +
        esc(f) +
        '">' +
        btn(
          label +
            '<span class="fill"><b class="clip">' +
            esc(base(f)) +
            '</b><small>' +
            detail +
            '</small></span>',
          open,
          'fill',
        ) +
        ib('ellipsis-vertical', esc(base(f)) + ' 更多', () => fileMenu(p, f), 'sub', 19) +
        '</div>'
      )
    })
    .join('')
  const git = p.branch
    ? btn(
        icon('git-branch') +
          '<span class="fill"><b>' +
          esc(p.branch) +
          '</b> · ' +
          changed.length +
          ' 个修改 · ' +
          p.pending.length +
          ' 待推送<small>上次拉取 ' +
          esc(p.last) +
          '</small></span>' +
          icon('chevron-right', 18),
        () => goGit(p),
        'git-summary',
      )
    : ''
  return (
    header(base(path) || projectName(p), searchBtn(p.id) + (p.readonly ? '' : ib('plus', '新建', newMenu))) +
    '<div class="scroll"><div class="crumbs">' +
    crumbs +
    '</div>' +
    git +
    (p.gitIssue ? '<div class="note warning">' + esc(p.gitIssue) + '</div>' : '') +
    (p.readonly ? '<div class="note warning">仅可阅读，当前目录没有写入权限</div>' : '') +
    (items
      ? '<div class="group">' + items + '</div>'
      : empty('folder', '这个文件夹还是空的', p.branch ? '添加文件后才能随 Git 同步' : '')) +
    '</div>'
  )
}
function newMenu() {
  show(
    '新建',
    opt('file-plus-2', 'Markdown 文档', () => newItem(false)) +
      opt('folder-plus', '文件夹', () => newItem(true)),
  )
}
function newItem(isDir) {
  const p = current()
  show(
    isDir ? '新建文件夹' : '新建文档',
    field('名称', 'filename', '', isDir ? '文件夹名称' : '自动补齐 .md') +
      (isDir && p.branch ? '<p>空目录需添加文件后才能随 Git 同步。</p>' : '') +
      actions('创建', () => {
        let n = $('#filename').value.trim()
        if (!valid(n)) return toast('请输入有效的名称')
        if (!isDir && !md(n)) n += '.md'
        const f = join(view.path, n)
        if (Object.hasOwn(p.files, f)) return toast('同名目标已存在，请更名')
        task('正在创建', async () => {
          await mutate(p, 'create', { path: f, directory: isDir })
          render()
          if (!isDir) read(p.id, f)
        })
      }),
  )
  $('#filename').focus()
}
function fileMenu(p, f) {
  const star =
    md(f) && p.files[f] !== null
      ? opt('star', p.stars.includes(f) ? '取消收藏' : '收藏文档', () => {
          toggleStar(p, f)
          closeSheet()
        })
      : ''
  show(
    base(f),
    '<p>' +
      esc(f) +
      '</p>' +
      star +
      (p.files[f] !== null ? historyOption(p, f) : '') +
      (p.readonly || p.locked.includes(f)
        ? '<p>只读 · 无法修改文件</p>'
        : opt('pencil', '重命名', () => moveItem(p, f, false)) +
          opt('folder-input', '移动', () => moveItem(p, f, true)) +
          opt('trash-2', '删除', () => deleteItem(p, f))),
  )
}
function deleteItem(p, f) {
  const keys = Object.keys(p.files).filter((k) => inside(k, f)),
    dirty = changes(p).filter((k) => inside(k, f))
  show(
    '确认删除？',
    '<p>' +
      esc(f) +
      ' · 共 ' +
      keys.length +
      ' 项</p><p class="note warning">' +
      (p.branch
        ? '包含 ' + dirty.length + ' 个未提交修改。删除后需提交并推送才会更新远端。'
        : '将直接删除手机中的原文件。') +
      '</p>' +
      actions(
        '删除',
        () => {
          task('正在删除', async () => {
            await mutate(p, 'delete', { path: f })
            if (p.order) p.order = p.order.filter((k) => !inside(k, f))
            if (p.expanded) p.expanded = p.expanded.filter((k) => !inside(k, f))
            p.stars = p.stars.filter((k) => !inside(k, f))
            state.recent = state.recent.filter(([id, k]) => id !== p.id || !inside(k, f))
            persist()
            render()
          })
        },
        true,
      ),
  )
}
function relative(from, to) {
  const a = dir(from).split('/').filter(Boolean),
    b = to.split('/')
  while (a.length && a[0] === b[0]) {
    a.shift()
    b.shift()
  }
  // Keep readable Unicode paths while escaping Markdown destination delimiters.
  const suffix = b
    .join('/')
    .replace(/[\s%#?()<>]/g, (c) => '%' + c.charCodeAt(0).toString(16).padStart(2, '0'))
  return (a.length ? '../'.repeat(a.length) : './') + suffix
}

// Match links only outside fenced code and inline code. Leave the rest of the
// original string untouched, including indentation and the style of newlines.
function rewriteReferences(text, source, files, map) {
  let fence = null
  const destination = map(source)
  return text
    .split(/(\r?\n)/)
    .map((line) => {
      const marker = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/)
      if (fence) {
        if (marker && marker[1].startsWith(fence) && !marker[2].trim()) fence = null
        return line
      }
      if (marker) {
        fence = marker[1]
        return line
      }
      if (/^(?:    |\t)/.test(line)) return line
      return line.replace(
        /(`+).*?\1|\]\(([^\s#)]+)(#[^\s)]*)?(\s+"[^"]*")?\)/g,
        (all, code, href, anchor, title) => {
          if (code || /^(?:\w+:|\/)/.test(href)) return all
          const target = resolvePath(source, href)
          if (!Object.hasOwn(files, target) || (target === map(target) && dir(source) === dir(destination)))
            return all
          return '](' + relative(destination, map(target)) + (anchor || '') + (title || '') + ')'
        },
      )
    })
    .join('')
}
function moveItem(p, f, moving, target = dir(f)) {
  const dirs = ['', ...Object.keys(p.files).filter((k) => p.files[k] === null && !inside(k, f))]
  const options = dirs
    .map(
      (d) =>
        '<option value="' +
        esc(d) +
        '" ' +
        (d === target ? 'selected' : '') +
        '>' +
        esc(d || '项目根目录') +
        '</option>',
    )
    .join('')
  show(
    moving ? '移动到' : '重命名',
    (moving ? '<select id="target" aria-label="目标目录">' + options + '</select>' : '') +
      field('名称', 'filename', base(f)) +
      actions('下一步', () => {
        let name = $('#filename').value.trim()
        if (!valid(name)) return toast('请输入有效的名称')
        if (md(f) && p.files[f] !== null && !md(name)) name += '.md'
        const dest = join(moving ? $('#target').value : dir(f), name)
        if (dest === f) return closeSheet()
        if (Object.hasOwn(p.files, dest)) return toast('同名目标已存在，请更名')
        proposeMove(p, f, dest)
      }),
  )
}
function proposeMove(p, f, dest, fromDrag = false) {
  if (p.readonly || !Object.hasOwn(p.files, f) || inside(dir(dest), f)) return
  if (Object.hasOwn(p.files, dest)) {
    moveItem(p, f, true, dir(dest))
    toast('同名目标已存在，请更名')
    return
  }
  const map = (k) => (inside(k, f) ? dest + k.slice(f.length) : k)
  const updated = Object.create(null),
    affected = []
  for (const [k, body] of Object.entries(p.files)) {
    if (!md(k) || body === null) continue
    updated[k] = rewriteReferences(body, k, p.files, map)
    if (body !== updated[k]) affected.push(k)
  }
  if (fromDrag && !affected.length) return applyMove()
  show(
    '确认更改',
    '<p>' +
      esc(f) +
      ' → ' +
      esc(dest) +
      '</p>' +
      (affected.length
        ? '<p>可能受影响的文档</p><p class="note">' +
          affected.map(esc).join('<br>') +
          '</p><label class="option"><input id="refs" type="checkbox" checked>同步更新相对链接和图片</label>'
        : '<p>未发现受影响的相对链接。</p>') +
      actions('确认', applyMove),
  )
  function applyMove() {
    const rewrite = $('#refs')?.checked
    task('正在移动', async () => {
      await ensureClean(p)
      await call('move', { id: p.id, path: f, to: dest })
      const failures = []
      if (rewrite)
        for (const k of affected) {
          try {
            const result = await call('save', {
              id: p.id,
              path: map(k),
              text: updated[k],
              original: p.files[k],
            })
            if (result.conflict !== undefined) failures.push(map(k))
          } catch {
            failures.push(map(k))
          }
        }
      p.stars = p.stars.map(map)
      if (p.order) p.order = p.order.map(map).filter((k) => k !== dest || dir(f) === dir(dest))
      if (p.expanded) p.expanded = p.expanded.map(map)
      state.recent.forEach((r) => {
        if (r[0] === p.id) r[1] = map(r[1])
      })
      ;[...stack, view].forEach((v) => {
        if (v.id === p.id && v.path) v.path = map(v.path)
      })
      if (drawerOpen()) {
        const open = new Set([...treeProjects.find((t) => t.p === p).expanded].map(map))
        let parent = dir(dest)
        while (parent) {
          open.add(parent)
          parent = dir(parent)
        }
        open.add('')
        p.expanded = [...open]
      }
      await refresh(p)
      persist()
      refreshFileViews(p, dest)
      if (fromDrag) toast('已移至 ' + (dir(dest) || projectName(p)))
      if (failures.length) throw Error('已移动，但以下引用未更新：' + failures.join('、'))
    })
  }
}
