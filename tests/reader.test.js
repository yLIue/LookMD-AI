import { test } from 'node:test'
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import path from 'node:path'
import fs from 'node:fs'

async function androidPage(t) {
  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  t.after(() => browser.close())
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  })
  page.setDefaultTimeout(3500)
  const errors = []
  page.on('pageerror', (e) => {
    console.error(e)
    errors.push(e)
  })
  t.after(() => assert.deepEqual(errors, []))
  const root = path.resolve('app/src/main/assets')
  await page.route('**/*', (route) => {
    const file = path.join(root, new URL(route.request().url()).pathname)
    if (!file.startsWith(root + path.sep) || !fs.existsSync(file)) return route.abort()
    return route.fulfill({ path: file })
  })
  return page
}

test('Android-sized UI, reader, navigation, autosave, move and external edits', async (t) => {
  const page = await androidPage(t)
  const example = '\r\n```md\r\n[示例](./第二章.md)\r\n```\r\n'
  const original = '# 第一章\r\n\r\n保持  原样\r\n\r\n[下一章](./第二章.md)\r\n' + example
  const first = '笔记/第一章.md',
    second = '笔记/第二章.md'
  const files = { 笔记: null, [first]: original, [second]: '# 第二章\n' }
  let locked = []
  await page.exposeFunction('invoke', async (op, a) => {
    switch (op) {
      case 'pick':
        return { id: 'tree', name: '设计手册' }
      case 'scan':
        return { files, locked, readonly: false }
      case 'move':
        files[a.to] = files[a.path]
        delete files[a.path]
        return
      case 'create':
        files[a.path] = a.directory ? null : ''
        return
      case 'save':
        if (files[a.path] !== a.original) return { conflict: files[a.path] }
        files[a.path] = a.text
        return {}
      default:
        throw Error(op)
    }
  })
  await page.addInitScript(() => {
    window.AndroidHost = {
      request(id, op, json) {
        window.invoke(op, JSON.parse(json)).then((value) => window.receive(id, { value }))
      },
    }
  })
  const click = (label) => page.getByText(label, { exact: true }).first().click()
  const button = (name) => page.getByRole('button', { name, exact: true }).first().click()
  await page.goto('https://lookmd.invalid/index.html')
  fs.mkdirSync('build', { recursive: true })
  await page.screenshot({ path: 'build/start.png' })
  await click('打开已有文件夹')
  await click('笔记')
  await click('第一章.md')
  await click('下一章')
  await page.locator('article h1').filter({ hasText: '第二章' }).waitFor()
  await button('返回')
  await button('查看源码')
  await button('返回排版视图')
  assert.equal(files[first], original)
  await page.locator('article h1').click()
  assert.equal(await page.locator('[contenteditable]').count(), 0)
  await page.waitForTimeout(350)
  await page.locator('article h1').dblclick()
  await page.locator('.block[contenteditable]').first().waitFor()
  await page.keyboard.press('End')
  await page.keyboard.insertText('新增')
  await button('查看源码')
  await click('完成')
  await page.waitForTimeout(200)
  assert.equal(files[first], original.replace('第一章', '第一章新增'))
  await button('返回')
  await button('第二章.md 更多')
  assert.equal(await page.getByText('文件历史').count(), 0)
  await click('重命名')
  await page.fill('#filename', '续篇')
  await click('下一步')
  await page.locator('#refs').waitFor()
  await click('确认')
  await click('第一章.md')
  assert.match(files[first], /续篇.md/)
  assert.ok(files[first].endsWith(example))
  await button('文档更多')
  await click('编辑')
  files[first] = '外部版本'
  await page.keyboard.insertText('我的版本')
  await page.locator('#copy').waitFor()
  await click('另存草稿')
  await page.waitForTimeout(250)
  assert.match(files['第一章-草稿.md'], /我的版本/)
  assert.equal(files[first], '外部版本')
  locked = [first]
  await page.reload()
  await page.locator('.hero').waitFor()
  await page.screenshot({ path: 'build/home.png' })
  await page.locator('.hero').click()
  await page.locator('article p').dblclick()
  await button('查看源码')
  await page.locator('article .block').dblclick()
  assert.equal(await page.locator('[contenteditable]').count(), 0)
  await button('返回排版视图')
  await button('项目目录')
  await page.locator('#tree [aria-current="page"]').waitFor()
  await button('关闭侧栏')
})

