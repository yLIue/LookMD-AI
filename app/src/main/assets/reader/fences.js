// Keep syntax highlighting in the reader. In the editor only the body
// is editable, so browser-generated font tags cannot escape into prose.
const ticks = '```'
function splitFence(source) {
  const lines = source.replaceAll('\r\n', '\n').split('\n')
  const open = lines.shift(),
    close = lines.pop()
  const mark = open.match(/^ {0,3}(`{3,}|~{3,})/)?.[1]
  if (!mark || !close || !close.trim().startsWith(mark) || [...close.trim()].some((c) => c !== mark[0]))
    return null
  return { open, mark, close, text: lines.join('\n') }
}
function fenceLanguage(fence) {
  return fence.open
    .slice(fence.open.indexOf(fence.mark) + fence.mark.length)
    .trim()
    .split(/\s/)[0]
}
function codeNumbers(count) {
  return Array.from({ length: count }, (_, i) => i + 1).join('\n')
}
function updateCodeNumbers(el) {
  const gutter = el.previousElementSibling
  const count = el.textContent.split('\n').length
  if (+gutter.dataset.count === count) return
  gutter.dataset.count = count
  gutter.textContent = codeNumbers(count)
}
async function copyCode(i) {
  const el = block(i)
  const text = el.classList.contains('code-edit') ? el.textContent : el.querySelector('code').textContent
  try {
    await navigator.clipboard.writeText(text)
    toast('已复制代码')
  } catch {
    toast('无法访问剪贴板，请长按代码复制')
  }
}
function codeWindow(fence, i, editing) {
  const lang = fenceLanguage(fence),
    count = fence.text.split('\n').length
  const content = editing
    ? `<div class="block code-edit" data-i="${i}" contenteditable="plaintext-only" spellcheck="false" autocapitalize="off" autocorrect="off" aria-label="代码块">${esc(fence.text)}${fence.text.endsWith('\n') ? '<br>' : ''}</div>`
    : `<div class="block code-read" data-i="${i}">${renderer.code({ text: fence.text, lang })}</div>`
  const language = editing
    ? btn(
        esc(lang || '代码语言') + icon('chevron-right', 13),
        () => chooseCodeLanguage(i),
        'code-language',
        'aria-label="选择代码语言"',
      )
    : ''
  return `<div class="code-window">
    <div class="code-panel">
      <div class="code-titlebar"><span class="code-lights" aria-hidden="true"></span>
        <span class="clip">${editing ? '' : esc(lang)}</span>
        ${ib('copy', '复制代码', () => copyCode(i), 'copy-code', 16)}
      </div>
      <div class="code-body"><div aria-hidden="true" class="code-gutter" data-count="${count}">${codeNumbers(count)}</div>${content}</div>
    </div>${language}
  </div>`
}
function chooseCodeLanguage(i) {
  if (composing) return
  const el = block(i),
    fence = view.blocks[i].fence
  const range = inlineSelection(el) || [0, 0]
  const presets = [
    'JavaScript',
    'TypeScript',
    'Python',
    'Kotlin',
    'Java',
    'HTML',
    'CSS',
    'JSON',
    'SQL',
    'Bash',
  ]
  const choices = presets
    .map((name) =>
      btn(
        name,
        () => {
          $('#codeLang').value = name.toLowerCase()
        },
        'lang-choice',
      ),
    )
    .join('')
  show(
    '代码语言',
    field('语言标识', 'codeLang', fenceLanguage(fence), '留空为纯文本') +
      '<div class="lang-choices">' +
      choices +
      '</div>' +
      actions('确定', () => {
        const name = $('#codeLang').value.trim()
        if (/[\s`~]/.test(name)) return toast('语言标识不能含空格、反引号或波浪号')
        closeSheet()
        if (name !== fenceLanguage(fence)) {
          // Retain indentation, fence width and any extra Markdown attributes.
          const prefix = fence.open.slice(0, fence.open.indexOf(fence.mark) + fence.mark.length)
          const suffix = fence.open.slice(prefix.length).replace(/^\s*\S*/, '')
          fence.open = prefix + name + suffix
          el.closest('.code-window').querySelector('.code-language').innerHTML =
            esc(name || '代码语言') + icon('chevron-right', 13)
          delete el.dataset.original
          flush()
        }
        el.focus({ preventScroll: true })
        selectInline(el, ...range)
      }),
  )
}
function fenceSource(el) {
  const { open, close } = view.blocks[+el.dataset.i].fence
  return open + '\n' + el.textContent + '\n' + close
}
function codeTools() {
  return (
    '<div class="code-tools">' +
    btn('缩进', () => insertCode('  '), 'link') +
    btn('转为正文', () => removeFence(true), 'link') +
    btn('退出代码块', exitFence, 'link') +
    '</div>'
  )
}
function replaceAndFocus(start, end, replacement, caret) {
  const p = current(),
    path = view.path
  const prev = p.files[path]
  p.files[path] = prev.slice(0, start) + replacement + prev.slice(end)
  scheduleSave(p, path)
  view.y = $('article').scrollTop
  delete view.roundTrip
  delete view.pendingStyle
  delete view.beforeSwitch
  view.restore = { anchor: caret, focus: caret }
  render()
  delete view.restore
  block(view.focus).scrollIntoView({ block: 'nearest' })
  $('#saved').textContent = '保存中…'
}
function lineBreak() {
  return current().files[view.path].includes('\r\n') ? '\r\n' : '\n'
}
function completeFence(e) {
  if (!/^`{1,3}$/.test(e?.data) || !getSelection().isCollapsed) return false
  const b = view.blocks[view.focus]
  if (b.type === 'code' || (!view.raw && editingLine()?.textContent !== ticks)) return false
  flush()
  const caret = savePosition()?.focus
  if (caret == null) return false
  const text = current().files[view.path]
  if (
    text.slice(caret - 3, caret) !== ticks ||
    (caret > 3 && text[caret - 4] !== '\n') ||
    (caret < text.length && !/[\r\n]/.test(text[caret]))
  )
    return false
  const nl = lineBreak()
  replaceAndFocus(caret, caret, nl + nl + ticks, caret + nl.length)
  view.freshFence = true
  return true
}
function insertCode(value) {
  if (composing) return
  const el = block(view.focus)
  if (!el.classList.contains('code-edit')) return
  const range = inlineSelection(el)
  if (!range) return
  const [from, to] = range.sort((a, b) => a - b)
  el.textContent = el.textContent.slice(0, from) + value + el.textContent.slice(to)
  // A trailing newline needs a visual line box or Chromium places the
  // next keystroke before the newline. BR contributes no source text.
  if (el.textContent.endsWith('\n')) el.append(document.createElement('br'))
  placeCaret(el, from + value.length)
  delete view.freshFence
  flush()
}
function removeFence(keepText) {
  if (composing) return
  const b = view.blocks[view.focus]
  if (!b.fence) return
  const plain = keepText ? block(view.focus).textContent.replaceAll('\n', lineBreak()) : ''
  replaceAndFocus(b.start, b.end, plain, b.start + plain.length)
}
function exitFence() {
  if (composing) return
  const b = view.blocks[view.focus]
  if (!b.fence) return
  flush()
  const nl = lineBreak()
  const rest = current().files[view.path].slice(b.end)
  if (rest.startsWith(nl + nl)) {
    replaceAndFocus(b.end, b.end, '', b.end + nl.length)
  } else {
    replaceAndFocus(b.end, b.end, nl, b.end + nl.length)
  }
}
function codeBeforeInput(e) {
  if (composing || e.isComposing) return
  const el = e.target,
    sel = getSelection()
  if (e.inputType === 'insertParagraph' || e.inputType === 'insertLineBreak') {
    e.preventDefault()
    // Enter immediately after the opener accepts the line we already made.
    if (!view.freshFence || el.textContent) insertCode('\n')
    delete view.freshFence
  } else if (
    e.inputType.startsWith('delete') &&
    (!el.textContent || (!sel.isCollapsed && sel.toString() === el.textContent))
  ) {
    e.preventDefault()
    removeFence(false)
  }
}
function codeKey(e) {
  if (composing || e.isComposing || !e.target.classList.contains('code-edit')) return
  if (e.key === 'Tab') {
    e.preventDefault()
    insertCode('  ')
  } else if (
    (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) ||
    (e.key === 'ArrowDown' &&
      !e.shiftKey &&
      getSelection().isCollapsed &&
      inlineSelection(e.target)?.[1] === e.target.textContent.length)
  ) {
    e.preventDefault()
    exitFence()
  }
}
function codeChanged(e) {
  delete view.freshFence
  const el = block(view.focus)
  if (e?.inputType?.startsWith('delete') && !el.textContent) return removeFence(false)
  // Typing the closing fence on its own line accepts the existing closer.
  const { mark } = view.blocks[view.focus].fence
  if (
    e?.data &&
    mark.endsWith(e.data) &&
    el.textContent.split('\n').at(-1) === mark &&
    inlineSelection(el)?.[1] === el.textContent.length
  ) {
    el.textContent = el.textContent.slice(0, -mark.length).replace(/\n$/, '')
    exitFence()
    return
  }
  flush()
}
