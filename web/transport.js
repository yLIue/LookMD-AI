import { Buffer } from 'buffer'

function relative(path) {
  const result = path.replace(/^\/+/, '').replace(/^\.\//, '')
  return result === '.' ? '' : result
}

export function workspace(id, call) {
  async function invoke(action, path, extra) {
    try {
      return await call('fs', { id, action, path: relative(path), ...extra })
    } catch (error) {
      error.code = error.message
      throw error
    }
  }
  const stat = async (path) => {
    const { directory, size, modified, executable } = await invoke('stat', path)
    return {
      size,
      mode: directory ? 0o40755 : executable ? 0o100755 : 0o100644,
      mtimeMs: modified,
      ctimeMs: modified,
      mtime: new Date(modified),
      ctime: new Date(modified),
      dev: 0,
      ino: 0,
      uid: 0,
      gid: 0,
      isFile: () => !directory,
      isDirectory: () => directory,
      isSymbolicLink: () => false,
    }
  }
  const unsupported = async () => {
    throw Error('当前存储不支持符号链接')
  }
  return {
    promises: {
      stat,
      lstat: stat,
      readFile: async (path, options) => {
        const bytes = Buffer.from(await invoke('read', path), 'base64')
        return options === 'utf8' || options?.encoding === 'utf8' ? bytes.toString() : bytes
      },
      writeFile: (path, bytes) => invoke('write', path, { data: Buffer.from(bytes).toString('base64') }),
      readdir: (path) => invoke('readdir', path),
      unlink: (path) => invoke('unlink', path),
      mkdir: (path) => invoke('mkdir', path),
      rmdir: (path) => invoke('rmdir', path),
      rename: (path, target) => invoke('rename', path, { to: relative(target) }),
      symlink: unsupported,
      readlink: unsupported,
    },
  }
}

export function transport(account, call) {
  return {
    async request({ url, method = 'GET', body }) {
      const chunks = []
      if (body) for await (const chunk of body) chunks.push(Buffer.from(chunk))
      const response = await call('http', {
        url,
        method,
        account,
        body: Buffer.concat(chunks).toString('base64'),
      })
      return {
        url,
        method,
        statusCode: 200,
        statusMessage: 'OK',
        headers: { 'content-type': response.type },
        body: [Buffer.from(response.body, 'base64')],
      }
    },
  }
}
