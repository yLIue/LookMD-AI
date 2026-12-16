package dev.lookmd.host

import android.content.res.AssetManager
import android.webkit.MimeTypeMap
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import dev.lookmd.storage.Projects
import dev.lookmd.storage.checked

class LocalContent(private val assets: AssetManager, private val projects: Projects) : WebViewClient() {
    companion object { const val HOME = "https://lookmd.invalid/index.html" }

    override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = true

    override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse {
        val uri = request.url
        return try {
            require(uri.scheme == "https" && uri.authority == "lookmd.invalid")
            val path = checked(uri.path!!.removePrefix("/"))
            val ext = path.substringAfterLast('.').lowercase()
            val mime = when (ext) {
                "js" -> "application/javascript"
                "css" -> "text/css"
                "html" -> "text/html"
                "svg" -> "image/svg+xml"
                else -> MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext) ?: error("未知格式")
            }
            val stream = if (path.startsWith("media/")) {
                require(!request.isForMainFrame && mime.startsWith("image/"))
                val id = path.split('/')[1]
                projects.workspace(id).read(checked(path.substringAfter("media/$id/"))).inputStream()
            } else assets.open(path)
            WebResourceResponse(mime, if (mime.startsWith("image/")) null else "UTF-8", stream).apply {
                responseHeaders = mapOf("Cache-Control" to "no-store", "X-Content-Type-Options" to "nosniff")
            }
        } catch (_: Exception) {
            WebResourceResponse("text/plain", "UTF-8", 404, "Missing", emptyMap(), null)
        }
    }
}
