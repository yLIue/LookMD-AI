// One long-press gesture for both the directory list and the project tree.
let fileDrag = null
const rowProject = (row) => (row.dataset.index == null ? current() : treeProjects[row.dataset.index].p)

function refreshFileViews(p, path) {
  const tree = drawerOpen()
  const y = tree ? $('#tree').scrollTop : 0
  if (view.page === 'files') view.y = $('.scroll').scrollTop
  render()
  if (!tree) return
  openDrawer()
  $('#tree').scrollTop = y
  const row = [...document.querySelectorAll('#tree [data-item]')].find(
    (row) => rowProject(row) === p && row.dataset.item === path,
  )
  row?.scrollIntoView({ block: 'nearest' })
}

function sortSiblings({ p, path }, { row, kind }) {
  const roots = path === ''
  const keys = roots
    ? treeProjects.map((t) => t.p.id)
    : Object.keys(p.files)
        .filter((f) => dir(f) === dir(path))
        .sort(fileComparator(p))
  const key = roots ? p.id : path
  const target = roots ? rowProject(row).id : row.dataset.item
  keys.splice(keys.indexOf(key), 1)
  keys.splice(keys.indexOf(target) + Number(kind === 'after'), 0, key)
  if (roots) state.treeOrder = keys
  else p.order = [...(p.order || []).filter((f) => dir(f) !== dir(path)), ...keys]
  persist()
  refreshFileViews(p, path)
}

function dropAt(d) {
  const row = document.elementFromPoint(d.x, d.y)?.closest('[data-item],[data-into]')
  if (!row || !d.container.contains(row)) return {}
  const other = rowProject(row)
  const crumb = row.hasAttribute('data-into')
  const target = crumb ? row.dataset.into : row.dataset.item
  const rootDrag = d.path === ''
  if (rootDrag && target) return { hint: '拖到其他项目旁排序' }
  if (!rootDrag && other !== d.p) return { hint: '只能在同一项目内移动' }
  if (other === d.p && target === d.path) return {}
  if (!rootDrag && inside(target, d.path)) return { hint: '无法移入自己的子目录' }
  const box = row.getBoundingClientRect()
  const vertical = (d.y - box.top) / box.height
  const isDir = !target || other.files[target] === null
  const siblings = rootDrag || (!crumb && target && dir(target) === dir(d.path))
  if (siblings && (rootDrag || !isDir || vertical < 0.21 || vertical > 0.79)) {
    // At the centre of a file, swap past it in the direction of the drag.
    const before = Math.abs(vertical - 0.5) < 0.16 ? d.startY > d.y : vertical < 0.5
    return { row, kind: before ? 'before' : 'after', hint: rootDrag ? '调整项目顺序' : '调整同级顺序' }
  }
  if (!isDir) return { hint: '请拖到文件夹上' }
  if (target === dir(d.path)) return { hint: '已在此目录中' }
  return { row, kind: 'into', target, hint: '移入 ' + (base(target) || projectName(d.p)) }
}

function previewDrop(d) {
  const hit = dropAt(d)
  if (d.hit?.row !== hit.row || d.hit?.kind !== hit.kind) {
    clearTimeout(d.expand)
    d.hit?.row?.classList.remove('drop-' + d.hit.kind)
    hit.row?.classList.add('drop-' + hit.kind)
    if (hit.kind === 'into' && hit.row.querySelector('.tree-node[aria-expanded="false"]')) {
      d.expand = setTimeout(() => {
        const entry = treeProjects[hit.row.dataset.index]
        entry.expanded.add(hit.target)
        filterCollapsed.delete(d.p.id + ':' + hit.target)
        drawTree()
        markSource(d)
        previewDrop(d)
      }, 600)
    }
  }
  d.hit = hit
  d.note.textContent = hit.hint || (d.path ? '拖至文件夹或同级条目之间' : '拖到其他项目旁排序')
  const r = phone.getBoundingClientRect()
  const x = d.x - r.left - phone.clientLeft,
    y = d.y - r.top - phone.clientTop
  d.ghost.style.left =
    Math.max(8, Math.min(phone.clientWidth - d.ghost.offsetWidth - 8, x - d.ghost.offsetWidth / 2)) + 'px'
  const gap = hit.row ? Math.max(36, d.y - hit.row.getBoundingClientRect().top + 12) : 36
  const above = y - gap - d.ghost.offsetHeight
  d.ghost.style.top =
    Math.min(phone.clientHeight - d.ghost.offsetHeight - 6, above < 6 ? y + 44 : above) + 'px'
}

