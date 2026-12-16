// A source line owns one paragraph. No formatting whitespace between editable nodes.
function renderQuote(text) {
  const lines = text.split(/\r?\n/)
  if (!lines.every((s) => /^ {0,3}>/.test(s))) return rich(text)
  const body = lines.map((s) => s.replace(/^ {0,3}>[ \t]?/, ''))
  if (marked.lexer(body.join('\n')).some((t) => !['paragraph', 'space'].includes(t.type))) return rich(text)
  const html = body.map((s) => '<p>' + (marked.parseInline(s, { renderer }) || '<br>') + '</p>').join('')
  return (
    '<blockquote data-lines>' + DOMPurify.sanitize(html, { USE_PROFILES: { html: true } }) + '</blockquote>'
  )
}

function quoteInput(e) {
  if (view.raw || composing || e.isComposing || !e.cancelable) return false
  const enter = ['insertParagraph', 'insertLineBreak'].includes(e.inputType)
  const sel = getSelection()
  if ((!enter && e.inputType !== 'deleteContentBackward') || !sel.isCollapsed || !sel.rangeCount) return false
  const node = sel.focusNode
  const line = (node.nodeType === 3 ? node.parentElement : node).closest('p,div')
  if (!line || !e.target.contains(line) || line === e.target) return false
  let quote = line.parentElement
  const range = sel.getRangeAt(0).cloneRange()
  const before = range.cloneRange()
  before.setStart(line, 0)
  let offset = before.toString().length
  if (!quote.matches('blockquote[data-lines]')) {
    const marker = /^ {0,3}>[ \u00a0\t]?/.exec(line.firstChild?.data || '')
    if (!enter || quote !== e.target || !marker || offset < marker[0].length) return false
    line.firstChild.deleteData(0, marker[0].length)
    quote = document.createElement('blockquote')
    quote.dataset.lines = ''
    line.replaceWith(quote)
    quote.append(line)
    placeCaret(line, offset - marker[0].length)
    range.setStart(sel.focusNode, sel.focusOffset)
    range.collapse(true)
  } else if (!enter && offset) return false
  e.preventDefault()
  const empty = (el) => !el.textContent && !el.querySelector('img')
  const placeholder = (el) => {
    if (empty(el)) el.replaceChildren(document.createElement('br'))
  }
  if (!enter && line.previousElementSibling) {
    const prev = line.previousElementSibling
    const end = prev.textContent.length
    if (empty(prev)) prev.replaceChildren()
    if (!empty(line)) prev.append(...line.childNodes)
    line.remove()
    placeholder(prev)
    placeCaret(prev, end)
  } else if (!enter || (empty(line) && !line.nextElementSibling)) {
    if (enter) quote.after(line)
    else quote.before(line)
    if (!quote.children.length) quote.remove()
    placeholder(line)
    placeCaret(line)
  } else {
    range.setEnd(line, line.childNodes.length)
    const next = document.createElement('p')
    next.append(range.extractContents())
    line.after(next)
    placeholder(line)
    placeholder(next)
    placeCaret(next)
  }
  flush()
  return true
}
