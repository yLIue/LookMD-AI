// Inline marks in an editable line are the original Markdown characters.
// The semantic elements provide styling only and never add a second pair.
const inlineTags = { strong: 'strong', em: 'em', del: 'del', codespan: 'code' }
function inlineHTML(text) {
  function paint(token) {
    const { raw, type } = token
    const tag = inlineTags[type]
    if (!tag) return esc(raw)
    const width =
      type === 'strong'
        ? 2
        : type === 'em'
          ? 1
          : type === 'del'
            ? raw.startsWith('~~')
              ? 2
              : 1
            : raw.match(/^`+/)[0].length
    const inner = raw.slice(width, -width)
    const contents =
      token.tokens?.map((t) => t.raw).join('') === inner ? token.tokens.map(paint).join('') : esc(inner)
    const mark = '<span class="md-sign">' + esc(raw.slice(0, width)) + '</span>'
    return mark + '<' + tag + ' class="md-style">' + contents + '</' + tag + '>' + mark
  }
  const tokens = marked.Lexer.lexInline(text)
  // Avoid rewriting escaped text or content that cannot round-trip verbatim.
  if (tokens.map((t) => t.raw).join('') !== text) return esc(text)
  return tokens.map(paint).join('')
}
function visibleInline(fragment) {
  const copy = fragment.cloneNode(true)
  copy.querySelectorAll('.md-sign').forEach((s) => s.remove())
  return copy.textContent
}
function prepareInline(el, b) {
  if (el.classList.contains('raw')) return
  if (!b.body) {
    el.innerHTML = '<p><br></p>'
    return
  }
  if (!['paragraph', 'heading'].includes(b.type) || el.childElementCount !== 1) return
  const line = el.firstElementChild
  if (!line.querySelector('strong,em,del,code') || line.querySelector('a,img,br')) return
  const source = b.type === 'heading' ? b.body.replace(/^#{1,6}[ \t]+/, '') : b.body
  if (source.includes('\n')) {
    if (b.type !== 'paragraph') return
    const parts = source.split(/\r?\n/)
    const lines = parts.map((part) => {
      const p = document.createElement('p')
      p.innerHTML = inlineHTML(part)
      return p
    })
    const visible = lines.map(visibleInline).join('\n')
    if (visible === line.textContent) el.replaceChildren(...lines)
    return
  }
  const template = document.createElement('template')
  template.innerHTML = inlineHTML(source)
  if (visibleInline(template.content) === line.textContent) line.replaceChildren(template.content)
}

function editingLine() {
  const el = block(view.focus),
    sel = getSelection()
  if (!el || el.classList.contains('raw') || !el.contains(sel.focusNode)) return
  let line = sel.focusNode
  while (line !== el && line.parentNode !== el) line = line.parentNode
  if (line.nodeType === 1 && line !== el && line.matches('p,div,h1,h2,h3,h4,h5,h6')) return line
}
// A line can contain several code spans. Expose only the delimiters
// belonging to the span under the caret, never the rest of the line.
function revealActiveCode(line) {
  const node = getSelection().focusNode
  const parent = node?.nodeType === Node.TEXT_NODE ? node.parentElement : node
  const previous = $('article code[data-active-code]')
  let next = line?.contains(parent) ? parent.closest('code') : null
  if (line?.contains(parent) && parent.matches('.md-sign')) {
    next =
      [parent.previousElementSibling, parent.nextElementSibling].find((n) => n?.matches('code.md-style')) ||
      null
  }
  if (next === previous) return
  for (const code of [previous, next]) {
    if (!code) continue
    const el = code.closest('.block')
    const clean = el.innerHTML === el.dataset.original
    code.toggleAttribute('data-active-code', code === next)
    if (clean) el.dataset.original = el.innerHTML
  }
}
function inlineSelection(line) {
  const sel = getSelection()
  if (!line?.contains(sel.anchorNode) || !line.contains(sel.focusNode)) return
  const at = (node, offset) => {
    const range = document.createRange()
    range.selectNodeContents(line)
    range.setEnd(node, offset)
    return range.toString().length
  }
  return [at(sel.anchorNode, sel.anchorOffset), at(sel.focusNode, sel.focusOffset)]
}
function selectInline(line, anchor, focus) {
  const at = (offset) => {
    const w = document.createTreeWalker(line, NodeFilter.SHOW_TEXT)
    let n
    while ((n = w.nextNode())) {
      const opener =
        n.parentElement.matches('.md-sign') && n.parentElement.nextSibling?.matches?.('.md-style')
      if (offset < n.length || (offset === n.length && !opener)) return [n, offset]
      offset -= n.length
    }
    return [line, line.childNodes.length]
  }
  getSelection().setBaseAndExtent(...at(anchor), ...at(focus))
}
function paintLine(line, text, anchor, focus) {
  const html = inlineHTML(text)
  const currentHTML = line.innerHTML.replaceAll(' data-active-code=""', '')
  if (!html || currentHTML === html) return
  // Leave the native selection and the IME alone on ordinary keystrokes.
  const template = document.createElement('template')
  template.innerHTML = html
  if (template.content.textContent !== text || currentHTML === template.innerHTML) return
  line.replaceChildren(template.content)
  selectInline(line, anchor, focus)
}
function plainFormattingLine(line) {
  return (
    line &&
    !line.querySelector(':not(.md-style,.md-sign,br)') &&
    (!line.querySelector('br') || !line.textContent)
  )
}
function previewInline() {
  const line = editingLine()
  const pending = view.pendingStyle
  delete view.pendingStyle
  // Chrome can copy the last span (including its class) into a new
  // paragraph on Enter. Keep only the empty line's placeholder.
  if (line?.querySelector('.md-sign br,.md-style br') && !line.textContent) {
    line.replaceChildren(document.createElement('br'))
    getSelection().collapse(line, 0)
    return
  }
  if (!plainFormattingLine(line)) return
  const text = line.textContent
  if (!pending && !line.querySelector('.md-sign,.md-style') && !/[*_~`]/.test(text)) return
  const pos = inlineSelection(line)
  if (!pos) return
  if (pending?.line === line) {
    const { at, sign, length } = pending,
      end = pos[1],
      added = text.slice(at, end)
    if (added && text.length - length === added.length && !/^[*_~`\s]|\s$/.test(added)) {
      const next = text.slice(0, at) + sign + added + sign + text.slice(end)
      paintLine(line, next, end + sign.length, end + sign.length)
      return
    }
  }
  paintLine(line, text, ...pos)
}
function formatInline(i) {
  const el = block(view.focus),
    sel = getSelection()
  if (sel.isCollapsed && sel.focusNode === el && el.firstElementChild?.innerHTML === '<br>') {
    sel.collapse(el.firstElementChild, 0)
  }
  const line = editingLine()
  if (!plainFormattingLine(line)) return false
  const pos = inlineSelection(line)
  if (!pos) return false
  const [start, end] = pos.slice().sort((a, b) => a - b),
    text = line.textContent
  const sign = { 1: '**', 2: '*', 6: '`' }[i]
  const tag = { 1: 'strong', 2: 'em', 6: 'code' }[i]
  const active = [...line.querySelectorAll(tag + '.md-style')].find((node) => {
    if (!node.previousSibling?.classList?.contains('md-sign')) return false
    const r = document.createRange()
    r.selectNodeContents(line)
    r.setEndBefore(node)
    const from = r.toString().length
    return start >= from && end <= from + node.textContent.length
  })
  if (active) {
    const r = document.createRange()
    r.selectNodeContents(line)
    r.setEndBefore(active)
    const left = r.toString().length,
      right = left + active.textContent.length
    const size = active.previousSibling.textContent.length
    if (start === end && end === right) {
      selectInline(line, right + size, right + size)
    } else {
      paintLine(
        line,
        text.slice(0, left - size) + text.slice(left, right) + text.slice(right + size),
        start - size,
        end - size,
      )
    }
  } else if (start === end) {
    view.pendingStyle = view.pendingStyle?.i === i ? null : { line, at: start, sign, i, length: text.length }
    updateInlineTools()
    return true
  } else {
    const word = text.slice(start, end)
    const selected = marked.Lexer.lexInline(word)
    if (selected.length === 1 && inlineTags[selected[0].type] === tag) {
      // A selection that includes the delimiters is already formatted.
      selectInline(line, start + sign.length, end - sign.length)
    } else {
      paintLine(
        line,
        text.slice(0, start) + sign + word + sign + text.slice(end),
        start + sign.length,
        end + sign.length,
      )
    }
  }
  delete view.pendingStyle
  flush()
  updateInlineTools()
  return true
}
function updateInlineTools() {
  const node = getSelection().focusNode?.parentElement
  for (const [i, tag] of [
    [1, 'strong'],
    [2, 'em'],
    [6, 'code'],
  ]) {
    const button = $('.tools')?.children[i]
    if (button)
      button.setAttribute(
        'aria-pressed',
        String(view.pendingStyle?.i === i || !!node?.closest(tag + '.md-style')),
      )
  }
}

// A source selection can contain the marks or just the word they surround.
function unwrapSource(el, i) {
  const sign = { 1: '**', 2: '*', 6: '`' }[i]
  if (!sign || !getSelection().toString()) return false
  const pos = inlineSelection(el)
  if (!pos || el.childElementCount) return false
  const [a, b] = pos.sort((a, b) => a - b),
    text = el.textContent
  const full = text.slice(a, b)
  const markedWord = (value) => {
    const tokens = marked.Lexer.lexInline(value)
    return tokens.length === 1 && tokens[0].type === { 1: 'strong', 2: 'em', 6: 'codespan' }[i]
  }
  if (full.startsWith(sign) && full.endsWith(sign) && markedWord(full)) {
    document.execCommand('insertText', false, full.slice(sign.length, -sign.length))
  } else if (
    a >= sign.length &&
    text.slice(a - sign.length, a) === sign &&
    text.startsWith(sign, b) &&
    markedWord(text.slice(a - sign.length, b + sign.length))
  ) {
    selectInline(el, a - sign.length, b + sign.length)
    document.execCommand('insertText', false, full)
  } else return false
  flush()
  return true
}
