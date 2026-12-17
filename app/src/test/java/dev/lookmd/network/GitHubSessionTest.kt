package dev.lookmd.network

import org.junit.Assert.assertEquals
import org.junit.Assert.assertSame
import org.junit.Assert.assertThrows
import org.junit.Test
import java.io.IOException

class GitHubSessionTest {
    private val key = "github.com:443/alice"
    private var now = 0L
    private val stored = mutableMapOf(key to Token("access0", "refresh0", 28800))
    private val exchanges = mutableListOf<String>()

    private fun session(exchange: (String) -> Token = { refresh ->
        exchanges.add(refresh)
        Token("access${exchanges.size}", "refresh${exchanges.size}", now + 28800)
    }) = GitHubSession(stored::get, { k, token -> stored[k] = token }, exchange) { now }

    @Test fun dailyUseRotatesBothTokensAcrossRestarts() {
        assertEquals("access0", session().request(key, true) { it })
        repeat(3) { day ->
            now += 86400
            val expected = "access${day + 1}"
            session().request(key, true) {
                assertEquals(expected, it)
                assertEquals(expected, stored[key]?.access)
            }
            assertEquals(expected, session().request(key, true) { it })
        }
        assertEquals(listOf("refresh0", "refresh1", "refresh2"), exchanges)
    }

    @Test fun refreshBeforePushButNeverReplayIt() {
        now = 28800 - 300
        val calls = mutableListOf<String>()
        repeat(2) {
            assertThrows(Unauthorized::class.java) {
                session().request(key, false) { access ->
                    calls.add(access)
                    throw Unauthorized("401")
                }
            }
        }
        assertEquals(listOf("access1", "access1"), calls)
        assertEquals(listOf("refresh0"), exchanges)
    }

    @Test fun earlyRejectionAllowsOneReadRetryOnly() {
        val calls = mutableListOf<String>()
        assertThrows(Unauthorized::class.java) {
            session().request(key, true) {
                calls.add(it)
                throw Unauthorized("401")
            }
        }
        assertEquals(listOf("access0", "access1"), calls)
        assertEquals(listOf("refresh0"), exchanges)
    }

    @Test fun failedExchangePreservesPairAndSkipsRequest() {
        now = 86400
        val before = stored[key]
        assertThrows(IOException::class.java) {
            session { throw IOException("offline") }.request(key, true) { error("unexpected request") }
        }
        assertSame(before, stored[key])
        assertThrows(IllegalStateException::class.java) {
            session { Token("incomplete") }.request(key, true) { throw AssertionError() }
        }
        assertSame(before, stored[key])
    }

    @Test fun legacyAndManualTokensNeverTriggerRefresh() {
        now = 86400
        session().store(key, Token("manual"))
        assertEquals("manual", session().request(key, true) { it })
        assertThrows(Unauthorized::class.java) {
            session().request(key, true) { throw Unauthorized("401") }
        }
        assertEquals(0, exchanges.size)
    }

    @Test fun logoutDuringReadCannotRestoreOldCredentials() {
        assertThrows(IllegalStateException::class.java) {
            session().request(key, true) {
                stored.remove(key)
                throw Unauthorized("401")
            }
        }
        assertEquals(0, exchanges.size)
    }
}