test('project aliases persist locally and both names find the same project', async (t) => {
  const page = await androidPage(t)
  await page.addInitScript(() => {
    window.AndroidHost = {
      request(id, op) {
        if (op !== 'scan') throw Error(op)
        window.receive(id, { value: { files: { 'guide.md': '正文' }, readonly: true } })
      },
    }
  })
  await page.goto('https://lookmd.invalid/index.html')
  await page.evaluate(() => {
    state.projects = [project({ id: 'a', name: 'Z-Docs' }), project({ id: 'b', name: 'Manual' })]
    state.sort = 1
    persist()
  })
  await page.reload()
  const button = (name) => page.getByRole('button', { name, exact: true }).click()
  const editAlias = async (name) => {
    await button(name + ' 更多')
    await button('修改项目别称')
  }
  const alias = 'ABC 笔记 <私用>'
  await editAlias('Z-Docs')
  await page.fill('#project-alias', '  ' + alias + '  ')
  await button('保存')
  await page.reload()
  await page.locator('.tile').first().waitFor()
  assert.deepEqual(await page.locator('.tile .title').allTextContents(), [alias, 'Manual'])
  await editAlias(alias)
  assert.equal(await page.inputValue('#project-alias'), alias)
  await page.fill('#project-alias', '取消修改')
  await button('取消')
  await button('项目目录')
  for (const name of ['abc', 'z-docs']) {
    await page.fill('.tree-filter input', name)
    assert.deepEqual(await page.locator('#tree .root .tree-node span').allTextContents(), [alias])
  }
  await button('关闭侧栏')
  await button('搜索')
  for (const name of ['笔记', 'Z-docs']) {
    await page.fill('#query', name)
    assert.equal(await page.locator('#results .option').count(), 1)
    assert.match(await page.locator('#results .option').textContent(), /ABC 笔记 <私用>.*Z-Docs/)
  }
  await page.locator('#results .option').click()
  assert.equal(await page.locator('h1').textContent(), alias)
  assert.deepEqual(await page.evaluate(() => [current().id, current().name]), ['a', 'Z-Docs'])
  await button('返回')
  await button('返回')
  await editAlias(alias)
  await page.fill('#project-alias', '   ')
  await button('保存')
  await page.reload()
  await page.getByRole('button', { name: 'Z-Docs 更多' }).waitFor()
})

test('file history previews safely, protects drafts and refreshes the reader after confirmation', async (t) => {
  const page = await androidPage(t)
  await page.addInitScript(() => {
    const files = { 'a.md': '# 当前版本' }
    window.AndroidHost = {
      request(id, op) {
        window.receive(id, { value: op === 'scan' ? { files, locked: [], git: true } : {} })
      },
    }
    window.addEventListener('DOMContentLoaded', () => {
      window.GitEngine = {
        repository: () => ({
          status: async () => ({ branch: 'main', head: 'abcdef0', matrix: [['a.md', 1, 2, 1]] }),
          history: async () => [
            { oid: 'abcdef0', author: 'A', message: '当前提交', timestamp: 100 },
            { oid: '1234567', author: 'B', message: '旧版 <b>标题</b>', timestamp: 90, filepath: '原名.md' },
          ],
          previewRestore: async (path, oid, source) => ({
            same: oid === 'abcdef0',
            size: 8,
            parts: [
              { removed: true, value: files['a.md'] },
              { added: true, value: '# 历史版本' },
            ],
            restore: async () => {
              if (source !== '原名.md') throw Error('未使用历史路径')
              files[path] = '# 历史版本'
            },
          }),
        }),
      }
    })
  })
  await page.goto('https://lookmd.invalid/index.html')
  await page.evaluate(() => enterProject({ id: 'one', name: '手册' }))
  const button = (name) => page.getByRole('button', { name, exact: true }).first().click()
  const click = (text) => page.locator('#sheet button').filter({ hasText: text }).click()
  await button('a.md 更多')
  await click('文件历史')
  await click('当前提交')
  await page.getByText('当前文件与此版本内容相同').waitFor()
  assert.equal(await page.getByText('确认恢复').count(), 0)
  await click('返回历史')
  await page.locator('#sheet small').filter({ hasText: '原路径 原名.md' }).waitFor()
  await click('旧版 <b>标题</b>')
  await page.locator('#sheet p').filter({ hasText: '原路径 原名.md' }).waitFor()
  await page.locator('.diff .minus').filter({ hasText: '当前版本' }).waitFor()
  await page.keyboard.press('Escape')
  await page.locator('[data-item="a.md"] b').click()
  await page.getByRole('heading', { name: '当前版本' }).waitFor()
  await page.evaluate(() => localStorage.setItem('draft/one/a.md', '{}'))
  await button('文档更多')
  await click('文件历史')
  await click('旧版')
  await page.getByText('请先在项目菜单处理未保存草稿').waitFor()
  assert.equal(await page.getByText('确认恢复').count(), 0)
  await page.keyboard.press('Escape')
  await page.evaluate(() => localStorage.removeItem('draft/one/a.md'))
  await button('文档更多')
  await click('文件历史')
  await click('旧版')
  await click('确认恢复')
  await page.getByRole('heading', { name: '历史版本' }).waitFor()
  assert.equal(await page.evaluate(() => current().original['a.md']), '# 历史版本')
  await button('返回')
  await page.locator('.git-summary').click()
  await page.fill('#message', '保留待提交的说明')
  await page.locator('input[name=commit]').uncheck()
  await button('历史')
  await click('旧版')
  await click('确认恢复')
  await page.locator('#sheet').waitFor({ state: 'hidden' })
  assert.equal(await page.inputValue('#message'), '保留待提交的说明')
  assert.equal(await page.locator('input[name=commit]').isChecked(), false)
})

