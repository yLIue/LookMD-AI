package dev.lookmd.storage

import android.content.ContentResolver
import android.database.Cursor
import android.net.Uri
import android.provider.DocumentsContract as Documents
import android.provider.DocumentsContract.Document as Doc
import java.io.FileNotFoundException

/** Document IDs are opaque. Never derive a filesystem path from a tree URI. */
class TreeWorkspace(
    private val resolver: ContentResolver,
    private val root: Uri,
    private val writeGrant: Boolean,
) : Workspace {
    private data class Node(val uri: Uri, val entry: Entry)
    private val columns = arrayOf(Doc.COLUMN_DOCUMENT_ID, Doc.COLUMN_DISPLAY_NAME,
        Doc.COLUMN_MIME_TYPE, Doc.COLUMN_SIZE, Doc.COLUMN_LAST_MODIFIED, Doc.COLUMN_FLAGS)

    private fun Cursor.node(): Node {
        val directory = getString(2) == Doc.MIME_TYPE_DIR
        val flag = if (directory) Doc.FLAG_DIR_SUPPORTS_CREATE else Doc.FLAG_SUPPORTS_WRITE
        val name = getString(1) ?: error("目录提供方未返回文件名")
        require('/' !in name && name != ".." && name != ".")
        return Node(Documents.buildDocumentUriUsingTree(root, getString(0)),
            Entry(name, directory, getLong(3), getLong(4), writeGrant && getInt(5) and flag != 0))
    }

    private fun info(uri: Uri) = resolver.query(uri, columns, null, null, null)?.use {
        if (it.moveToFirst()) it.node() else null
    } ?: throw FileNotFoundException("目录已移动或授权失效")

    private fun children(uri: Uri): List<Node> {
        val query = Documents.buildChildDocumentsUriUsingTree(root, Documents.getDocumentId(uri))
        return resolver.query(query, columns, null, null, null)?.use { cursor ->
            check(!cursor.extras.getBoolean(Documents.EXTRA_LOADING)) { "目录尚未加载完成，请重试" }
            buildList { while (cursor.moveToNext()) add(cursor.node()) }
        } ?: error("无法读取目录")
    }

    private fun resolve(path: String): Uri? {
        if (path.isEmpty()) return root
        var uri = root
        for (name in checked(path, git = true).split('/')) {
            val hits = children(uri).filter { it.entry.name == name }
            check(hits.size < 2) { "目录存在重名文件，无法安全写入" }
            uri = hits.firstOrNull()?.uri ?: return null
        }
        return uri
    }

    fun document(path: String) = resolve(path) ?: throw FileNotFoundException(path)
    override fun stat(path: String) = resolve(path)?.let { info(it).entry }
    override fun list(path: String) = children(document(path)).map { it.entry }

    override fun create(path: String, directory: Boolean) {
        requireMissing(path)
        val mime = when {
            directory -> Doc.MIME_TYPE_DIR
            path.endsWith(".md", true) -> "text/markdown"
            else -> "application/octet-stream"
        }
        val uri = Documents.createDocument(resolver, document(path.parent()), mime, path.leaf())
            ?: error("目录提供方不支持创建文件")
        if (info(uri).entry.name != path.leaf()) {
            Documents.deleteDocument(resolver, uri)
            error("目录提供方自动更名，已取消创建")
        }
    }

    override fun read(path: String) = resolver.openInputStream(document(path))?.use { it.readBytes() }
        ?: error("读取失败")

    override fun write(path: String, bytes: ByteArray) {
        resolver.openOutputStream(document(path), "wt")?.use { it.write(bytes) }
            ?: error("无法写入，请检查授权")
        check(read(path).contentEquals(bytes)) { "目录提供方写入校验失败" }
    }

    override fun move(from: String, to: String) {
        requireMissing(to)
        var uri = document(from)
        val cross = from.parent() != to.parent()
        val source = document(from.parent())
        val target = document(to.parent())
        if (cross) {
            requireMissing(to.parent().child(from.leaf()))
            uri = Documents.moveDocument(resolver, uri, source, target)
                ?: error("目录提供方不支持跨目录移动")
        }
        if (from.leaf() != to.leaf()) {
            try {
                val renamed = Documents.renameDocument(resolver, uri, to.leaf())
                    ?: error("目录提供方不支持重命名")
                check(info(renamed).entry.name == to.leaf()) { "目录提供方改变了文件名，请刷新" }
            } catch (failure: Exception) {
                if (cross) runCatching { Documents.moveDocument(resolver, uri, target, source) }
                throw failure
            }
        }
    }

    override fun delete(path: String) {
        check(Documents.deleteDocument(resolver, document(path))) { "目录提供方拒绝删除" }
    }
}
