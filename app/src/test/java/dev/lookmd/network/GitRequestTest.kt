package dev.lookmd.network

import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.IOException
import java.net.UnknownHostException
import javax.net.ssl.SSLHandshakeException
import javax.net.ssl.SSLPeerUnverifiedException

class GitRequestTest {
    private val read = GitRequest("github.com", "git-upload-pack", "GET")

    @Test fun disconnectedReadCanRecoverOnce() {
        var calls = 0
        val value = read.execute({}) {
            if (++calls == 1) throw SSLHandshakeException("connection closed")
            "ok"
        }
        assertEquals("ok", value)
        assertEquals(2, calls)
    }

    @Test fun unresolvedHostIsReportedWithStageAndNoToken() {
        var calls = 0
        val error = assertThrows(IOException::class.java) {
            read.execute({}) {
                calls++
                throw UnknownHostException("private-data")
            }
        }
        assertEquals(2, calls)
        val message = error.message.orEmpty()
        assertTrue("读取远端分支" in message && "无法解析域名" in message && "github.com" in message)
        assertTrue("private-data" !in message)
    }

    @Test fun failedPushIsNeverReplayed() {
        val push = GitRequest("github.com", "git-receive-pack", "POST")
        val error = assertThrows(IOException::class.java) {
            push.execute({ error("unexpected retry") }) { throw IOException("connection closed") }
        }
        assertTrue("推送结果未知" in error.message.orEmpty())
    }

    @Test fun authAndCertificateFailuresAreNotRetried() {
        assertThrows(IllegalStateException::class.java) {
            read.execute({ throw AssertionError("unexpected retry") }) { error("401") }
        }
        val failure = assertThrows(IOException::class.java) {
            read.execute({ error("unexpected retry") }) { throw SSLPeerUnverifiedException("bad cert") }
        }
        assertTrue("证书验证失败" in failure.message.orEmpty())
    }
}
