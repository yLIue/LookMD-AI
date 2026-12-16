const drawer = $('#drawer'),
  panel = $('#drawer aside'),
  phone = $('#phone')
const drawerOpen = () => !drawer.inert
const drawerButton = () =>
  ib('sidebar', '项目目录', openDrawer, 'sidebar-button', 23, 'aria-controls="drawer" aria-expanded="false"')
let treeProjects, filterCollapsed, highlight, previousFocus
function setupTree() {
  filterCollapsed = new Set()
  highlight = current() ? [view.id, view.path] : state.recent[0]
  const rank = new Map(state.treeOrder?.map((id, i) => [id, i]))
  treeProjects = [...state.projects]
    .sort((a, b) => (rank.get(a.id) ?? Infinity) - (rank.get(b.id) ?? Infinity))
    .map((p) => {
      const children = new Map()
      for (const f of Object.keys(p.files)) {
        if (f.split('/').includes('.git')) continue
        const parent = dir(f)
        if (!children.has(parent)) children.set(parent, [])
        children.get(parent).push(f)
      }
      const compare = fileComparator(p)
      for (const paths of children.values()) paths.sort(compare)
      const expanded = new Set(p.expanded)
      if (highlight?.[0] === p.id && (current() || !p.expanded)) {
        let path = p.files[highlight[1]] === null ? highlight[1] : dir(highlight[1])
        while (path) {
          expanded.add(path)
          path = dir(path)
        }
        expanded.add('')
      }
      return { p, children, expanded }
    })
  panel.innerHTML = `<div class="tree-header"><img src="assets/lookmd.svg" alt=""><h2 class="fill">项目目录</h2>
    <button class="icon" aria-label="全部折叠" title="全部折叠" data-do="collapse">${icon('collapse', 19)}</button>
    <button class="icon" aria-label="关闭侧栏" data-do="close">${icon('close', 19)}</button></div>
    <label class="tree-filter">${icon('search', 17)}<input type="search" placeholder="筛选文件或文件夹" aria-label="筛选文件或文件夹"></label>
    <nav id="tree" aria-label="项目层级"></nav>
    <button class="tree-add" data-do="add">${icon('plus', 21)}添加项目</button>`
  $('.tree-filter input').oninput = () => {
    filterCollapsed.clear()
    drawTree()
    $('#tree').scrollTop = 0
  }
  drawTree()
  const selected = $('#tree [aria-current]')
  if (selected) selected.scrollIntoView({ block: 'nearest' })
}
function drawTree() {
  const query = $('.tree-filter input').value.trim().toLowerCase()
  const tree = $('#tree')
  tree.innerHTML =
    treeProjects
      .map(({ p, children, expanded }, index) => {
        const matches = new Set()
        if (query) {
          for (const f of ['', ...Object.keys(p.files)]) {
            if (!join(p.name, f).toLowerCase().includes(query)) continue
            let path = f
            while (!matches.has(path)) {
              matches.add(path)
              if (!path) break
              path = dir(path)
            }
          }
        }
        function node(path, level) {
          if (query && !matches.has(path)) return ''
          const root = !path,
            isFolder = root || p.files[path] === null
          const open = isFolder && (query ? !filterCollapsed.has(p.id + ':' + path) : expanded.has(path))
          const active = highlight?.[0] === p.id && highlight[1] === path
          const name = root ? p.name : base(path)
          const attrs = `data-index="${index}" data-path="${esc(path)}"`
          const marker = isFolder ? icon('chevron-right', 15) : icon(md(path) ? 'file-text' : 'image', 17)
          let html = `<div class="tree-line ${root ? 'root' : ''} ${active ? 'chosen' : ''}" data-index="${index}" data-item="${esc(path)}" style="--depth:${Math.min(level, 8)}">
        <button class="tree-node fill" ${attrs} ${isFolder ? 'aria-expanded="' + open + '"' : ''} ${active ? 'aria-current="page"' : ''} title="${esc(name)}">
          ${marker}${root ? folder(p.color, 23) : ''}<span>${esc(name)}</span>
        </button>
        ${isFolder && open ? `<button class="enter-dir icon" ${attrs} data-do="enter" aria-label="进入${esc(name)}" title="进入文件夹">${icon('folder-open', 17)}</button>` : ''}
      </div>`
          if (open) {
            const nested = (children.get(path) || []).map((child) => node(child, level + 1)).join('')
            if (nested || !query)
              html += `<div class="branches" style="--depth:${Math.min(level, 8)}">${nested || '<small>空文件夹</small>'}</div>`
          }
          return html
        }
        return node('', 0)
      })
      .join('') || '<p class="empty">' + (query ? '没有匹配的文件或文件夹' : '还没有项目') + '</p>'
}
drawer.onclick = (e) => {
  if (e.target === drawer) return closeDrawer()
  const button = e.target.closest('button')
  if (!button) return
  const { do: action, index, path } = button.dataset
  if (action === 'close') return closeDrawer()
  if (action === 'add') {
    closeDrawer()
    return addProject()
  }
  if (action === 'collapse') {
    $('.tree-filter input').value = ''
    for (const { p, expanded } of treeProjects) {
      expanded.clear()
      p.expanded = []
    }
    persist()
    drawTree()
    return
  }
  const { p, expanded } = treeProjects[index]
  if (action === 'enter') {
    closeDrawer()
    if (current() === p && view.page === 'files' && view.path === path) return
    touch(p)
    return openFolder(p.id, path)
  }
  if (!path || p.files[path] === null) {
    const filtering = $('.tree-filter input').value.trim()
    const set = filtering ? filterCollapsed : expanded
    const key = filtering ? p.id + ':' + path : path
    if (set.has(key)) set.delete(key)
    else set.add(key)
    if (!filtering) {
      p.expanded = [...expanded]
      persist()
    }
    drawTree()
    if (!e.detail)
      [...panel.querySelectorAll('.tree-node')]
        .find((b) => b.dataset.index === index && b.dataset.path === path)
        ?.focus()
    return
  }
  closeDrawer()
  if (current() === p && view.page === 'read' && view.path === path) return
  if (md(path)) read(p.id, path)
  else zoom(p, path)
}
function setPanel(open) {
  drawer.classList.remove('dragging')
  drawer.style.removeProperty('--slide')
  drawer.classList.toggle('visible', open)
  drawer.inert = !open
  screenEl.inert = open
  $('.sidebar-button')?.setAttribute('aria-expanded', String(open))
}
function showTree() {
  previousFocus = document.activeElement
  setPanel(true)
  panel.querySelector('[data-do="close"]').focus({ preventScroll: true })
}
function openDrawer() {
  if (sheet.open || view.edit || drawerOpen()) return
  setupTree()
  showTree()
}
function closeDrawer() {
  if (!drawerOpen()) return
  setPanel(false)
  previousFocus?.focus({ preventScroll: true })
}
// Wait for a horizontal drag before taking control from scrolling or a tap.
let drag = null,
  ignoreClick = false
