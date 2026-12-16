package dev.lookmd.host

import android.webkit.JavascriptInterface
import android.webkit.WebView
import dev.lookmd.network.Remote
import dev.lookmd.storage.FileOperations
import org.json.JSONObject
import java.util.concurrent.Executors

/** Serialise project mutations, leaving the UI and the WebView bridge thread free. */
class Bridge(
    private val web: WebView,
    private val files: FileOperations,
    private val remote: Remote,
    private val pick: (Int) -> Unit,
    private val browse: (String) -> Unit,
) {
    private val worker = Executors.newSingleThreadExecutor()

    @JavascriptInterface
    fun request(ticket: Int, op: String, json: String) {
        if (op == "pick") {
            web.post { pick(ticket) }
            return
        }
        run(ticket) {
            val args = JSONObject(json)
            when (op) {
                "browse" -> browse(args.getString("url"))
                "http", "credential", "login", "poll", "repos" -> remote.handle(op, args)
                else -> files.handle(op, args)
            }
        }
    }

    fun run(ticket: Int, block: () -> Any) {
        worker.execute {
            val result = JSONObject()
            try {
                val value = block()
                if (value != Unit) result.put("value", value)
            } catch (e: Exception) {
                val message = when (e) {
                    is SecurityException -> "授权失效，请重新选择原目录"
                    is java.net.UnknownHostException -> "无法连接服务器，请检查网络"
                    is java.io.FileNotFoundException -> "文件不存在或授权已失效"
                    else -> e.message ?: "操作失败，请检查目录权限"
                }
                result.put("error", message)
            }
            val payload = JSONObject.quote(result.toString())
            web.post {
                if (!worker.isShutdown) web.evaluateJavascript("window.receive($ticket,JSON.parse($payload))", null)
            }
        }
    }

    fun close() = worker.shutdown()
}
