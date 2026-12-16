package dev.lookmd.storage

import java.io.FileNotFoundException
import java.nio.file.FileAlreadyExistsException

data class Entry(
    val name: String,
    val directory: Boolean,
    val size: Long = 0,
    val modified: Long = 0,
    val writable: Boolean = true,
    val executable: Boolean = false,
)

interface Workspace {
    fun stat(path: String): Entry?
    fun list(path: String): List<Entry>
    fun create(path: String, directory: Boolean)
    fun read(path: String): ByteArray
    fun write(path: String, bytes: ByteArray)
    fun move(from: String, to: String)
    fun delete(path: String)

    fun requireEntry(path: String) = stat(path) ?: throw FileNotFoundException(path)
    fun requireMissing(path: String) {
        if (stat(path) != null) throw FileAlreadyExistsException(path)
    }
}

fun String.parent() = substringBeforeLast('/', "")
fun String.leaf() = substringAfterLast('/')
fun String.child(name: String) = if (isEmpty()) name else "$this/$name"

/** Returns the external version on conflict. A retry after a successful write is idempotent. */
fun Workspace.saveMarkdown(path: String, original: String, text: String): String? {
    val current = read(checked(path)).markdown()
    if (current == text) return null
    if (current != original) return current
    check(requireEntry(path).writable) { "文件只读，无法写入" }
    write(path, text.toByteArray())
    return null
}

// A missing file and an existing zero-byte file are distinct preview states.
fun Workspace.restoreFile(path: String, original: ByteArray?, data: ByteArray) {
    val entry = stat(checked(path))
    val changed = "文件在预览后已更改，请重新查看差异"
    if (original == null) {
        check(entry == null) { changed }
        var parent = ""
        for (part in path.split('/').dropLast(1)) {
            parent = parent.child(part)
            if (stat(parent) == null) create(parent, true)
            check(requireEntry(parent).directory) { "上级目录已被同名文件占用" }
        }
        create(path, false)
    } else {
        check(entry != null && !entry.directory) { changed }
        check(entry.writable) { "文件只读，无法恢复" }
        check(read(path).contentEquals(original)) { changed }
    }
    write(path, data)
}

fun checked(path: String, git: Boolean = false, allowRoot: Boolean = false): String {
    if (allowRoot && path.isEmpty()) return path
    path.split('/').forEachIndexed { index, name ->
        require(name.isNotBlank() && name != "." && name != ".." && '\\' !in name && '\u0000' !in name) {
            "无效路径"
        }
        if (name.trimEnd('.', ' ').equals(".git", true)) {
            require(git && index == 0 && name == ".git") { "禁止访问 Git 内部目录" }
        }
    }
    return path
}

fun ByteArray.markdown(): String = try {
    decodeToString(throwOnInvalidSequence = true).also { require('\u0000' !in it) }
} catch (_: Exception) {
    error("文件不是 UTF-8 文本，已停止编辑")
}