async function openEditor(t, text, index, raw = false) {
  const page = await androidPage(t)
  await page.addInitScript(() => {
    window.AndroidHost = {
      request(id) {
        window.receive(id, { value: {} })
      },
    }
  })
  await page.goto('https://lookmd.invalid/index.html')
  await page.evaluate(
    ({ text, index, raw }) => {
      const files = { 'a.md': text }
      state.projects.push(project({ id: 'one', name: 'Test' }, { files, original: { ...files } }))
      read('one', 'a.md')
      if (raw) switchMode()
      edit(index)
    },
    { text, index, raw },
  )
  return page
}

const sourceText = (page) => page.evaluate(() => current().files[view.path])

test('Markdown tables center when they fit and scroll independently on narrow screens', async (t) => {
  const small = '| 项目 | 数量 |\n| --- | ---: |\n| 图书 | 3 |'
  const wide =
    '| 名称 | 说明 | 状态 |\n| --- | --- | --- |\n| 文档 | 这是一段用来验证宽表格横向滚动的说明文字 | 已完成 |'
  const page = await openEditor(t, small + '\n\n' + wide, 0)
  await page.getByText('完成', { exact: true }).click()
  const article = page.locator('article')
  const tables = article.locator('table')
  for (const width of [320, 390, 768]) {
    await page.setViewportSize({ width, height: 844 })
    const row = await tables.first().locator('thead').boundingBox()
    assert.ok(row.x > 0 && Math.abs(2 * row.x + row.width - width) < 2)
    assert.ok(await article.evaluate((el) => el.scrollWidth === el.clientWidth))
    const overflow = await tables.last().evaluate((el) => {
      el.scrollLeft = el.scrollWidth
      const end = el.scrollLeft
      el.scrollLeft = 0
      return end
    })
    assert.equal(overflow > 0, width < 768)
  }
})

test('Backspace removes the empty editable block left by deleting a paragraph', async (t) => {
  const page = await openEditor(t, '上段\r\n\r\n删\r\n\r\n下段\r\n', 1)
  await page.keyboard.press('End')
  await page.keyboard.press('Backspace')
  await page.keyboard.press('Backspace')
  assert.equal(await sourceText(page), '上段\r\n\r\n下段\r\n')
  assert.equal(await page.locator('article .block').count(), 2)
  await page.keyboard.insertText('末尾')
  assert.equal(await sourceText(page), '上段末尾\r\n\r\n下段\r\n')
})

test('Backspace and Delete join adjacent paragraphs while editing', async (t) => {
  const page = await openEditor(t, '甲\n\n乙\n\n丙', 1)
  await page.keyboard.press('Backspace')
  assert.equal(await sourceText(page), '甲乙\n\n丙')
  await page.keyboard.press('End')
  await page.keyboard.press('Delete')
  assert.equal(await sourceText(page), '甲乙丙')
  await page.keyboard.insertText('中')
  assert.equal(await sourceText(page), '甲乙中丙')
})

test('source Backspace removes one real newline at a time', async (t) => {
  const page = await openEditor(t, '甲\r\n\r\n乙', 0, true)
  await page.locator('article .block').last().focus()
  await page.keyboard.press('Home')
  await page.keyboard.press('Backspace')
  assert.equal(await sourceText(page), '甲\r\n乙')
  await page.keyboard.press('Backspace')
  assert.equal(await sourceText(page), '甲乙')
})

test('deleting the first empty paragraph keeps the next heading intact', async (t) => {
  const page = await openEditor(t, '删\n\n# 标题\n\n正文', 0)
  await page.keyboard.press('End')
  await page.keyboard.press('Backspace')
  await page.keyboard.press('Backspace')
  assert.equal(await sourceText(page), '# 标题\n\n正文')
  assert.equal(await page.locator('article .block').count(), 2)
})

