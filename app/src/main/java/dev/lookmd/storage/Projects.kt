package dev.lookmd.storage

import android.content.Context
import android.net.Uri
import android.provider.DocumentsContract
import org.json.JSONObject
import java.io.File
import java.util.UUID

class Projects(context: Context) {
    private val registry = context.getSharedPreferences("roots", Context.MODE_PRIVATE)
    private val resolver = context.contentResolver
    private val internal = File(context.filesDir, "repositories").apply { mkdirs() }

    private fun tree(uri: Uri): TreeWorkspace {
        val grant = resolver.persistedUriPermissions.find {
            it.uri.authority == uri.authority &&
                DocumentsContract.getTreeDocumentId(it.uri) == DocumentsContract.getTreeDocumentId(uri)
        }
        check(grant?.isReadPermission == true) { "目录权限已失效，请重新选择原目录" }
        return TreeWorkspace(resolver, uri, grant!!.isWritePermission)
    }

    private fun register(location: String, name: String): JSONObject {
        // A cloned child can later be authorised directly, under another tree grant.
        val old = registry.all.entries.firstOrNull {
            val previous = it.value as String
            previous == location || (previous.startsWith("content:") && location.startsWith("content:") &&
                sameDocument(Uri.parse(previous), Uri.parse(location)))
        }
        val id = old?.key ?: UUID.randomUUID().toString()
        check(registry.edit().putString(id, location).commit())
        return JSONObject().put("id", id).put("name", name).put("internal", !location.startsWith("content:"))
    }

    private fun sameDocument(a: Uri, b: Uri) = a.authority == b.authority &&
        DocumentsContract.getDocumentId(a) == DocumentsContract.getDocumentId(b)

    fun open(uri: Uri): JSONObject {
        val root = DocumentsContract.buildDocumentUriUsingTree(uri, DocumentsContract.getTreeDocumentId(uri))
        val name = tree(root).requireEntry("").name
        require(!name.equals(".git", true)) { "不能将 Git 内部目录作为项目" }
        return register(root.toString(), name)
    }

    fun workspace(id: String): Workspace {
        val location = registry.getString(id, null) ?: error("请重新关联目录")
        return if (location.startsWith("content:")) tree(Uri.parse(location))
        else InternalWorkspace(internal, location)
    }

    fun destination(parentId: String, name: String, create: Boolean): JSONObject {
        require('/' !in checked(name))
        val parent = if (parentId.isEmpty()) InternalWorkspace(internal) else workspace(parentId)
        val found = parent.stat(name)
        if (found == null && !create) return JSONObject().put("exists", false)
        if (create) parent.create(name, true)
        else check(found?.directory == true) { "已有同名文件，请改名" }
        val location = if (parent is TreeWorkspace) parent.document(name).toString() else name
        return register(location, name).put("exists", found != null)
            .put("emptyInternal", found != null && parent is InternalWorkspace && parent.list(name).isEmpty())
    }

    fun remove(id: String) {
        workspace(id).delete("")
        registry.edit().remove(id).apply()
    }
}
