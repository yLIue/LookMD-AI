package dev.lookmd.network

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import org.json.JSONObject
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

class Credentials(context: Context) {
    private val prefs = context.getSharedPreferences("credentials", Context.MODE_PRIVATE)
    private val key by lazy {
        val alias = "lookmd.git"
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        store.getKey(alias, null) as? SecretKey ?: KeyGenerator.getInstance("AES", "AndroidKeyStore").run {
            init(KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes("GCM").setEncryptionPaddings("NoPadding").build())
            generateKey()
        }
    }

    internal fun put(scope: String, token: Token) {
        if (token.access.isEmpty()) {
            check(prefs.edit().remove(scope).commit()) { "清除凭据失败" }
            return
        }
        // Plain access tokens keep the original format. Write each rotating pair atomically.
        val prefix = if (token.refresh == null) "" else "v2:"
        val secret = if (token.refresh == null) token.access else JSONObject()
            .put("access", token.access).put("refresh", token.refresh).put("expiresAt", token.expiresAt).toString()
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key)
        cipher.updateAAD((prefix + scope).toByteArray())
        val data = cipher.iv + cipher.doFinal(secret.toByteArray())
        check(prefs.edit().putString(scope, prefix + Base64.encodeToString(data, Base64.NO_WRAP)).commit()) {
            "保存凭据失败，请检查存储空间"
        }
    }

    internal fun get(scope: String): Token? {
        val stored = prefs.getString(scope, null) ?: return null
        val prefix = if (stored.startsWith("v2:")) "v2:" else ""
        val data = Base64.decode(stored.removePrefix(prefix), Base64.DEFAULT)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, data, 0, 12))
        cipher.updateAAD((prefix + scope).toByteArray())
        val secret = cipher.doFinal(data, 12, data.size - 12).decodeToString()
        if (prefix.isEmpty()) return Token(secret)
        val pair = JSONObject(secret)
        return Token(pair.getString("access"), pair.getString("refresh"), pair.getLong("expiresAt"))
    }
}
