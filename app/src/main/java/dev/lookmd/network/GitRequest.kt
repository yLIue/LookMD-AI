package dev.lookmd.network

import java.io.EOFException
import java.io.IOException
import java.net.ConnectException
import java.net.SocketException
import java.net.SocketTimeoutException
import java.net.UnknownHostException
import java.security.cert.CertificateException
import javax.net.ssl.SSLException
import javax.net.ssl.SSLPeerUnverifiedException

/** A failed receive-pack may already have updated the remote. Never replay a push. */
internal class GitRequest(
    private val host: String,
    private val service: String,
    private val method: String,
) {
    private val fetching = service == "git-upload-pack"
    private val stage = when {
        method == "GET" -> "读取远端分支"
        fetching -> "下载仓库数据"
        else -> "推送提交"
    }

    fun <T> execute(pause: () -> Unit = { Thread.sleep(800) }, request: () -> T): T {
        var retried = false
        while (true) {
            try {
                return request()
            } catch (error: IOException) {
                val certificate = error is SSLPeerUnverifiedException ||
                    generateSequence<Throwable>(error) { it.cause }.any { it is CertificateException }
                val closed = error is EOFException || error.message?.contains("connection closed", true) == true
                val transient = error is UnknownHostException || error is SocketTimeoutException ||
                    error is SocketException || closed
                if (fetching && !retried && transient && !certificate) {
                    retried = true
                    pause()
                    continue
                }
                val reason = when {
                    certificate -> "服务器证书验证失败"
                    error is UnknownHostException -> "无法解析域名"
                    error is SocketTimeoutException -> "网络连接超时"
                    error is ConnectException -> "无法连接服务器"
                    closed || error is SocketException -> "网络连接中断"
                    error is SSLException -> "HTTPS 握手失败"
                    else -> "网络请求失败"
                }
                val hint = when {
                    !fetching && method == "POST" -> "推送结果未知，请先核对远端提交。"
                    certificate -> "请核对服务器证书和设备时间。"
                    else -> "请检查网络或切换网络后重试。"
                }
                throw IOException("$stage 时$reason（$host）。$hint", error)
            }
        }
    }
}
