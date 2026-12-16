package dev.lookmd

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.View
import android.view.ViewConfiguration
import android.view.WindowInsets
import android.webkit.WebView
import android.widget.FrameLayout
import android.window.OnBackInvokedDispatcher
import dev.lookmd.host.Bridge
import dev.lookmd.host.LocalContent
import dev.lookmd.network.Credentials
import dev.lookmd.network.Remote
import dev.lookmd.storage.FileOperations
import dev.lookmd.storage.Projects

@Suppress("DEPRECATION", "OVERRIDE_DEPRECATION")
class MainActivity : Activity() {
    private lateinit var web: WebView
    private lateinit var bridge: Bridge
    private val projects by lazy { Projects(applicationContext) }
    private var pickerTicket: Int? = null

    @Suppress("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        web = WebView(this)
        bridge = Bridge(web, FileOperations(projects), Remote(Credentials(this)), ::pick) { url ->
            val uri = Uri.parse(url)
            require(uri.scheme in listOf("https", "http") && uri.host != null && uri.userInfo == null)
            startActivity(Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE))
        }
        web.apply {
            setBackgroundColor(Color.rgb(247, 248, 252))
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            webViewClient = LocalContent(assets, projects)
            addJavascriptInterface(bridge, "AndroidHost")
        }
        val container = FrameLayout(this).apply {
            setBackgroundColor(Color.rgb(247, 248, 252))
            addView(web)
        }
        window.decorView.systemUiVisibility = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR or View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR
        if (Build.VERSION.SDK_INT >= 30) {
            window.setDecorFitsSystemWindows(false)
            container.setOnApplyWindowInsetsListener { v, insets ->
                val bounds = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.ime() or WindowInsets.Type.displayCutout())
                v.setPadding(bounds.left, bounds.top, bounds.right, bounds.bottom)
                WindowInsets.CONSUMED
            }
        }
        if (Build.VERSION.SDK_INT >= 33) {
            onBackInvokedDispatcher.registerOnBackInvokedCallback(
                OnBackInvokedDispatcher.PRIORITY_DEFAULT, ::navigateBack
            )
        }
        setContentView(container)
        val config = ViewConfiguration.get(this)
        val density = resources.displayMetrics.density
        web.loadUrl(LocalContent.HOME + "?double=${ViewConfiguration.getDoubleTapTimeout()}" +
            "&hold=${ViewConfiguration.getLongPressTimeout()}&slop=${config.scaledTouchSlop / density}" +
            "&radius=${config.scaledDoubleTapSlop / density}")
    }

    // Only the legacy callback for API 28–32. Newer devices use the platform dispatcher above.
    @SuppressLint("GestureBackNavigation")
    override fun onBackPressed() = navigateBack()

    private fun navigateBack() {
        web.evaluateJavascript("window.androidBack?.()") { if (it != "true") moveTaskToBack(true) }
    }

    override fun onResume() {
        super.onResume()
        web.evaluateJavascript("window.onForeground?.()", null)
    }

    override fun onPause() {
        web.evaluateJavascript("window.onBackground?.()", null)
        super.onPause()
    }

    private fun pick(ticket: Int) {
        pickerTicket = ticket
        startActivityForResult(Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).apply {
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION or
                Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION or Intent.FLAG_GRANT_PREFIX_URI_PERMISSION)
        }, 1)
    }

    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        val ticket = pickerTicket ?: return
        pickerTicket = null
        bridge.run(ticket) {
            val uri = data?.data
            if (resultCode != RESULT_OK || uri == null) error("已取消选择")
            check(data.flags and Intent.FLAG_GRANT_READ_URI_PERMISSION != 0) { "未取得读取权限" }
            if (data.flags and Intent.FLAG_GRANT_WRITE_URI_PERMISSION != 0) {
                contentResolver.takePersistableUriPermission(
                    uri, Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                )
            } else {
                contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            projects.open(uri)
        }
    }

    override fun onDestroy() {
        bridge.close()
        web.removeJavascriptInterface("AndroidHost")
        web.destroy()
        super.onDestroy()
    }
}
