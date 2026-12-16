package dev.lookmd.storage

import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.io.FileNotFoundException
import java.nio.file.FileAlreadyExistsException
import java.nio.file.NoSuchFileException
import java.util.UUID

class FileOperations(private val projects: Projects) {
    private val markdown = Regex(""".+\.(md|markdown|mdown)$""", RegexOption.IGNORE_CASE)

    fun handle(op: String, args: JSONObject): Any {
        if (op == "destination") return projects.destination(args.optString("parent"),
            args.getString("name"), args.optBoolean("create"))
        val id = args.getString("id")
        if (op == "removeRoot") return projects.remove(id)
        val root = projects.workspace(id)
        if (op == "prepareClone") {
            check(root.list("").isEmpty()) { "目标目录已有内容，请改名后克隆或直接打开" }
            return probe(root)
        }
        if (op == "scan") return scan(root)
        if (op == "probe") return probe(root)
        if (op == "fs") return gitFile(root, args)

        val path = checked(args.getString("path"))
        return when (op) {
            "create" -> root.create(path, args.optBoolean("directory"))
            "delete" -> root.delete(path)
            "restore" -> {
                val data = Base64.decode(args.getString("data"), Base64.DEFAULT)
                val original = if (args.isNull("original")) null
                    else Base64.decode(args.getString("original"), Base64.DEFAULT)
                if (markdown.matches(path)) {
                    data.markdown()
                    checkMarkdownSize(root, path, data.size.toLong())
                }
                root.restoreFile(path, original, data)
            }
            "move" -> {
                val target = checked(args.getString("to"))
                require(!target.startsWith("$path/"))
                root.requireMissing(target)
                root.move(path, target)
            }
            "save" -> {
                require(markdown.matches(path))
                val conflict = root.saveMarkdown(path, args.getString("original"), args.getString("text"))
                JSONObject().apply { if (conflict != null) put("conflict", conflict) }
            }
            else -> error("未知文件操作")
        }
    }

    private fun walkProject(root: Workspace, inspect: (String, Entry) -> Unit) {
        fun visit(parent: String) {
            for (entry in root.list(parent)) {
                val path = parent.child(entry.name)
                inspect(path, entry)
                if (entry.directory && !entry.name.equals(".git", true)) visit(path)
            }
        }
        visit("")
    }

    private fun checkMarkdownSize(root: Workspace, path: String, size: Long) {
        var total = size
        walkProject(root) { file, entry ->
            if (!entry.directory && file != path && markdown.matches(file)) total += entry.size
        }
        requireMarkdownSize(total)
    }

    private fun requireMarkdownSize(total: Long) {
        check(total <= 16L * 1024 * 1024) { "当前版本单项目 Markdown 总量上限为 16 MB" }
    }

    private fun scan(root: Workspace): JSONObject {
        val files = JSONObject()
        val locked = JSONArray()
        val result = JSONObject().put("files", files).put("locked", locked)
            .put("readonly", !root.requireEntry("").writable)
        var total = 0L
        walkProject(root) { path, entry ->
            if (entry.name.equals(".git", true)) {
                if (path == entry.name) result.put("git", true)
                return@walkProject
            }
            check(!files.has(path)) { "目录含有重名文件" }
            if (!entry.writable) locked.put(path)
            when {
                entry.directory -> files.put(path, JSONObject.NULL)
                markdown.matches(path) -> {
                    total += entry.size
                    requireMarkdownSize(total)
                    files.put(path, root.read(path).markdown())
                }
                else -> files.put(path, false)
            }
        }
        return result
    }

    // A provider that hides dot files or silently appends extensions is unsafe for Git.
    private fun probe(root: Workspace) {
        val existing = root.stat(".git") != null
        if (existing) {
            check(root.stat(".git/index.lock") == null && root.stat(".git/HEAD.lock") == null) {
                "仓库正被其他 Git 操作占用"
            }
        }
        val dir = if (existing) ".git" else ".lookmd-${UUID.randomUUID()}"
        val lock = "$dir/lookmd-${UUID.randomUUID()}.lock"
        val renamed = lock.removeSuffix(".lock")
        if (!existing) root.create(dir, true)
        try {
            root.create(lock, false)
            root.write(lock, "lookmd".toByteArray())
            root.move(lock, renamed)
            check(root.read(renamed).decodeToString() == "lookmd")
        } finally {
            if (root.stat(lock) != null) root.delete(lock)
            if (root.stat(renamed) != null) root.delete(renamed)
            if (!existing && root.list(dir).isEmpty()) root.delete(dir)
        }
    }

    private fun gitFile(root: Workspace, args: JSONObject): Any {
        val path = checked(args.getString("path"), git = true, allowRoot = true)
        val action = args.getString("action")
        if (path.isEmpty()) require(action in setOf("stat", "readdir"))
        try {
            return when (action) {
                "stat" -> root.requireEntry(path).let {
                    JSONObject().put("directory", it.directory).put("size", it.size)
                        .put("modified", it.modified).put("executable", it.executable)
                }
                "readdir" -> JSONArray(root.list(path).map { it.name })
                "read" -> Base64.encodeToString(root.read(path), Base64.NO_WRAP)
                "write" -> {
                    if (root.stat(path) == null) root.create(path, false)
                    root.write(path, Base64.decode(args.getString("data"), Base64.DEFAULT))
                }
                "mkdir" -> root.create(path, true)
                "unlink" -> {
                    check(!root.requireEntry(path).directory)
                    root.delete(path)
                }
                "rmdir" -> {
                    check(root.list(path).isEmpty())
                    root.delete(path)
                }
                "rename" -> root.move(path, checked(args.getString("to"), git = true))
                else -> error("不支持此 Git 文件操作")
            }
        } catch (_: FileNotFoundException) {
            error("ENOENT")
        } catch (_: NoSuchFileException) {
            error("ENOENT")
        } catch (_: FileAlreadyExistsException) {
            error("EEXIST")
        }
    }
}
