package io.onechatapp.mobile

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.view.ViewGroup
import android.widget.FrameLayout
import androidx.activity.OnBackPressedCallback
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import com.getcapacitor.BridgeActivity
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import io.onechatapp.mobile.engine.LanSyncClient
import io.onechatapp.mobile.engine.NativeAppLinkManager
import io.onechatapp.mobile.engine.SecurityAndNotificationManager
import io.onechatapp.mobile.engine.ServiceWebViewPool
import io.onechatapp.mobile.engine.ShelfAndChooserManager
import org.json.JSONObject
import java.util.concurrent.ConcurrentHashMap
import kotlin.math.roundToInt

/**
 * Primary host Activity for OneChatApp Android (`io.onechatapp.mobile`).
 * Registers [OneChatEnginePlugin] before Capacitor initialization, mounts [ServiceWebViewPool]'s
 * native WebView stage cleanly above Capacitor's transparent UI WebView, tracks IME soft-keyboard
 * insets, handles back navigation across active chat WebViews, and ingests Android Share Sheet
 * `ACTION_SEND` / `ACTION_SEND_MULTIPLE` media directly into the Shared Media Shelf.
 */
class MainActivity : BridgeActivity() {

    lateinit var securityManager: SecurityAndNotificationManager
        private set

    lateinit var shelfManager: ShelfAndChooserManager
        private set

    lateinit var appLinkManager: NativeAppLinkManager
        private set

    lateinit var webViewPool: ServiceWebViewPool
        private set

    val lanSyncClient: LanSyncClient = LanSyncClient()

    @Volatile
    private var pluginInstance: OneChatEnginePlugin? = null

    private var lastReportedImeHeightPx: Int = -1

    @Volatile
    private var isAppInForeground: Boolean = true

    private val previousAuthStates = ConcurrentHashMap<String, Boolean>()

    override fun onCreate(savedInstanceState: Bundle?) {
        registerPlugin(OneChatEnginePlugin::class.java)
        super.onCreate(savedInstanceState)

        securityManager = SecurityAndNotificationManager(this)
        securityManager.applyStoredWindowSecurity(this)

        shelfManager = ShelfAndChooserManager(this) { itemsArray, armedId ->
            val payload = JSObject().apply {
                put("items", JSArray(itemsArray.toString()))
                put("armedItemId", armedId ?: JSONObject.NULL)
            }
            emitToPlugin("shelfUpdated", payload)
        }
        shelfManager.registerActivityLaunchers(this)

        appLinkManager = NativeAppLinkManager(this)

        webViewPool = ServiceWebViewPool(
            activity = this,
            shelfManager = shelfManager,
            appLinkManager = appLinkManager,
            onBadgeReported = { serviceId, direct, indirect ->
                val updatedMap = securityManager.updateBadge(serviceId, direct, indirect)
                if (updatedMap != null) {
                    val payload = JSObject().apply {
                        put("badges", JSObject.fromJSONObject(updatedMap))
                    }
                    emitToPlugin("badgesUpdated", payload)
                }
            },
            onNotificationReported = { serviceId, title, body ->
                val record = securityManager.recordNotification(serviceId, title, body)
                if (record != null) {
                    val recordJs = JSObject.fromJSONObject(record)
                    val payload = JSObject.fromJSONObject(record).apply {
                        put("notification", recordJs)
                        put("record", JSObject.fromJSONObject(record))
                    }
                    emitToPlugin("notificationNew", payload)
                }
            },
            onHibernationChanged = { hibernatedJson ->
                val payload = JSObject().apply {
                    put("hibernated", JSObject.fromJSONObject(hibernatedJson))
                }
                emitToPlugin("hibernationChanged", payload)
            },
            onAuthStateChanged = { serviceId, authenticated ->
                val prevAuth = previousAuthStates.put(serviceId, authenticated)
                val payload = JSObject().apply {
                    put("serviceId", serviceId)
                    put("authenticated", authenticated)
                }
                emitToPlugin("serviceAuthChanged", payload)
                if (
                    authenticated &&
                    prevAuth != true &&
                    (!isAppInForeground || appLinkManager.isRecentlyLinking())
                ) {
                    val serviceName = securityManager.getServiceName(serviceId)
                    appLinkManager.postAccountLinkedReturnNotification(serviceName, serviceId)
                }
            },
        )

        val initialConfig = securityManager.getConfig()
        webViewPool.syncServicesFromJson(initialConfig.optJSONArray("services"))
        webViewPool.setLockHidden(securityManager.isLocked())

        mountNativeServiceStage()
        installWindowInsetsObserver()
        installBackNavigationHandler()
        requestNotificationPermissionIfNeeded()

        shelfManager.ingestSharedIntent(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        if (::shelfManager.isInitialized) {
            shelfManager.ingestSharedIntent(intent)
        }
    }

    override fun onResume() {
        super.onResume()
        isAppInForeground = true
        if (::appLinkManager.isInitialized) {
            appLinkManager.cancelAccountLinkedReturnNotification()
        }
        if (::securityManager.isInitialized && ::webViewPool.isInitialized) {
            val nowLocked = securityManager.onAppForegrounded()
            webViewPool.setLockHidden(nowLocked)
        }
    }

    override fun onStop() {
        isAppInForeground = false
        if (::securityManager.isInitialized) {
            securityManager.onAppBackgrounded()
        }
        super.onStop()
    }

    override fun onTrimMemory(level: Int) {
        super.onTrimMemory(level)
        if (::webViewPool.isInitialized) {
            runOnUiThread {
                webViewPool.onTrimMemory(level)
            }
        }
    }

    override fun onDestroy() {
        if (::webViewPool.isInitialized) {
            webViewPool.destroyAll()
        }
        pluginInstance = null
        super.onDestroy()
    }

    internal fun attachEnginePlugin(plugin: OneChatEnginePlugin) {
        pluginInstance = plugin
    }

    internal fun emitToPlugin(eventName: String, payload: JSObject) {
        pluginInstance?.emitEngineEvent(eventName, payload)
    }

    private fun mountNativeServiceStage() {
        bridge?.webView?.setBackgroundColor(Color.TRANSPARENT)
        val contentRoot = findViewById<FrameLayout>(android.R.id.content) ?: return
        val existingParent = webViewPool.serviceStageLayout.parent as? ViewGroup
        if (existingParent != null && existingParent !== contentRoot) {
            existingParent.removeView(webViewPool.serviceStageLayout)
        }
        if (webViewPool.serviceStageLayout.parent == null) {
            contentRoot.addView(
                webViewPool.serviceStageLayout,
                FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT,
                ),
            )
        }
    }

