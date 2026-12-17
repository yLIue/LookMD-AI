package dev.lookmd.network

import android.util.Base64
import dev.lookmd.BuildConfig
import org.json.JSONArray
import org.json.JSONObject
import java.net.URI
import java.net.URLEncoder
import javax.net.ssl.HttpsURLConnection

class Remote(credentials: Credentials) {
    private val client = BuildConfig.GITHUB_CLIENT_ID
    private var deviceCode = ""
    private val session = GitHubSession(credentials::get, credentials::put, ::refresh)

    private fun tokenFrom(data: JSONObject): Token {
        val access = data.optString("access_token")
        check(access.isNotBlank()) { "GitHub 授权失败，请重新登录" }
        val refresh = data.optString("refresh_token").takeIf { it.isNotBlank() }
        val lifetime = data.optLong("expires_in")
        if (refresh == null && lifetime == 0L) return Token(access)
        check(refresh != null && lifetime > 0) { "GitHub 授权信息不完整，请重新登录" }
        return Token(access, refresh, System.currentTimeMillis() / 1000 + lifetime)
    }

    private fun refresh(secret: String): Token {
        val body = "client_id=$client&grant_type=refresh_token&refresh_token=" + URLEncoder.encode(secret, "UTF-8")
        val data = JSONObject(github("/login/oauth/access_token", body))
        return when (data.optString("error")) {
            "" -> tokenFrom(data)
            "bad_refresh_token", "invalid_grant" -> error("GitHub 授权已失效，请在设置里重新登录")
            else -> error("GitHub 续期失败，请稍后重试")
        }
    }

    private fun https(url: String): HttpsURLConnection {
        val uri = URI(url)
        require(uri.scheme == "https" && uri.host != null && uri.userInfo == null && uri.fragment == null)
        return (uri.toURL().openConnection() as HttpsURLConnection).apply {
            instanceFollowRedirects = false
            connectTimeout = 15000
            readTimeout = 60000
            setRequestProperty("User-Agent", "LookMD-Android")
        }
    }

    private fun github(path: String, form: String? = null, token: String? = null): String {
        val connection = https("https://" + (if (form == null) "api.github.com" else "github.com") + path)
        try {
            connection.setRequestProperty("Accept", "application/json")
            if (token != null) connection.setRequestProperty("Authorization", "Bearer $token")
            if (form != null) {
                connection.doOutput = true
                connection.setRequestProperty("Content-Type", "application/x-www-form-urlencoded")
                connection.outputStream.use { it.write(form.toByteArray()) }
            }
            val status = connection.responseCode
            if (status == 401) throw Unauthorized("GitHub 认证失败（401），请重新登录")
            check(status in 200..299) { "GitHub 请求失败（$status），请检查网络或重新登录" }
            return connection.inputStream.bufferedReader().use { it.readText() }
        } finally {
            connection.disconnect()
        }
    }

    private fun scope(url: String, account: String): String {
        val uri = URI(url)
        require(uri.scheme == "https" && uri.host != null && uri.userInfo == null && uri.fragment == null)
        require(account.none { it == ':' || it.isISOControl() })
        return "${uri.host.lowercase()}:${if (uri.port == -1) 443 else uri.port}/$account"
    }

    private fun git(args: JSONObject): JSONObject {
        val url = args.getString("url")
        val uri = URI(url)
        val service = when {
            uri.path.endsWith("/info/refs") -> uri.query?.removePrefix("service=")
            uri.query == null -> uri.path.substringAfterLast('/')
            else -> null
        }
        require(service == "git-upload-pack" || service == "git-receive-pack")
        val method = args.getString("method")
        val request = GitRequest(requireNotNull(uri.host), service, method)
        val account = args.optString("account")
        fun send(secret: String?) = request.execute {
            transfer(url, service, method, args, secret)
        }
        if (account.isEmpty()) return send(null)
        // Never replay a receive-pack POST, even after an authentication failure.
        return session.request(scope(url, account), method == "GET" || service == "git-upload-pack", ::send)
    }

    private fun transfer(url: String, service: String, method: String, args: JSONObject, secret: String?): JSONObject {
        val account = args.optString("account")
        val connection = https(url)
        try {
            if (secret != null) {
                val auth = Base64.encodeToString("$account:$secret".toByteArray(), Base64.NO_WRAP)
                connection.setRequestProperty("Authorization", "Basic $auth")
            }
            if (method == "POST") {
                connection.doOutput = true
                connection.setRequestProperty("Content-Type", "application/x-$service-request")
                connection.setRequestProperty("Accept", "application/x-$service-result")
                val body = Base64.decode(args.getString("body"), Base64.DEFAULT)
                connection.setFixedLengthStreamingMode(body.size)
                connection.outputStream.use { it.write(body) }
            }
            val status = connection.responseCode
            when (status) {
                401 -> throw Unauthorized("Git 认证失败（401），请重新登录或检查访问令牌")
                403 -> error("Git 服务拒绝访问（403），请检查仓库权限、组织授权或请求限制")
                404 -> error("仓库不存在或当前账号无权访问（404）")
            }
            check(status == 200) { "Git 服务返回 $status，请检查仓库地址和访问权限" }
            val contentType = connection.contentType
            val bytes = connection.inputStream.use { it.readBytes() }
            return JSONObject().put("body", Base64.encodeToString(bytes, Base64.NO_WRAP))
                .put("type", contentType)
        } finally {
            connection.disconnect()
        }
    }

    fun handle(op: String, args: JSONObject): Any {
        val account = args.optString("account")
        return when (op) {
            "http" -> git(args)
            "credential" -> session.store(scope(args.getString("url"), account), Token(args.getString("token")))
            "login" -> {
                check(client.isNotEmpty()) { "尚未配置 GitHub OAuth Client ID，可通过 HTTPS 地址和访问令牌克隆。" }
                val code = JSONObject(github("/login/device/code", "client_id=$client&scope=repo%20offline_access"))
                deviceCode = code.getString("device_code")
                JSONObject().put("code", code.getString("user_code")).put("interval", code.optInt("interval", 5))
            }
            "poll" -> {
                val body = "client_id=$client&device_code=${URLEncoder.encode(deviceCode, "UTF-8")}" +
                    "&grant_type=urn:ietf:params:oauth:grant-type:device_code"
                val data = JSONObject(github("/login/oauth/access_token", body))
                when (data.optString("error")) {
                    "authorization_pending", "slow_down" -> data.getString("error")
                    "" -> {
                        val token = tokenFrom(data)
                        val login = JSONObject(github("/user", token = token.access)).getString("login")
                        session.store(scope("https://github.com", login), token)
                        deviceCode = ""
                        login
                    }
                    else -> error("授权已取消或过期，请重试")
                }
            }
            "repos" -> {
                val page = args.optInt("page", 1)
                val data = session.request(scope("https://github.com", account), retryOn401 = true) { token ->
                    JSONArray(github("/user/repos?sort=updated&per_page=50&page=$page", token = token))
                }
                JSONArray().apply {
                    for (i in 0 until data.length()) {
                        val repo = data.getJSONObject(i)
                        put(JSONObject().put("url", repo.getString("clone_url"))
                            .put("name", repo.getString("full_name")).put("private", repo.getBoolean("private"))
                            .put("push", repo.optJSONObject("permissions")?.optBoolean("push") == true))
                    }
                }
            }
            else -> error("未知网络操作")
        }
    }
}