phone.addEventListener(
  'pointerdown',
  (e) => {
    ignoreClick = false
    if (!e.isPrimary) {
      cancelDrag()
      return
    }
    if (
      sheet.open ||
      view.edit ||
      e.button !== 0 ||
      !$('.sidebar-button') ||
      e.target.closest('input,textarea,pre,table,[contenteditable],.crumbs')
    )
      return
    if (
      view.page === 'read' &&
      !drawerOpen() &&
      e.pointerType === 'mouse' &&
      e.clientX - phone.getBoundingClientRect().left > 64 &&
      e.target.closest('.block')
    )
      return
    drag = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      time: performance.now(),
      opening: !drawerOpen(),
      moving: false,
    }
  },
  true,
)
phone.addEventListener(
  'pointermove',
  (e) => {
    if (!drag || e.pointerId !== drag.id) return
    const dx = (e.clientX - drag.x) * (drag.opening ? 1 : -1),
      dy = Math.abs(e.clientY - drag.y)
    if (!drag.moving) {
      if (Math.max(Math.abs(dx), dy) < 10) return
      if (dx < dy * 1.4 || performance.now() - drag.time > 450) {
        drag = null
        return
      }
      drag.moving = true
      phone.setPointerCapture(e.pointerId)
      if (drag.opening) setupTree()
      drawer.classList.add('dragging')
      getSelection().removeAllRanges()
    }
    const fraction = Math.max(0, Math.min(1, dx / panel.offsetWidth))
    drawer.style.setProperty('--slide', drag.opening ? fraction : 1 - fraction)
    e.preventDefault()
  },
  { capture: true, passive: false },
)
// Cancel the native fling once this horizontal gesture belongs to the drawer.
phone.addEventListener(
  'touchmove',
  (e) => {
    if (drag?.moving && e.cancelable) e.preventDefault()
  },
  { passive: false },
)
function cancelDrag() {
  if (drag?.moving) setPanel(!drag.opening)
  drag = null
}
phone.addEventListener('pointercancel', cancelDrag)
phone.addEventListener(
  'pointerup',
  (e) => {
    if (!drag || drag.id !== e.pointerId) return
    const { opening, moving, x } = drag
    drag = null
    if (!moving) return
    ignoreClick = true
    const commit = (e.clientX - x) * (opening ? 1 : -1) > Math.min(65, panel.offsetWidth * 0.2)
    if (!commit) return setPanel(!opening)
    if (opening) showTree()
    else closeDrawer()
  },
  true,
)
// Block the synthetic click before it can dismiss a sheet opened on drop.
window.addEventListener(
  'click',
  (e) => {
    if (!ignoreClick || !e.detail || !phone.contains(e.target)) return
    e.preventDefault()
    e.stopPropagation()
    ignoreClick = false
  },
  true,
)