    private fun installWindowInsetsObserver() {
        val contentRoot = findViewById<FrameLayout>(android.R.id.content) ?: return
        ViewCompat.setOnApplyWindowInsetsListener(contentRoot) { view, windowInsets ->
            val sysInsets = windowInsets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout(),
            )
            view.setPadding(sysInsets.left, sysInsets.top, sysInsets.right, sysInsets.bottom)

            val imeVisible = windowInsets.isVisible(WindowInsetsCompat.Type.ime())
            val imeInsets = windowInsets.getInsets(WindowInsetsCompat.Type.ime())
            val effectiveKeyboardPx = if (imeVisible) {
                (imeInsets.bottom - sysInsets.bottom).coerceAtLeast(0)
            } else {
                0
            }

            // Compute unconsumed IME overlap relative to contentRoot so we never double-shrink
            val decorHeight = window?.decorView?.height ?: 0
            val unconsumedOverlapPx = if (imeVisible && decorHeight > 0 && view.height > 0) {
                val visibleWindowBottom = decorHeight - imeInsets.bottom
                val contentBottomInner = view.bottom - sysInsets.bottom
                (contentBottomInner - visibleWindowBottom).coerceAtLeast(0)
            } else {
                effectiveKeyboardPx
            }
            webViewPool.onImeOverlapChanged(unconsumedOverlapPx)

            if (effectiveKeyboardPx != lastReportedImeHeightPx) {
                lastReportedImeHeightPx = effectiveKeyboardPx
                val density = resources.displayMetrics.density.coerceAtLeast(1.0f)
                val keyboardHeightDp = (effectiveKeyboardPx.toFloat() / density).roundToInt()
                val payload = JSObject().apply {
                    put("keyboardHeightPx", effectiveKeyboardPx)
                    put("keyboardHeightDp", keyboardHeightDp)
                    put("bottom", keyboardHeightDp)
                    put("bottomInset", keyboardHeightDp)
                    put("imeBottom", keyboardHeightDp)
                    put("visible", effectiveKeyboardPx > 0)
                }
                emitToPlugin("imeInsetsChanged", payload)
            }

            WindowInsetsCompat.CONSUMED
        }
        ViewCompat.requestApplyInsets(contentRoot)
    }

    private fun installBackNavigationHandler() {
        onBackPressedDispatcher.addCallback(
            this,
            object : OnBackPressedCallback(true) {
                override fun handleOnBackPressed() {
                    if (::webViewPool.isInitialized && webViewPool.handleBackPress()) {
                        return
                    }
                    val shellWebView = bridge?.webView
                    if (shellWebView != null && shellWebView.canGoBack()) {
                        shellWebView.goBack()
                        return
                    }
                    isEnabled = false
                    onBackPressedDispatcher.onBackPressed()
                    isEnabled = true
                }
            },
        )
    }

    private fun requestNotificationPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val granted = ContextCompat.checkSelfPermission(
                this,
                Manifest.permission.POST_NOTIFICATIONS,
            ) == PackageManager.PERMISSION_GRANTED
            if (!granted) {
                ActivityCompat.requestPermissions(
                    this,
                    arrayOf(Manifest.permission.POST_NOTIFICATIONS),
                    REQ_POST_NOTIFICATIONS,
                )
            }
        }
    }

    companion object {
        private const val REQ_POST_NOTIFICATIONS = 5101
    }
}
