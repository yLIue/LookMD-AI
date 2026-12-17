package dev.lookmd.network

internal class Token(val access: String, val refresh: String? = null, val expiresAt: Long = Long.MAX_VALUE)

internal class Unauthorized(message: String) : IllegalStateException(message)

/** Keep rotating token pairs in native storage. Only the access token reaches a request. */
internal class GitHubSession(
    private val load: (String) -> Token?,
    private val save: (String, Token) -> Unit,
    private val exchange: (String) -> Token,
    private val now: () -> Long = { System.currentTimeMillis() / 1000 },
) {
    // Activity recreation can briefly leave two bridge workers alive.
    private companion object {
        val lock = Any()
        const val EARLY_REFRESH_SECONDS = 300L
    }

    fun store(key: String, token: Token) = synchronized(lock) { save(key, token) }

    private fun renew(key: String, refresh: String): Token {
        val next = exchange(refresh)
        check(!next.refresh.isNullOrEmpty() && next.access.isNotEmpty()) { "GitHub 授权信息不完整，请重新登录" }
        save(key, next)
        return next
    }

    fun <T> request(key: String, retryOn401: Boolean, send: (String) -> T): T {
        val original = synchronized(lock) { load(key) } ?: error("请重新授权或设置令牌")
        val refresh = original.refresh ?: return send(original.access)
        fun updated(): Token = synchronized(lock) {
            val current = load(key) ?: error("请重新登录")
            if (current.refresh == refresh) renew(key, refresh) else current
        }
        if (original.expiresAt <= now() + EARLY_REFRESH_SECONDS) return send(updated().access)
        return try {
            send(original.access)
        } catch (error: Unauthorized) {
            if (!retryOn401) throw error
            send(updated().access)
        }
    }
}