test('source Delete removes consecutive blank lines without consuming adjacent text', async (t) => {
  const page = await openEditor(t, '甲\n\n\n乙', 0, true)
  await page.keyboard.press('End')
  for (const expected of ['甲\n\n乙', '甲\n乙', '甲乙']) {
    await page.keyboard.press('Delete')
    assert.equal(await sourceText(page), expected)
  }
})

test('beforeinput respects IME composition at paragraph boundaries', async (t) => {
  const page = await openEditor(t, '甲\n\n乙', 1)
  const backspace = (isComposing) =>
    page.evaluate(
      (isComposing) =>
        document.activeElement.dispatchEvent(
          new InputEvent('beforeinput', {
            bubbles: true,
            cancelable: true,
            inputType: 'deleteContentBackward',
            isComposing,
          }),
        ),
      isComposing,
    )
  assert.equal(await backspace(true), true)
  assert.equal(await sourceText(page), '甲\n\n乙')
  assert.equal(await backspace(false), false)
  assert.equal(await sourceText(page), '甲乙')
})

test('quote lines survive editing, Enter, Backspace and finish', async (t) => {
  const page = await androidPage(t)
  await page.addInitScript(() => {
    window.AndroidHost = {
      request(id) {
        window.receive(id, { value: {} })
      },
    }
  })
  await page.goto('https://lookmd.invalid/index.html')
  await page.evaluate(() => {
    const files = { 'test.md': '> 你好\n> 我很好', 'blank.md': '' }
    state.projects.push(project({ id: 'one', name: 'Test' }, { files, original: { ...files } }))
    read('one', 'test.md')
  })
  const lines = page.locator('article blockquote p')
  assert.deepEqual(await lines.allTextContents(), ['你好', '我很好'])
  await page.evaluate(() => edit(0))
  await page.keyboard.press('End')
  await page.keyboard.insertText('啊')
  await page.getByText('完成', { exact: true }).click()
  assert.equal(await page.evaluate(() => current().files[view.path]), '> 你好啊\n> 我很好')
  await page.evaluate(() => {
    read('one', 'blank.md')
    edit(0)
  })
  await page.keyboard.insertText('> 你好')
  await page.keyboard.press('Enter')
  assert.deepEqual(await lines.allTextContents(), ['你好', ''])
  await page.keyboard.press('Backspace')
  assert.deepEqual(await lines.allTextContents(), ['你好'])
  await page.keyboard.press('Enter')
  await page.keyboard.insertText('我很好')
  await page.getByText('完成', { exact: true }).click()
  assert.equal(await page.evaluate(() => current().files[view.path]), '> 你好\n> 我很好')
  assert.deepEqual(await lines.allTextContents(), ['你好', '我很好'])
})

test('GitHub identity stays on github.com and an empty clone can be retried', async (t) => {
  const page = await androidPage(t)
  await page.addInitScript(() => {
    window.attempts = []
    window.preflights = 0
    window.AndroidHost = {
      request(id, op) {
        const respond = (value) => window.receive(id, { value })
        if (op === 'destination')
          return respond({ id: 'test', name: 'book', internal: true, exists: true, emptyInternal: true })
        if (op === 'prepareClone') {
          window.preflights++
          return respond()
        }
        if (op === 'scan')
          return respond({
            files: window.attempts.length > 1 ? { 'book.md': 'Title' } : {},
            locked: [],
            readonly: false,
          })
        throw Error(op)
      },
    }
  })
  await page.goto('https://lookmd.invalid/index.html')
  await page.evaluate(() => {
    state.user = 'reader'
    window.GitEngine = {
      repository: (project) => ({
        clone: async () => {
          window.attempts.push(project.account)
          if (window.attempts.length === 1) throw Error('网络连接中断')
        },
      }),
    }
  })
  const button = (name) => page.getByRole('button', { name, exact: true }).click()
  await button('克隆仓库')
  await page.fill('#url', 'https://github.com.example.org/reader/book.git')
  assert.equal(await page.locator('#useGithub').isVisible(), false)
  await button('下一步')
  await page.getByText('访问账号 · 匿名访问').waitFor()
  await page.keyboard.press('Escape')
  await button('克隆仓库')
  await page.fill('#url', 'https://github.com/reader/book.git')
  assert.equal(await page.locator('#useGithub').isChecked(), true)
  await button('下一步')
  await page.getByText('访问账号 · reader').waitFor()
  await page.getByRole('button', { name: /应用内部/ }).click()
  await button('重试克隆')
  await page.getByText('网络连接中断').waitFor()
  await button('重试克隆')
  await page.getByText('book.md', { exact: true }).waitFor()
  assert.deepEqual(await page.evaluate(() => window.attempts), ['reader', 'reader'])
  assert.equal(await page.evaluate(() => window.preflights), 2)
})
