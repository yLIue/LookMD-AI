// Markdown tokens omit blank lines. In source view make every gap editable,
// retaining multiline tokens so selections within them still work normally.
function sourceBlocks(text, parsed) {
  const result = []
  let start = 0
  function append(until, type) {
    const newline = text.indexOf('\n', until)
    const limit = newline < 0 ? text.length : newline
    const end = limit > start && text[limit - 1] === '\r' ? limit - 1 : limit
    result.push({ start, end, body: text.slice(start, end), type })
    start = limit + 1
  }
  for (const token of parsed) {
    if (token.start < start) continue
    while (start < token.start) {
      const newline = text.indexOf('\n', start)
      if (newline < 0 || newline >= token.start) break
      append(start, 'empty')
    }
    append(token.end, token.type)
  }
  while (start <= text.length) append(start, 'empty')
  return result
}

// Native deletion stops at a contenteditable boundary. Only take over when
// the selection is collapsed and there is no remaining line on that side.
function atBlockEdge(el, selection, backward) {
  if (!selection.isCollapsed || !selection.rangeCount || !el.contains(selection.focusNode)) return false
  if (
    selection.focusNode.nodeType === Node.TEXT_NODE &&
    selection.focusOffset !== (backward ? 0 : selection.focusNode.length)
  )
    return false
  const range = selection.getRangeAt(0).cloneRange()
  if (backward) range.setStart(el, 0)
  else range.setEnd(el, el.childNodes.length)
  const fragment = range.cloneContents()
  if (fragment.textContent || fragment.querySelector('img,hr,input,table')) return false
  if (fragment.querySelectorAll('p,div,li').length > 1) return false
  return !fragment.querySelector('br') || (!el.textContent && el.querySelectorAll('br').length === 1)
}

function deleteAcrossBlocks(e) {
  if (composing || e.isComposing || !e.cancelable) return false
  const backward = e.inputType === 'deleteContentBackward'
  if (!backward && e.inputType !== 'deleteContentForward') return false
  const el = e.target.closest('.block')
  if (!el || !atBlockEdge(el, getSelection(), backward)) return false
  const index = Number(el.dataset.i)
  flush()
  const active = view.blocks[index]
  const empty = !active.body
  let neighbor = view.blocks[index + (backward ? -1 : 1)]
  if (empty && !neighbor) neighbor = view.blocks[index + (backward ? 1 : -1)]
  if (!neighbor) return false
  const [left, right] = neighbor.start < active.start ? [neighbor, active] : [active, neighbor]
  const text = current().files[view.path]
  if (!view.raw && !empty && neighbor.body) {
    // Avoid joining prose into a fence, list, table or other structural syntax.
    if (!['heading', 'paragraph'].includes(left.type) || right.type !== 'paragraph') return false
  }
  const from = left.end
  const to = right.start
  if (from >= to || text.slice(from, to).trim()) return false
  e.preventDefault()
  replaceAndFocus(from, to, '', from)
  return true
}
