function resolvePath(file, href) {
  try {
    href = decodeURIComponent(href)
  } catch {}
  let parts = dir(file).split('/').filter(Boolean)
  if (href.startsWith('/')) parts = []
  for (const name of href.split('/')) {
    if (name === '..') {
      if (!parts.length) return ''
      parts.pop()
    } else if (name && name !== '.') parts.push(name)
  }
  return parts.join('/')
}
const imagePath = (p, f) =>
  p.files[f] === false && /\.(png|jpe?g|bmp|webp|avif|gif|svg)$/i.test(f)
    ? '/media/' + p.id + '/' + f.split('/').map(encodeURIComponent).join('/')
    : ''
const isReadOnly = () => {
  const p = current()
  const key = draftKey(p, view.path)
  return (
    p.readonly ||
    p.locked.includes(view.path) ||
    saves.get(key)?.failed ||
    (!saves.has(key) && localStorage.getItem(key) !== null)
  )
}
const gesture = new URLSearchParams(location.search)
const tapSlop = Number(gesture.get('slop')) || 8
const tapRadius = Math.min(Number(gesture.get('radius')) || 28, 3 * tapSlop)
const holdTime = Number(gesture.get('hold')) || 500
const doubleTime = Number(gesture.get('double')) || 300
function zoom(p, f) {
  if (!imagePath(p, f)) return toast('找不到图片 · ' + f)
  show(
    base(f),
    '<div class="zoom"><img src="' +
      imagePath(p, f) +
      '" alt="' +
      esc(base(f)) +
      '"></div>' +
      btn('关闭', closeSheet, 'link'),
  )
  $('.zoom').scrollLeft = ($('.zoom').scrollWidth - $('.zoom').clientWidth) / 2
}
const renderer = new marked.Renderer()
renderer.html = ({ text }) => esc(text)
renderer.image = ({ href, text }) => {
  const path = resolvePath(view.path, href)
  const src = imagePath(current(), path)
  return src
    ? `<img src="${src}" alt="${esc(text)}" data-local="${esc(href)}">`
    : esc('[' + text + ' · 图片不可用]')
}
renderer.code = ({ text, lang }) => {
  const html = esc(text).replace(
    /(#[a-f\d]{3,8}\b|\b\d+\b)|(--[\w-]+|\b(?:const|let|var|return|if|function|def|class|for|import|from|true|false)\b)/gi,
    (word, value) => (value ? '<b>' + word + '</b>' : '<i>' + word + '</i>'),
  )
  return '<pre data-language="' + esc(lang || '') + '"><code>' + html + '</code></pre>'
}
function blocksOf(text, caret) {
  const blocks = [],
    eol = text.includes('\r\n') ? '\r\n' : '\n'
  let offset = 0
  for (const token of marked.lexer(text)) {
    const raw = token.raw.replaceAll('\n', eol),
      body = /^#{1,6}[ \t]+[\r\n]*$/.test(raw) ? raw.replace(/[\r\n]+$/, '') : raw.trimEnd()
    const start = text.indexOf(raw, offset)
    if (start === -1) return [{ start: 0, end: text.length, body: text, type: 'verbatim' }]
    if (body) {
      const b = { start, end: start + body.length, body, type: token.type }
      if (token.type === 'code') b.fence = splitFence(body)
      blocks.push(b)
    }
    offset = start + raw.length
  }
  // The parser skips blank lines, including the one just opened with Enter.
  if (
    caret != null &&
    (!caret || text[caret - 1] === '\n') &&
    (caret === text.length || /[\r\n]/.test(text[caret])) &&
    !blocks.some((b) => b.start <= caret && caret < b.end)
  ) {
    const index = blocks.findLastIndex((b) => b.start < caret) + 1
    blocks.splice(index, 0, { start: caret, end: caret, body: '', type: 'empty' })
  }
  if (!blocks.length) blocks.push({ start: 0, end: 0, body: '', type: 'empty' })
  return blocks
}
const rich = (text) =>
  DOMPurify.sanitize(marked.parse(text, { renderer }), { USE_PROFILES: { html: true } }).trim()
function reader() {
  const p = current(),
    raw = view.raw,
    text = p.files[view.path],
    editing = view.edit
  const recent = state.recent.find(([id, f]) => id === p.id && f === view.path)
  state.recent = [[p.id, view.path, recent?.[2] || 0], ...state.recent.filter((r) => r !== recent)]
  touch(p)
  const parsed = blocksOf(text, raw ? undefined : view.restore?.focus)
  view.blocks = raw ? sourceBlocks(text, parsed) : parsed
  if (!raw && view.blocks[0].type === 'verbatim') toast('无法无损排版，已保留源码')
  if (view.restore)
    view.focus = Math.max(
      0,
      view.blocks.findLastIndex((b) => b.start <= view.restore.focus),
    )
  const content = view.blocks
    .map((b, i) => {
      if (!raw && b.fence) return codeWindow(b.fence, i, editing)
      const source =
        raw ||
        b.type === 'verbatim' ||
        b.type === 'html' ||
        b.type === 'def' ||
        (editing && b.type === 'code')
      return (
        '<div class="block' +
        (source ? ' raw' : '') +
        '" data-i="' +
        i +
        '" ' +
        (b.type === 'heading' ? 'data-heading ' : '') +
        (editing ? 'contenteditable="' + (source ? 'plaintext-only' : 'true') + '"' : '') +
        '>' +
        (source ? esc(b.body) : b.type === 'blockquote' ? renderQuote(b.body) : rich(b.body)) +
        '</div>'
      )
    })
    .join('')
  const title =
    '<h1 class="fill"><span class="clip">' +
    esc(base(view.path)) +
    '</span><small id="saved" class="clip">' +
    (isReadOnly()
      ? draftsFor(p).includes(draftKey(p, view.path))
        ? '草稿待处理'
        : '只读 · 无写入权限'
      : editing
        ? '编辑中'
        : esc(projectName(p))) +
    '</small></h1>'
  return `<header class="bar readbar">${ib('arrow-left', '返回', back)}${editing ? '' : drawerButton()}${title}
    ${ib('code-xml', raw ? '返回排版视图' : '查看源码', switchMode, raw ? 'active' : '', 21, 'aria-pressed="' + !!raw + '"')}
    ${editing ? btn('完成', finish, 'link') : ib('list', '文档目录', outline) + ib('ellipsis-vertical', '文档更多', readerMenu)}</header>
    <div class="read-progress"></div>
    <article class="scroll" style="--size:${state.size}px">${!text && !editing ? empty('file-pen', '空白文档', isReadOnly() ? '只读文件' : btn('编辑', () => edit(0), 'secondary')) : content}</article>
    ${
      editing
        ? '<div class="tools">' +
          [
            ['heading', '标题'],
            ['bold', '加粗'],
            ['italic', '斜体'],
            ['list', '列表'],
            ['list-checks', '任务列表'],
            ['link', '链接'],
            ['code', '行内代码'],
          ]
            .map(([n, t], i) => ib(n, t, () => format(i), '', 20))
            .join('') +
          '</div>' +
          codeTools()
        : ''
    }`
}
function outline() {
  const list = view.blocks
    .map((b, i) => {
      if (b.type !== 'heading') return ''
      const depth = b.body.match(/^#+/)?.[0].length || 1
      return btn(
        esc(b.body.replace(/^#+\s*/, '')),
        () => {
          closeSheet()
          block(i).scrollIntoView({ block: 'start' })
        },
        'option',
        'style="padding-left:' + (depth - 1) * 16 + 'px"',
      )
    })
    .join('')
  show('文档目录', list || '<p>本文没有标题</p>')
}
function readerMenu() {
  const p = current()
  show(
    base(view.path),
    (isReadOnly()
      ? draftsFor(p).includes(draftKey(p, view.path))
        ? opt('files', '处理未保存草稿', () => compareDraft(p, draftKey(p, view.path), '待处理'))
        : '<p>当前文件为只读，无法编辑</p>'
      : opt('pencil', '编辑', () => {
          closeSheet()
          edit(topBlock())
        })) +
      opt('star', p.stars.includes(view.path) ? '取消收藏' : '收藏文档', () => {
        toggleStar(p, view.path)
        closeSheet()
      }) +
      opt('type', '阅读字号', fontSheet) +
      historyOption(p, view.path) +
      opt('folder', '打开所在文件夹', () => openFolder(p.id, dir(view.path))),
  )
}
const block = (i) => $('[data-i="' + i + '"]')
function topBlock() {
  const top = $('article').getBoundingClientRect().top
  return Number(
    [...document.querySelectorAll('.block')].find((b) => b.getBoundingClientRect().bottom > top + 15)?.dataset
      .i || 0,
  )
}
function placeCaret(el, offset = 0) {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  let node
  while ((node = walker.nextNode())) {
    if (offset <= node.length) {
      getSelection().collapse(node, offset)
      return
    }
    offset -= node.length
  }
  // Start before an empty line's placeholder <br>, so the IME replacement
  // range starts at the first typed character.
  getSelection().collapse(el, offset === 0 ? 0 : el.childNodes.length)
}
let composing = false,
  saveTimer
function edit(i, x, y) {
  if (isReadOnly() || view.edit) return
  closeSheet()
  view.edit = true
  view.focus = i
  view.y = $('article').scrollTop
  render()
  const el = block(i)
  if (!el) return
  if (x != null) {
    const caret = document.caretPositionFromPoint?.(x, y) ?? document.caretRangeFromPoint?.(x, y)
    const node = caret?.offsetNode ?? caret?.startContainer
    if (node && el.contains(node)) getSelection().collapse(node, caret.offset ?? caret.startOffset)
  }
  if (x == null) el.scrollIntoView({ block: 'nearest' })
}
function finish() {
  if (composing) {
    document.activeElement.blur()
    if (composing) return
  }
  flush()
  saveNow(current(), view.path)
  delete view.roundTrip
  delete view.beforeSwitch
  view.edit = false
  delete view.pendingStyle
  view.y = $('article').scrollTop
  render()
}
// The prefix is visual only. Changing the active line must never dirty a block.
function showHeadingMarker() {
  if (!view.edit || view.raw || composing) return
  const sel = getSelection()
  const parent = sel.focusNode?.nodeType === Node.TEXT_NODE ? sel.focusNode.parentElement : sel.focusNode
  const active = parent?.closest?.('.block:focus > :is(h1,h2,h3,h4,h5,h6)')
  const line = editingLine()
  const oldLine = $('article [data-edit-line]')
  const currentLine = line?.parentElement === document.activeElement ? line : null
  revealActiveCode(currentLine)
  if (oldLine !== currentLine) {
    for (const item of [oldLine, currentLine]) {
      if (!item) continue
      const el = item.parentElement
      const clean = el.innerHTML === el.dataset.original
      item.toggleAttribute('data-edit-line', item === currentLine)
      if (clean) el.dataset.original = el.innerHTML
    }
    if (view.pendingStyle?.line !== currentLine) delete view.pendingStyle
  }
  updateInlineTools()
  const previous = $('article [data-marker]')
  if (previous === active) return
  for (const h of [previous, active]) {
    if (!h) continue
    const el = h.parentElement
    const clean = el.innerHTML === el.dataset.original
    if (h === active) h.dataset.marker = '#'.repeat(+h.tagName[1])
    else delete h.dataset.marker
    if (clean) el.dataset.original = el.innerHTML
  }
}
document.addEventListener('selectionchange', showHeadingMarker)

// Recognise an ATX heading in the line the user is typing. Leave code,
// list items, inline formatting and in-progress IME compositions alone.
function recognizeHeading(el) {
  if (!el || composing || el.classList.contains('raw')) return
  const sel = getSelection()
  if (!sel.isCollapsed || !el.contains(sel.focusNode)) return
  let node = sel.focusNode
  while (node !== el && node.parentNode !== el) node = node.parentNode
  const bare = node.nodeType === Node.TEXT_NODE
  if (!bare && (node === el || !node.matches('p,div'))) return
  if (bare && node.previousSibling) return
  const first = bare ? node : node.firstChild
  if (first?.nodeType !== Node.TEXT_NODE) return
  const match = /^(#{1,6})[ \u00a0\t]/.exec(first.data)
  if (!match) return
  const pos = sel.getRangeAt(0).cloneRange()
  pos.setStartBefore(node)
  const offset = pos.toString().length - match[0].length
  if (offset < 0) return
  const h = document.createElement('h' + match[1].length)
  first.deleteData(0, match[0].length)
  if (bare) {
    el.prepend(h)
    while (h.nextSibling && !h.nextSibling.matches?.('div,p,h1,h2,h3,h4,h5,h6')) h.append(h.nextSibling)
  } else {
    h.append(...node.childNodes)
    node.replaceWith(h)
  }
  if (!h.textContent && !h.querySelector('img')) h.replaceChildren(document.createElement('br'))
  placeCaret(h, offset)
}

function removeHeading(e) {
  if (composing || e.inputType !== 'deleteContentBackward') return
  const h = $('article [data-marker]'),
    sel = getSelection()
  if (!h || !sel.isCollapsed || !h.contains(sel.focusNode)) return
  const range = sel.getRangeAt(0).cloneRange()
  range.setStart(h, 0)
  if (range.toString()) return
  e.preventDefault()
  const p = document.createElement('p')
  p.append(h.dataset.marker, ...h.childNodes)
  h.replaceWith(p)
  placeCaret(p, h.dataset.marker.length)
  flush()
}

// Match text nodes in document order to their original Markdown spans.
// DOM offsets and JS string offsets both count UTF-16 code units.
function textRuns(el, body) {
  body = body.replaceAll('\u00a0', ' ')
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  const runs = []
  let cursor = el.classList.contains('code-edit') ? body.indexOf('\n') + 1 : 0,
    node
  while ((node = walker.nextNode())) {
    if (!node.length) continue
    if (!node.data.trim() && node.parentElement.matches('ul,ol,table,tbody,thead,tr,blockquote')) continue
    const value = node.data.replaceAll('\u00a0', ' ')
    const start = body.indexOf(value, cursor)
    if (start < 0) continue
    const end = start + value.length
    runs.push({ node, start, end })
    cursor = end
    // A link destination may repeat the text of the following paragraph.
    if (node.parentElement.closest('a') && body.startsWith('](', cursor)) {
      const close = body.indexOf(')', cursor + 2)
      if (close >= 0) cursor = close + 1
    }
  }
  return runs
}
function selectionTop() {
  const sel = getSelection()
  if (!sel.rangeCount) return
  const rect = sel.getRangeAt(0).getBoundingClientRect()
  if (rect.height) return rect.top
}
function savePosition() {
  const sel = getSelection(),
    el = block(view.focus)
  if (!el?.contains(sel.focusNode) || !el.contains(sel.anchorNode)) return
  const b = view.blocks[view.focus],
    body = b.body.replaceAll('\r\n', '\n')
  const runs = textRuns(el, body)
  function offset(node, index) {
    const run = runs.find((r) => r.node === node)
    let pos
    if (run) pos = run.start + index
    else if (el.classList.contains('code-edit')) {
      const range = document.createRange()
      range.selectNodeContents(el)
      range.setEnd(node, index)
      pos = body.indexOf('\n') + 1 + range.toString().length
    } else {
      const range = document.createRange()
      range.setStart(node, index)
      range.collapse(true)
      pos = runs.find((r) => range.comparePoint(r.node, 0) > 0)?.start ?? body.length
    }
    return b.start + pos + (b.body.includes('\r\n') ? body.slice(0, pos).split('\n').length - 1 : 0)
  }
  return {
    anchor: offset(sel.anchorNode, sel.anchorOffset),
    focus: offset(sel.focusNode, sel.focusOffset),
    top: selectionTop(),
  }
}
function restorePosition(position) {
  const el = block(view.focus),
    b = view.blocks[view.focus]
  const runs = textRuns(el, b.body.replaceAll('\r\n', '\n'))
  function point(offset) {
    const pos = b.body.slice(0, Math.max(0, offset - b.start)).replaceAll('\r\n', '\n').length
    const run = runs.find((r) => r.end >= pos) ?? runs.at(-1)
    return run
      ? [run.node, Math.max(0, Math.min(pos - run.start, run.node.length))]
      : [el.firstElementChild || el, 0]
  }
  getSelection().setBaseAndExtent(...point(position.anchor), ...point(position.focus))
  showHeadingMarker()
}
function switchMode() {
  if (composing) {
    toast('请先完成输入法选词')
    return
  }
  const i = view.edit ? view.focus : topBlock()
  const blockStart = view.blocks[i]?.start ?? 0
  const el = block(i),
    top = el?.getBoundingClientRect().top
  flush()
  let position = view.edit && (view.beforeSwitch || savePosition())
  delete view.beforeSwitch
  // A caret inside hidden syntax (e.g. between two # characters) has no
  // rendered equivalent. Remember the exact source position for a round trip.
  const saved = view.roundTrip
  if (position && saved && position.anchor === saved.visual.anchor && position.focus === saved.visual.focus) {
    position = { ...saved.source, top: position.top }
  }
  delete view.roundTrip
  delete view.pendingStyle
  if (position) view.restore = position
  view.raw = !view.raw
  view.focus = i
  render()
  delete view.restore
  if (!position)
    view.focus = Math.max(
      0,
      view.blocks.findLastIndex((b) => b.start <= blockStart),
    )
  const target = block(view.focus)
  if (position && !view.raw) {
    const visual = savePosition()
    if (visual) view.roundTrip = { visual, source: position }
  }
  const article = $('article')
  const y = position ? selectionTop() : undefined
  if (y != null && position.top != null) {
    const bounds = article.getBoundingClientRect()
    article.scrollTop += y - Math.max(bounds.top + 8, Math.min(bounds.bottom - 32, position.top))
  } else if (top != null && target) article.scrollTop += target.getBoundingClientRect().top - top
}
function bindReader() {
  const article = $('article'),
    entry = state.recent[0]
  const update = () => {
    const max = article.scrollHeight - article.clientHeight
    const progress = max ? Math.round((100 * article.scrollTop) / max) : 100
    $('.read-progress').style.width = progress + '%'
    if (!view.edit) {
      entry[2] = progress
      view.y = article.scrollTop
      clearTimeout(saveTimer)
      saveTimer = setTimeout(persist, 180)
    }
  }
  article.scrollTop = view.y ?? ((article.scrollHeight - article.clientHeight) * entry[2]) / 100
  update()
  let tap,
    press,
    lastScroll = -Infinity
  article.onscroll = () => {
    tap = press = null
    lastScroll = performance.now()
    update()
  }
  article.onclick = (e) => {
    const link = e.target.closest('a'),
      img = e.target.closest('img')
    if (!link && !img) return
    e.preventDefault()
    if (view.edit) return
    if (img) return zoom(current(), resolvePath(view.path, img.dataset.local))
    let href = link.getAttribute('href') || ''

    if (/^https?:/i.test(href))
      return show(
        '外部链接',
        '<p>' +
          esc(href) +
          '</p>' +
          actions('打开', () => {
            call('browse', { url: href })
            closeSheet()
          }),
      )
    let [file, anchor] = href.split('#')
    try {
      if (anchor) anchor = decodeURIComponent(anchor)
    } catch {}
    const f = file ? resolvePath(view.path, file) : view.path
    if (file) {
      if (typeof current().files[f] !== 'string' || !md(f)) return toast('找不到文档 · ' + f)
      read(current().id, f)
    }
    if (anchor)
      [...document.querySelectorAll('article :is(h1,h2,h3,h4,h5,h6)')]
        .find((h) => h.textContent === anchor)
        ?.scrollIntoView()
  }
  if (view.edit) {
    const toggle = $('.readbar .i-code-xml').closest('button')
    toggle.onpointerdown = () => {
      view.beforeSwitch = composing ? null : savePosition()
    }
    toggle.onmousedown = (e) => e.preventDefault()
    article.addEventListener('focusin', (e) => {
      const target = e.target.closest('.block')
      if (!target) return
      view.focus = +target.dataset.i
      article.classList.toggle('in-code', e.target.classList.contains('code-edit'))
      delete view.freshFence
    })
    article.addEventListener('focusout', showHeadingMarker)
    article.onbeforeinput = (e) => {
      if (e.target.classList.contains('code-edit')) return codeBeforeInput(e)
      if (quoteInput(e)) return
      if (
        !view.raw &&
        !composing &&
        ['formatBold', 'formatItalic'].includes(e.inputType) &&
        formatInline(e.inputType === 'formatBold' ? 1 : 2)
      ) {
        e.preventDefault()
        return
      }
      removeHeading(e)
      if (!e.defaultPrevented) deleteAcrossBlocks(e)
    }
    const applyInput = (e) => {
      if (block(view.focus).classList.contains('code-edit')) return codeChanged(e)
      if (completeFence(e)) return
      recognizeHeading(block(view.focus))
      previewInline()
      showHeadingMarker()
      flush()
    }
    article.addEventListener('compositionstart', () => {
      composing = true
      delete view.beforeSwitch
    })
    article.addEventListener('compositionend', (e) => {
      composing = false
      applyInput(e)
    })
    article.oninput = (e) => {
      if (!e.isComposing && !composing) applyInput(e)
    }
    article.onpaste = (e) => {
      e.preventDefault()
      if (e.target.classList.contains('code-edit'))
        return insertCode(e.clipboardData.getData('text/plain').replaceAll('\r\n', '\n'))
      document.execCommand('insertText', false, e.clipboardData.getData('text/plain'))
    }
    article.onkeydown = codeKey
    $('.code-tools').onmousedown = (e) => e.preventDefault()
    $('.tools').onmousedown = (e) => e.preventDefault()
    for (const el of article.querySelectorAll('.block')) {
      if (el.classList.contains('code-edit')) {
        el.dataset.original = el.innerHTML
        continue
      }
      prepareInline(el, view.blocks[+el.dataset.i])
      el.dataset.original = el.innerHTML
    }
    const el = block(view.focus) || block(0)
    el.focus({ preventScroll: true })
    if (view.restore) restorePosition(view.restore)
    else placeCaret(el.firstElementChild?.innerHTML === '<br>' ? el.firstElementChild : el)
    return
  }
  if (isReadOnly()) return
  const distance = (e, a) => Math.hypot(e.clientX - a.x, e.clientY - a.y)
  article.onpointerdown = (e) => {
    const el = e.target.closest('.block'),
      time = performance.now()
    if (
      !el ||
      e.button !== 0 ||
      !e.isPrimary ||
      e.target.closest('a,img,input,button') ||
      time - lastScroll < 95
    ) {
      press = tap = null
      return
    }
    press = { el, time, x: e.clientX, y: e.clientY }
  }
  article.onpointermove = (e) => {
    if (press && distance(e, press) > tapSlop) tap = press = null
  }
  article.onpointercancel = article.oncontextmenu = () => (tap = press = null)
  article.onpointerup = (e) => {
    if (!press || performance.now() - press.time > holdTime || distance(e, press) > tapSlop) {
      tap = press = null
      return
    }
    if (tap && tap.el === press.el && press.time - tap.time < doubleTime && distance(e, tap) < tapRadius) {
      e.preventDefault()
      edit(+press.el.dataset.i, e.clientX, e.clientY)
    } else {
      tap = { ...press, time: performance.now() }
      press = null
    }
  }
}
function markdownOf(el) {
  if (el.classList.contains('code-edit')) return fenceSource(el)
  function wrap(node, body, sign) {
    // Native rich-text commands may have styled a range which already
    // includes its Markdown, or just the text between the two markers.
    if (node.previousSibling?.textContent.endsWith(sign) && node.nextSibling?.textContent.startsWith(sign))
      return body
    if (body.startsWith(sign) && body.endsWith(sign) && body.length > 2 * sign.length) return body
    return sign + body + sign
  }
  function convert(node) {
    if (node.nodeType === 3) return node.textContent
    if (node.classList?.contains('md-style')) return node.textContent
    const body = Array.from(node.childNodes, convert).join('')
    switch (node.tagName) {
      case 'BR':
        return '\n'
      case 'STRONG':
      case 'B':
        return wrap(node, body, '**')
      case 'EM':
      case 'I':
        return wrap(node, body, '*')
      case 'DEL':
      case 'S':
        return wrap(node, body, '~~')
      case 'A':
        return '[' + body + '](' + node.getAttribute('href') + ')'
      case 'IMG':
        return '![' + node.alt + '](' + node.dataset.local + ')'
      case 'PRE':
        return '\x60\x60\x60' + node.dataset.language + '\n' + node.textContent.trimEnd() + '\n\x60\x60\x60'
      case 'CODE':
        return '\x60' + body + '\x60'
      case 'BLOCKQUOTE':
        if (node.hasAttribute('data-lines')) {
          const lines = Array.from(
            node.children,
            (line) =>
              '> ' +
              (line.innerHTML === '<br>'
                ? ''
                : Array.from(line.childNodes, convert).join('').replace(/\n+$/, '').replaceAll('\n', '\n> ')),
          )
          return (node.previousSibling ? '\n' : '') + lines.join('\n')
        }
        return body.trim().replace(/^/gm, '> ')
      case 'INPUT':
        return node.checked ? '[x]' : '[ ]'
      case 'LI':
        return (
          (node.parentElement.tagName === 'OL'
            ? [...node.parentElement.children].indexOf(node) + 1 + '. '
            : '- ') +
          body.trim() +
          '\n'
        )
      case 'UL':
      case 'OL':
        return [...node.children].map(convert).join('')
      case 'TR':
        return '| ' + [...node.children].map((c) => convert(c).replaceAll('|', '\\|')).join(' | ') + ' |\n'
      case 'THEAD':
        return node.firstElementChild
          ? convert(node.firstElementChild) +
              '|' +
              ' --- |'.repeat(node.firstElementChild.children.length) +
              '\n'
          : ''
      case 'TBODY':
      case 'TABLE':
        return [...node.children].map(convert).join('')
      case 'DIV':
      case 'P':
        return (node.previousSibling ? '\n' : '') + (node.innerHTML === '<br>' ? '' : body)
      default:
        return /^H[1-6]$/.test(node.tagName)
          ? (node.previousSibling ? '\n' : '') + '#'.repeat(+node.tagName[1]) + ' ' + body
          : body
    }
  }
  if (el.classList.contains('raw')) return el.innerHTML === '<br>' ? '' : el.innerText
  const text = Array.from(el.childNodes, convert).join('')
  if (el.lastChild?.matches?.('div,p')) return text
  if (el.lastChild?.matches?.('h1,h2,h3,h4,h5,h6')) return text.replace(/\n+$/, '')
  return text.trimEnd()
}
function flush() {
  if (!view.edit || composing) return
  const p = current(),
    f = view.path
  let text = p.files[f],
    shift = 0,
    dirty = false
  view.blocks.forEach((b, i) => {
    b.start += shift
    b.end += shift
    const el = block(i)
    if (!el || el.dataset.original === el.innerHTML) return
    if (el.classList.contains('code-edit')) updateCodeNumbers(el)
    let next = markdownOf(el)
    if (text.includes('\r\n')) next = next.replaceAll('\n', '\r\n')
    el.dataset.original = el.innerHTML
    if (next === b.body) return
    dirty = true
    text = text.slice(0, b.start) + next + text.slice(b.end)
    shift += next.length - b.body.length
    b.body = next
    b.end = b.start + next.length
  })
  if (dirty) {
    delete view.roundTrip
    p.files[f] = text
    scheduleSave(p, f)
  }
}
function format(i) {
  const el = block(view.focus),
    sel = getSelection()
  if (!el || composing) return
  if (!el.contains(sel.anchorNode)) {
    el.focus()
    placeCaret(el)
  }
  const word = sel.toString()
  if (view.raw && unwrapSource(el, i)) return
  if (!view.raw && [1, 2, 6].includes(i) && formatInline(i)) return
  if (i === 5) {
    const selection = sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null
    show(
      '插入链接',
      field('显示文字', 'linkText', word) +
        field('链接或相对路径', 'href', '', './第二章.md') +
        actions('插入', () => {
          const href = $('#href').value.trim(),
            text = $('#linkText').value.trim() || href
          if (!href || /^(?!https?:)[a-z]+:/i.test(href)) return toast('请输入网页链接或相对路径')
          closeSheet()
          el.focus()
          if (selection) {
            sel.removeAllRanges()
            sel.addRange(selection)
          }
          document.execCommand('insertText', false, '[' + text + '](' + href + ')')
          flush()
          if (!view.raw) render()
        }),
    )
    return
  }
  if (!view.raw && [1, 2].includes(i)) {
    document.execCommand(i === 1 ? 'bold' : 'italic')
    return flush()
  }
  const value = word || ['标题', '加粗', '斜体', '列表', '任务', '链接', '代码'][i]
  const before = ['## ', '**', '*', '- ', '- [ ] ', '[', '\x60'][i]
  const after = ['', '**', '*', '', '', '](https://)', '\x60'][i]
  if (!view.raw && i === 0) {
    document.execCommand('formatBlock', false, 'h2')
    return flush()
  }
  if (!view.raw && i === 3) {
    document.execCommand('insertUnorderedList')
    return flush()
  }
  document.execCommand('insertText', false, before + value + after)
  flush()
  if (!view.raw) render()
}
