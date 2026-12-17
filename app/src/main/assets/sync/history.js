function historyOption(p, path) {
  return p.branch ? opt('clock', '文件历史', () => fileHistory(p, path), '查看提交并恢复单个文件') : ''
}

function versionInfo(entry, path) {
  const date = new Date(entry.timestamp * 1000).toLocaleString('zh-CN')
  const details = [entry.oid.slice(0, 7), entry.author, date]
  if (entry.filepath && entry.filepath !== path) details.push('原路径 ' + entry.filepath)
  return details.join(' · ')
}

function fileHistory(p, path, limit = 20) {
  task('读取文件历史', async () => {
    await drainSaves(p)
    const entries = await repo(p).history(path, limit + 1)
    function list() {
      // Drop the previous preview's handlers and their file buffers.
      closeSheet()
      const versions = entries
        .slice(0, limit)
        .map((entry) =>
          opt(
            'git-commit-horizontal',
            entry.message || '无提交说明',
            () => previewVersion(p, path, entry, list),
            versionInfo(entry, path),
          ),
        )
      show(
        '文件历史',
        '<p>' +
          esc(p.branch) +
          ' · ' +
          esc(path) +
          '</p>' +
          (versions.join('') || '<p>当前分支下，该路径还没有可恢复的提交。</p>') +
          (entries.length > limit
            ? btn('加载更早的提交', () => fileHistory(p, path, limit + 20), 'link')
            : '') +
          btn('关闭', closeSheet, 'link'),
      )
    }
    list()
  })
}

function previewVersion(p, path, entry, list) {
  task('计算差异', async () => {
    const preview = await repo(p).previewRestore(path, entry.oid, entry.filepath)
    let reason = ''
    if (preview.same) reason = '当前文件与此版本内容相同'
    else if (p.readonly || p.locked.includes(path)) reason = '文件只读，无法恢复'
    else if (p.matrix.some(([f, h, , s]) => f === path && h !== s)) reason = '请先处理该文件的暂存改动'
    else if (draftsFor(p).length) reason = '请先在项目菜单处理未保存草稿'

    const description = preview.missing
      ? '将在原路径重新创建文件。'
      : '将覆盖该文件的本地内容，未提交的修改会丢失。'
    const diff =
      preview.parts === null
        ? '<p>二进制文件或差异过大，无法显示文本预览。</p>'
        : preview.parts.length
          ? diffHtml(preview.parts)
          : ''
    closeSheet()
    show(
      '恢复预览',
      '<p>' +
        esc(path) +
        '</p><p><b>' +
        esc(entry.message) +
        '</b></p><p>' +
        esc(versionInfo(entry, path)) +
        '</p>' +
        '<p>当前文件 → 所选版本（' +
        preview.size +
        ' 字节）</p>' +
        diff +
        (reason
          ? '<p class="note">' + reason + '</p>' + btn('返回历史', list, 'link')
          : '<p class="note warning">' +
            description +
            '仅修改本地文件，不会提交或推送。</p>' +
            actions('确认恢复', () => restoreVersion(p, preview), true, '返回历史', list)),
    )
  })
}

async function restoreVersion(p, preview) {
  // A refresh rebuilds the Git page. Keep the user's pending commit form by path.
  const message = $('#message')?.value
  const files = changes(p)
  const selected = new Map(
    [...document.querySelectorAll('input[name=commit]')].map((c) => [files[+c.value], c.checked]),
  )
  await gitAction(p, '正在恢复文件', preview.restore, () => toast('已恢复到本地'))
  if ($('#message') && message !== undefined) {
    $('#message').value = message
    const updated = changes(p)
    for (const c of document.querySelectorAll('input[name=commit]'))
      c.checked = selected.get(updated[+c.value]) ?? false
  }
}