function markSource(d) {
  d.source = [...d.container.querySelectorAll('[data-item]')].find(
    (row) => rowProject(row) === d.p && row.dataset.item === d.path,
  )
  d.source?.classList.add('lifted')
}
function scrollEdges(d) {
  const box = d.container.getBoundingClientRect()
  if (d.x >= box.left && d.x <= box.right && d.y >= box.top && d.y <= box.bottom) {
    const dy = Math.max(0, d.y - box.bottom + 45) - Math.max(0, box.top + 45 - d.y)
    if (dy) {
      const y = d.container.scrollTop
      d.container.scrollTop += dy * 0.22
      if (y !== d.container.scrollTop) previewDrop(d)
    }
  }
  d.frame = requestAnimationFrame(() => scrollEdges(d))
}
function lift(d) {
  if (!d.source.isConnected || sheet.open || Math.abs(d.scroll - d.container.scrollTop) > 3)
    return cancelFileDrag()
  cancelDrag()
  clearTimeout(toastTimer)
  $('#toast').textContent = ''
  phone.setPointerCapture(d.id)
  phone.classList.add('moving-file')
  d.source.classList.add('lifted')
  const ghost = (d.ghost = document.createElement('div'))
  ghost.className = 'file-ghost'
  const asset =
    !d.path || d.p.files[d.path] === null
      ? folder(d.p.color, 28)
      : badge(md(d.path) ? 'file-text' : 'image', 19)
  ghost.innerHTML =
    asset +
    '<div class="fill"><b class="clip">' +
    esc(base(d.path) || projectName(d.p)) +
    '</b><small class="clip"></small></div>'
  phone.append(ghost)
  d.note = ghost.querySelector('small')
  previewDrop(d)
}

function cancelFileDrag() {
  const d = fileDrag
  if (!d) return false
  fileDrag = null
  clearTimeout(d.timer)
  if (!d.ghost) return false
  clearTimeout(d.expand)
  cancelAnimationFrame(d.frame)
  phone.classList.remove('moving-file')
  d.source?.classList.remove('lifted')
  d.hit?.row?.classList.remove('drop-' + d.hit.kind)
  d.ghost.remove()
  if (phone.hasPointerCapture(d.id)) phone.releasePointerCapture(d.id)
  ignoreClick = true
  return true
}

phone.addEventListener(
  'pointerdown',
  (e) => {
    if (fileDrag) cancelFileDrag()
    const row = e.target.closest('[data-item]')
    if (!row || !e.isPrimary || e.button !== 0 || sheet.open || e.target.closest('.icon')) return
    const p = rowProject(row),
      path = row.dataset.item
    if (path && (p.readonly || p.locked.includes(path))) return
    const container = row.closest('.scroll,#tree')
    const d = (fileDrag = {
      p,
      path,
      id: e.pointerId,
      source: row,
      container,
      scroll: container.scrollTop,
      x: e.clientX,
      y: e.clientY,
      startY: e.clientY,
    })
    d.timer = setTimeout(() => lift(d), 400)
  },
  true,
)
window.addEventListener(
  'pointermove',
  (e) => {
    const d = fileDrag
    if (!d || d.id !== e.pointerId) return
    if (!d.ghost) {
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 9) cancelFileDrag()
      return
    }
    if (!d.frame) {
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 6) return
      scrollEdges(d)
    }
    d.x = e.clientX
    d.y = e.clientY
    previewDrop(d)
    e.preventDefault()
  },
  true,
)
phone.addEventListener(
  'touchmove',
  (e) => {
    if (fileDrag?.ghost && e.cancelable) e.preventDefault()
  },
  { passive: false },
)
phone.addEventListener('contextmenu', (e) => {
  if (fileDrag || e.target.closest('[data-item]')) e.preventDefault()
})
window.addEventListener(
  'pointerup',
  (e) => {
    const d = fileDrag
    if (!d || d.id !== e.pointerId) return
    if (!d.ghost) return cancelFileDrag()
    d.x = e.clientX
    d.y = e.clientY
    const hit = d.frame ? dropAt(d) : {}
    cancelFileDrag()
    if (hit.kind === 'into') proposeMove(d.p, d.path, join(hit.target, base(d.path)), true)
    else if (hit.kind) sortSiblings(d, hit)
    else if (hit.hint) toast(hit.hint)
  },
  true,
)
window.addEventListener('pointercancel', cancelFileDrag, true)
window.addEventListener('blur', cancelFileDrag)
phone.addEventListener('lostpointercapture', (e) => {
  if (e.target === phone && e.pointerId === fileDrag?.id) cancelFileDrag()
})
