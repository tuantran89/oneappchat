package io.onechatapp.mobile.engine

import android.annotation.SuppressLint
import android.content.ComponentCallbacks2
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Color
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.os.Message
import android.util.Base64
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebStorage
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import androidx.webkit.ProfileStore
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import kotlin.math.abs
import kotlin.math.roundToInt

/**
 * Manages isolated multi-profile Android `WebView` instances for messaging services inside
 * [serviceStageLayout], supporting 1-pane and 2-pane horizontal/foldable split views,
 * display-mode User-Agent & Focus CSS adaptation, nonce-authenticated badge/notification
 * `@JavascriptInterface` telemetry, long-press image capture to the Shared Media Shelf,
 * armed 1-tap file chooser injection, and smart RAM hibernation.
 */
class ServiceWebViewPool(
    private val activity: AppCompatActivity,
    private val shelfManager: ShelfAndChooserManager,
    private val onBadgeReported: (serviceId: String, direct: Int, indirect: Int) -> Unit,
    private val onNotificationReported: (serviceId: String, title: String, body: String) -> Unit,
    private val onHibernationChanged: (hibernatedMap: JSONObject) -> Unit,
) {

    data class RectBounds(
        val x: Double,
        val y: Double,
        val width: Double,
        val height: Double,
    )

    private class ServiceDescriptor(
        val id: String,
        var recipeId: String,
        var name: String,
        var url: String,
        var customCss: String,
        var zoomFactor: Double,
        var audioMuted: Boolean,
        var resolvedMode: String,
    )

    private class ServiceSlot(
        val serviceId: String,
        val profileName: String,
        val webView: WebView,
        val nonce: String,
        var appliedMode: String,
        var showFocusChatList: Boolean = false,
        var activeFindQuery: String = "",
        var forceDesktopUaForCompat: Boolean = false,
        var lastTrapRecoveryAtMs: Long = 0L,
    )

    val serviceStageLayout: FrameLayout = FrameLayout(activity).apply {
        layoutParams = FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT,
        )
        setBackgroundColor(Color.TRANSPARENT)
        isClickable = false
        isFocusable = false
        visibility = View.GONE
    }

    private val dividerView: View = View(activity).apply {
        setBackgroundColor(Color.parseColor("#1E293B"))
        visibility = View.GONE
    }

    private val secureRandom = SecureRandom()
    private val ioExecutor = Executors.newCachedThreadPool()
    private val mainHandler = Handler(Looper.getMainLooper())

    private val descriptors = ConcurrentHashMap<String, ServiceDescriptor>()
    private val slots = LinkedHashMap<String, ServiceSlot>()
    private val hibernated = ConcurrentHashMap<String, Boolean>()
    private val focusChatListFlags = ConcurrentHashMap<String, Boolean>()

    private var primaryServiceId: String? = null
    private var secondaryServiceId: String? = null
    private var primaryBounds: RectBounds? = null
    private var secondaryBounds: RectBounds? = null
    private var overlayActive: Boolean = false
    private var lockHidden: Boolean = false
    private var imeOverlapPx: Int = 0

    private val defaultMobileUserAgent: String by lazy {
        val raw = try {
            WebSettings.getDefaultUserAgent(activity)
        } catch (_: Exception) {
            "Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36"
        }
        raw.replace(Regex(";\\s*wv"), "")
            .replace(Regex("Version/\\d+\\.\\d+\\s*"), "")
            .replace(Regex("\\s{2,}"), " ")
            .trim()
    }

    // -------------------------------------------------------------------------
    // Config Sync & View Activation
    // -------------------------------------------------------------------------

    fun syncServicesFromJson(servicesArray: JSONArray?) {
        if (servicesArray == null) return
        val activeIds = HashSet<String>()
        for (i in 0 until servicesArray.length()) {
            val svc = servicesArray.optJSONObject(i) ?: continue
            val id = svc.optString("id").trim()
            if (id.isEmpty()) continue
            val url = svc.optString("url").trim()
            if (!isSafeHttpUrl(url)) continue

            activeIds.add(id)
            val rawRecipeId = svc.optString("recipeId", "custom").ifBlank { "custom" }
            val recipeId = inferEffectiveRecipeId(rawRecipeId, url)
            val rawMode = svc.optString("mobileDisplayMode", "auto")
            val resolvedMode = resolveDisplayMode(recipeId, rawMode)

            descriptors[id] = ServiceDescriptor(
                id = id,
                recipeId = recipeId,
                name = svc.optString("name", "Chat"),
                url = url,
                customCss = svc.optString("customCss", ""),
                zoomFactor = svc.optDouble("zoomFactor", 1.0).coerceIn(0.5, 2.5),
                audioMuted = svc.optBoolean("audioMuted", false),
                resolvedMode = resolvedMode,
            )

            slots[id]?.let { slot ->
                applyZoomFactor(slot.webView, descriptors[id]?.zoomFactor ?: 1.0)
                if (slot.appliedMode != resolvedMode) {
                    applyDisplayModeToSlot(slot, resolvedMode, slot.showFocusChatList, reloadIfUaChanged = true)
                } else {
                    injectStylesAndObserver(slot)
                }
            }
        }

        // Clean up WebViews and isolated ProfileStore data belonging to deleted services
        val deletedIds = slots.keys.filter { !activeIds.contains(it) }
        for (deletedId in deletedIds) {
            destroySlot(deletedId)
            purgeProfileStorage(toProfileName(deletedId))
            hibernated.remove(deletedId)
            descriptors.remove(deletedId)
        }
        if (deletedIds.isNotEmpty()) {
            applyStageVisibilityAndBounds()
        }
    }

    fun activateViews(
        nextPrimaryId: String?,
        nextSecondaryId: String?,
        servicesArray: JSONArray?,
    ) {
        syncServicesFromJson(servicesArray)
        primaryServiceId = nextPrimaryId?.takeIf { it.isNotBlank() }
        secondaryServiceId = nextSecondaryId?.takeIf { it.isNotBlank() && it != primaryServiceId }

        primaryServiceId?.let { id ->
            if (hibernated[id] != true) {
                ensureSlot(id)
            }
        }
        secondaryServiceId?.let { id ->
            if (hibernated[id] != true) {
                ensureSlot(id)
            }
        }

        applyStageVisibilityAndBounds()
    }

    fun setViewportBounds(
        primary: RectBounds?,
        secondary: RectBounds?,
        nextOverlayActive: Boolean?,
    ) {
        primaryBounds = primary
        secondaryBounds = secondary
        if (nextOverlayActive != null) {
            overlayActive = nextOverlayActive
        }
        applyStageVisibilityAndBounds()
    }

    fun setOverlayActive(active: Boolean) {
        overlayActive = active
        applyStageVisibilityAndBounds()
    }

    fun setLockHidden(locked: Boolean) {
        lockHidden = locked
        applyStageVisibilityAndBounds()
    }

    fun onImeOverlapChanged(unconsumedImeOverlapPx: Int) {
        if (imeOverlapPx == unconsumedImeOverlapPx) return
        imeOverlapPx = unconsumedImeOverlapPx.coerceAtLeast(0)
        applyStageVisibilityAndBounds()
    }

    private var activeAuthPopupOverlay: FrameLayout? = null
    private var activeAuthPopupWebView: WebView? = null

    private fun closeActiveAuthPopup() {
        val popupWv = activeAuthPopupWebView
        val overlay = activeAuthPopupOverlay
        activeAuthPopupWebView = null
        activeAuthPopupOverlay = null
        if (overlay != null) {
            (overlay.parent as? ViewGroup)?.removeView(overlay)
        }
        if (popupWv != null) {
            try {
                popupWv.stopLoading()
                popupWv.webChromeClient = null
                (popupWv.parent as? ViewGroup)?.removeView(popupWv)
                popupWv.destroy()
            } catch (_: Exception) {
                // Ignore WebView teardown race
            }
        }
    }

    fun canHandleBackPress(): Boolean {
        if (activeAuthPopupOverlay != null) return true
        if (overlayActive || lockHidden) return false
        val activeId = primaryServiceId ?: return false
        if (hibernated[activeId] == true) return false
        val slot = slots[activeId] ?: return false
        return serviceStageLayout.visibility == View.VISIBLE && slot.webView.canGoBack()
    }

    fun handleBackPress(): Boolean {
        if (activeAuthPopupOverlay != null) {
            val popupWv = activeAuthPopupWebView
            if (popupWv != null && popupWv.canGoBack()) {
                popupWv.goBack()
            } else {
                closeActiveAuthPopup()
            }
            return true
        }
        if (!canHandleBackPress()) return false
        val activeId = primaryServiceId ?: return false
        val slot = slots[activeId] ?: return false
        slot.webView.goBack()
        return true
    }

    // -------------------------------------------------------------------------
    // Display Mode, Reload, Session Reset, Hibernation, Text & Find
    // -------------------------------------------------------------------------

    fun setServiceDisplayMode(
        serviceId: String,
        mode: String,
        showFocusChatList: Boolean?,
    ) {
        val descriptor = descriptors[serviceId]
        val resolved = resolveDisplayMode(descriptor?.recipeId ?: "custom", mode)
        descriptor?.resolvedMode = resolved
        if (showFocusChatList != null) {
            focusChatListFlags[serviceId] = showFocusChatList
        }

        val slot = slots[serviceId] ?: return
        val nextShowList = when {
            showFocusChatList != null -> showFocusChatList
            mode == "desktop-focus" && slot.appliedMode == "desktop-focus" -> !slot.showFocusChatList
            else -> slot.showFocusChatList
        }
        focusChatListFlags[serviceId] = nextShowList
        applyDisplayModeToSlot(slot, resolved, nextShowList, reloadIfUaChanged = true)
    }

    fun reloadService(serviceId: String, hard: Boolean) {
        if (hibernated[serviceId] == true) {
            wakeService(serviceId)
            return
        }
        val slot = slots[serviceId] ?: ensureSlot(serviceId) ?: return
        if (hard) {
            slot.webView.clearCache(true)
        }
        val descriptor = descriptors[serviceId]
        val currentUrl = slot.webView.url
        if (
            descriptor != null &&
            (currentUrl.isNullOrBlank() ||
                currentUrl == "about:blank" ||
                isPromoOrDownloadTrapUrl(currentUrl, descriptor.url, descriptor.recipeId))
        ) {
            slot.webView.loadUrl(descriptor.url)
        } else {
            slot.webView.reload()
        }
    }

    fun resetServiceSession(serviceId: String) {
        val profileName = toProfileName(serviceId)
        destroySlot(serviceId)
        purgeProfileStorage(profileName)

        hibernated[serviceId] = false
        if (serviceId == primaryServiceId || serviceId == secondaryServiceId) {
            ensureSlot(serviceId)
            applyStageVisibilityAndBounds()
        }
    }

    private fun purgeProfileStorage(profileName: String) {
        if (WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)) {
            try {
                val store = ProfileStore.getInstance()
                val profile = store.getProfile(profileName)
                if (profile != null) {
                    profile.cookieManager.removeAllCookies(null)
                    profile.cookieManager.flush()
                    profile.webStorage.deleteAllData()
                }
                try {
                    store.deleteProfile(profileName)
                } catch (_: Exception) {
                    // Profile cookies and storage were already cleared above
                }
            } catch (_: Exception) {
                clearDefaultWebViewStorageFallback()
            }
        } else {
            clearDefaultWebViewStorageFallback()
        }
    }

    fun hibernateService(serviceId: String) {
        destroySlot(serviceId)
        hibernated[serviceId] = true
        applyStageVisibilityAndBounds()
        emitHibernationSnapshot()
    }

    fun wakeService(serviceId: String) {
        hibernated[serviceId] = false
        if (serviceId == primaryServiceId || serviceId == secondaryServiceId) {
            ensureSlot(serviceId)
            applyStageVisibilityAndBounds()
        }
        emitHibernationSnapshot()
    }

    fun onTrimMemory(level: Int) {
        val shouldTrimInactive = level >= ComponentCallbacks2.TRIM_MEMORY_UI_HIDDEN ||
            level == 10 ||
            level == 15
        if (!shouldTrimInactive) return

        val inactiveLoadedIds = slots.keys.filter { id ->
            id != primaryServiceId && id != secondaryServiceId
        }
        if (inactiveLoadedIds.isEmpty()) return

        for (id in inactiveLoadedIds) {
            destroySlot(id)
            hibernated[id] = true
        }
        emitHibernationSnapshot()
    }

    fun insertText(serviceId: String, text: String, onComplete: (Boolean) -> Unit) {
        if (text.isEmpty()) {
            onComplete(false)
            return
        }
        val slot = slots[serviceId]
        if (slot == null) {
            onComplete(false)
            return
        }

        val escapedJsonText = JSONObject.quote(text)
        val script = """
            (function() {
              try {
                var txt = $escapedJsonText;
                var el = document.activeElement;
                if (!el || el === document.body) {
                  el = document.querySelector('[contenteditable="true"], textarea, input[type="text"]');
                  if (el && typeof el.focus === 'function') el.focus();
                }
                if (!el) return false;
                if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') {
                  var start = el.selectionStart || 0;
                  var end = el.selectionEnd || 0;
                  var val = el.value || '';
                  el.value = val.slice(0, start) + txt + val.slice(end);
                  var pos = start + txt.length;
                  if (typeof el.setSelectionRange === 'function') el.setSelectionRange(pos, pos);
                  el.dispatchEvent(new Event('input', { bubbles: true }));
                  return true;
                }
                if (el.isContentEditable) {
                  var ok = document.execCommand && document.execCommand('insertText', false, txt);
                  if (!ok) {
                    el.textContent = (el.textContent || '') + txt;
                    el.dispatchEvent(new InputEvent('input', { bubbles: true, data: txt, inputType: 'insertText' }));
                  }
                  return true;
                }
                return false;
              } catch (e) {
                return false;
              }
            })();
        """.trimIndent()

        slot.webView.evaluateJavascript(script) { rawResult ->
            onComplete(rawResult?.trim() == "true")
        }
    }

    fun findInPage(
        serviceId: String,
        query: String,
        forward: Boolean,
        onResult: (activeMatchOrdinal: Int, matches: Int) -> Unit,
    ) {
        val trimmed = query.trim()
        val slot = slots[serviceId]
        if (slot == null || trimmed.isEmpty()) {
            slot?.webView?.clearMatches()
            slot?.activeFindQuery = ""
            onResult(0, 0)
            return
        }

        var delivered = false
        slot.webView.setFindListener { activeOrdinal, numberOfMatches, isDoneCounting ->
            if (isDoneCounting && !delivered) {
                delivered = true
                val ordinal = if (numberOfMatches > 0) activeOrdinal + 1 else 0
                onResult(ordinal, numberOfMatches)
            }
        }

        if (slot.activeFindQuery == trimmed) {
            slot.webView.findNext(forward)
            mainHandler.postDelayed({
                if (!delivered) {
                    delivered = true
                    onResult(1, 1)
                }
            }, 180L)
        } else {
            slot.activeFindQuery = trimmed
            slot.webView.findAllAsync(trimmed)
            mainHandler.postDelayed({
                if (!delivered) {
                    delivered = true
                    onResult(0, 0)
                }
            }, 400L)
        }
    }

    fun clearFindInPage(serviceId: String) {
        val slot = slots[serviceId] ?: slots[primaryServiceId] ?: return
        slot.activeFindQuery = ""
        slot.webView.clearMatches()
    }

    fun destroyAll() {
        closeActiveAuthPopup()
        val ids = slots.keys.toList()
        for (id in ids) {
            destroySlot(id)
        }
        serviceStageLayout.removeAllViews()
    }

    // -------------------------------------------------------------------------
    // WebView Construction, Profile Isolation, Long-Press Image Capture & JS Bridge
    // -------------------------------------------------------------------------

    @SuppressLint("SetJavaScriptEnabled", "JavascriptInterface")
    private fun ensureSlot(serviceId: String): ServiceSlot? {
        slots[serviceId]?.let { return it }
        val descriptor = descriptors[serviceId] ?: return null
        if (!isSafeHttpUrl(descriptor.url)) return null

        val profileName = toProfileName(serviceId)
        val nonceBytes = ByteArray(16).also { secureRandom.nextBytes(it) }
        val nonceHex = nonceBytes.joinToString("") { "%02x".format(it) }
        val webView = WebView(activity)

        // Bind isolated AndroidX WebKit Profile BEFORE configuring cookies or loading any URL
        if (WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)) {
            try {
                WebViewCompat.setProfile(webView, profileName)
            } catch (_: Exception) {
                // Fallback gracefully on non-standard WebView providers
            }
        }

        try {
            val cookieManager = if (WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)) {
                WebViewCompat.getProfile(webView).cookieManager
            } else {
                CookieManager.getInstance()
            }
            cookieManager.setAcceptCookie(true)
            CookieManager.getInstance().setAcceptThirdPartyCookies(webView, true)
        } catch (_: Exception) {
            CookieManager.getInstance().setAcceptCookie(true)
        }

        val initialShowList = focusChatListFlags[serviceId] ?: false
        val slot = ServiceSlot(
            serviceId = serviceId,
            profileName = profileName,
            webView = webView,
            nonce = nonceHex,
            appliedMode = descriptor.resolvedMode,
            showFocusChatList = initialShowList,
        )

        configureWebSettings(
            webView = webView,
            recipeId = descriptor.recipeId,
            mode = descriptor.resolvedMode,
            zoomFactor = descriptor.zoomFactor,
            forceCompat = slot.forceDesktopUaForCompat,
        )
        webView.setBackgroundColor(Color.WHITE)
        webView.isFocusable = true
        webView.isFocusableInTouchMode = true

        webView.addJavascriptInterface(
            OneChatJsBridge(serviceId = serviceId, expectedNonce = nonceHex),
            JS_BRIDGE_NAME,
        )

        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(
                view: WebView,
                request: WebResourceRequest,
            ): Boolean {
                val targetUri = request.url ?: return true
                val scheme = targetUri.scheme?.lowercase() ?: return true
                if (scheme != "https" && scheme != "http") {
                    // Block javascript:, file:, intent:, tel:, mailto: inside chat WebViews; open safe external schemes externally if needed
                    if (scheme == "mailto" || scheme == "tel") {
                        try {
                            activity.startActivity(Intent(Intent.ACTION_VIEW, targetUri))
                        } catch (_: Exception) {
                            // Ignore missing external handler
                        }
                    }
                    return true
                }
                val liveDesc = descriptors[serviceId] ?: descriptor
                val targetUrl = targetUri.toString()
                if (
                    request.isForMainFrame &&
                    isPromoOrDownloadTrapUrl(targetUrl, liveDesc.url, liveDesc.recipeId)
                ) {
                    if (recoverFromPromoTrap(slot, liveDesc)) {
                        return true
                    }
                }
                return false
            }

            override fun onPageStarted(view: WebView?, url: String?, favicon: Bitmap?) {
                super.onPageStarted(view, url, favicon)
                val liveDesc = descriptors[serviceId] ?: descriptor
                if (
                    !url.isNullOrBlank() &&
                    isPromoOrDownloadTrapUrl(url, liveDesc.url, liveDesc.recipeId) &&
                    recoverFromPromoTrap(slot, liveDesc)
                ) {
                    return
                }
                injectStylesAndObserver(slot)
            }

            override fun onPageCommitVisible(view: WebView?, url: String?) {
                super.onPageCommitVisible(view, url)
                injectStylesAndObserver(slot)
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                injectStylesAndObserver(slot)
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(
                webView: WebView?,
                filePathCallback: ValueCallback<Array<Uri>>?,
                fileChooserParams: FileChooserParams?,
            ): Boolean {
                if (filePathCallback == null) return false
                return shelfManager.handleWebViewShowFileChooser(filePathCallback, fileChooserParams)
            }

            override fun onPermissionRequest(request: PermissionRequest?) {
                if (request == null) return
                val originScheme = request.origin?.scheme?.lowercase()
                if (originScheme != "https") {
                    request.deny()
                    return
                }
                val allowed = request.resources.filter { res ->
                    res == PermissionRequest.RESOURCE_AUDIO_CAPTURE ||
                        res == PermissionRequest.RESOURCE_VIDEO_CAPTURE ||
                        res == PermissionRequest.RESOURCE_PROTECTED_MEDIA_ID
                }
                if (allowed.isNotEmpty()) {
                    request.grant(allowed.toTypedArray())
                } else {
                    request.deny()
                }
            }

            override fun onCreateWindow(
                view: WebView?,
                isDialog: Boolean,
                isUserGesture: Boolean,
                resultMsg: Message?,
            ): Boolean {
                if (view == null || resultMsg == null) return false
                val hitExtra = view.hitTestResult.extra
                if (
                    isUserGesture &&
                    !hitExtra.isNullOrBlank() &&
                    isSafeHttpUrl(hitExtra) &&
                    !isAuthOrInternalPopupUrl(hitExtra, descriptor.url, descriptor.recipeId)
                ) {
                    openExternalHttpsBrowser(hitExtra)
                    return false
                }

                closeActiveAuthPopup()
                val popupWebView = WebView(activity)
                if (WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)) {
                    try {
                        WebViewCompat.setProfile(popupWebView, slot.profileName)
                    } catch (_: Exception) {
                        // Ignore fallback
                    }
                }
                CookieManager.getInstance().setAcceptThirdPartyCookies(popupWebView, true)
                popupWebView.settings.apply {
                    javaScriptEnabled = true
                    domStorageEnabled = true
                    setSupportMultipleWindows(true)
                    javaScriptCanOpenWindowsAutomatically = true
                    mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
                    userAgentString = view.settings.userAgentString
                }

                val density = activity.resources.displayMetrics.density.coerceAtLeast(1.0f)
                val headerHeightPx = (44f * density).roundToInt()
                val overlay = FrameLayout(activity).apply {
                    layoutParams = FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.MATCH_PARENT,
                    )
                    setBackgroundColor(Color.parseColor("#0F172A"))
                    visibility = View.GONE
                }
                val headerBar = LinearLayout(activity).apply {
                    orientation = LinearLayout.HORIZONTAL
                    gravity = Gravity.CENTER_VERTICAL
                    setBackgroundColor(Color.parseColor("#0F172A"))
                    setPadding((12f * density).roundToInt(), 0, (8f * density).roundToInt(), 0)
                    layoutParams = FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        headerHeightPx,
                    )
                }
                val titleView = TextView(activity).apply {
                    text = "Sign In (${descriptor.name})"
                    setTextColor(Color.WHITE)
                    textSize = 13f
                    layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                }
                val closeBtn = Button(activity).apply {
                    text = "Close ✕"
                    setTextColor(Color.WHITE)
                    setBackgroundColor(Color.TRANSPARENT)
                    textSize = 12f
                    setOnClickListener { closeActiveAuthPopup() }
                }
                headerBar.addView(titleView)
                headerBar.addView(closeBtn)
                overlay.addView(headerBar)
                overlay.addView(
                    popupWebView,
                    FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.MATCH_PARENT,
                    ).apply { topMargin = headerHeightPx },
                )

                val rootContent = activity.findViewById<FrameLayout>(android.R.id.content)
                rootContent?.addView(overlay)
                activeAuthPopupOverlay = overlay
                activeAuthPopupWebView = popupWebView

                var firstLoadChecked = false
                popupWebView.webViewClient = object : WebViewClient() {
                    override fun shouldOverrideUrlLoading(
                        v: WebView?,
                        req: WebResourceRequest?,
                    ): Boolean {
                        val targetUri = req?.url ?: return true
                        val scheme = targetUri.scheme?.lowercase() ?: return true
                        if (scheme != "https" && scheme != "http") {
                            return true
                        }
                        val urlStr = targetUri.toString()
                        if (!firstLoadChecked) {
                            firstLoadChecked = true
                            if (!isAuthOrInternalPopupUrl(urlStr, descriptor.url, descriptor.recipeId)) {
                                closeActiveAuthPopup()
                                openExternalHttpsBrowser(urlStr)
                                return true
                            }
                            overlay.visibility = View.VISIBLE
                        }
                        return false
                    }

                    override fun onPageStarted(v: WebView?, url: String?, favicon: Bitmap?) {
                        super.onPageStarted(v, url, favicon)
                        if (!url.isNullOrBlank() && url != "about:blank") {
                            if (!firstLoadChecked) {
                                firstLoadChecked = true
                                if (!isAuthOrInternalPopupUrl(url, descriptor.url, descriptor.recipeId)) {
                                    closeActiveAuthPopup()
                                    openExternalHttpsBrowser(url)
                                    return
                                }
                            }
                            overlay.visibility = View.VISIBLE
                        }
                    }
                }

                popupWebView.webChromeClient = object : WebChromeClient() {
                    override fun onCloseWindow(window: WebView?) {
                        closeActiveAuthPopup()
                    }
                }

                val transport = resultMsg.obj as? WebView.WebViewTransport ?: run {
                    closeActiveAuthPopup()
                    return false
                }
                transport.webView = popupWebView
                resultMsg.sendToTarget()
                return true
            }
        }

        installLongPressImageCapture(slot)

        // Evict oldest inactive cached WebView if pool exceeds capacity
        if (slots.size >= MAX_CACHED_WEBVIEWS) {
            val evictCandidate = slots.keys.firstOrNull { id ->
                id != primaryServiceId && id != secondaryServiceId
            }
            if (evictCandidate != null) {
                destroySlot(evictCandidate)
                hibernated[evictCandidate] = true
                emitHibernationSnapshot()
            }
        }

        slots[serviceId] = slot
        webView.loadUrl(descriptor.url)
        return slot
    }

    private fun installLongPressImageCapture(slot: ServiceSlot) {
        slot.webView.setOnLongClickListener { view ->
            val wv = view as? WebView ?: return@setOnLongClickListener false
            val hit = wv.hitTestResult
            val isImageHit = hit.type == WebView.HitTestResult.IMAGE_TYPE ||
                hit.type == WebView.HitTestResult.SRC_IMAGE_ANCHOR_TYPE
            val imageUrl = hit.extra?.trim()
            if (!isImageHit || imageUrl.isNullOrBlank()) {
                return@setOnLongClickListener false
            }

            val serviceName = descriptors[slot.serviceId]?.name ?: "Chat"
            when {
                imageUrl.startsWith("data:image/", ignoreCase = true) -> {
                    captureDataUrlImageToShelf(imageUrl, slot.serviceId, serviceName)
                    true
                }
                imageUrl.startsWith("https://", ignoreCase = true) -> {
                    val userAgent = wv.settings.userAgentString
                    val cookieHeader = try {
                        if (WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)) {
                            WebViewCompat.getProfile(wv).cookieManager.getCookie(imageUrl)
                        } else {
                            CookieManager.getInstance().getCookie(imageUrl)
                        }
                    } catch (_: Exception) {
                        null
                    }
                    downloadHttpsImageToShelf(
                        imageUrl = imageUrl,
                        cookieHeader = cookieHeader,
                        userAgent = userAgent,
                        serviceId = slot.serviceId,
                        serviceName = serviceName,
                    )
                    true
                }
                imageUrl.startsWith("blob:", ignoreCase = true) -> {
                    captureBlobImageViaJs(slot, imageUrl)
                    true
                }
                else -> false
            }
        }
    }

    private fun captureDataUrlImageToShelf(
        dataUrl: String,
        serviceId: String,
        serviceName: String,
    ) {
        ioExecutor.execute {
            try {
                val header = dataUrl.substringBefore(",")
                val base64Part = dataUrl.substringAfter(",", "")
                if (base64Part.isBlank()) return@execute
                val mime = header.removePrefix("data:").substringBefore(";").ifBlank { "image/png" }
                val ext = mime.substringAfter("/").substringBefore("+").ifBlank { "png" }
                val bytes = Base64.decode(base64Part, Base64.DEFAULT)
                shelfManager.addBytesToShelf(
                    fileName = "chat_image_${System.currentTimeMillis()}.$ext",
                    mimeType = mime,
                    bytes = bytes,
                    sourceName = serviceName,
                    sourceServiceId = serviceId,
                    autoArm = true,
                )
                shelfManager.showToast("Saved to Shared Shelf (Ready for 1-Tap Attach)")
            } catch (_: Exception) {
                shelfManager.showToast("Could not save image to Shared Shelf")
            }
        }
    }

    private fun downloadHttpsImageToShelf(
        imageUrl: String,
        cookieHeader: String?,
        userAgent: String,
        serviceId: String,
        serviceName: String,
    ) {
        ioExecutor.execute {
            var conn: HttpURLConnection? = null
            try {
                val url = URL(imageUrl)
                conn = (url.openConnection() as HttpURLConnection).apply {
                    requestMethod = "GET"
                    connectTimeout = 8_000
                    readTimeout = 15_000
                    setRequestProperty("User-Agent", userAgent)
                    if (!cookieHeader.isNullOrBlank()) {
                        setRequestProperty("Cookie", cookieHeader)
                    }
                }
                if (conn.responseCode !in 200..299) {
                    shelfManager.showToast("Could not download image (HTTP ${conn.responseCode})")
                    return@execute
                }
                val mime = conn.contentType?.substringBefore(";")?.trim()
                    ?.takeIf { it.startsWith("image/", ignoreCase = true) }
                    ?: "image/jpeg"
                val ext = mime.substringAfter("/").substringBefore("+").ifBlank { "jpg" }
                val bytes = conn.inputStream.use { stream ->
                    val out = ByteArrayOutputStream()
                    val buf = ByteArray(16 * 1024)
                    var total = 0
                    while (true) {
                        val r = stream.read(buf)
                        if (r < 0) break
                        total += r
                        if (total > 25 * 1024 * 1024) break
                        out.write(buf, 0, r)
                    }
                    out.toByteArray()
                }
                if (bytes.isEmpty()) return@execute
                val rawSegment = Uri.parse(imageUrl).lastPathSegment?.takeIf { it.isNotBlank() }
                    ?: "chat_image_${System.currentTimeMillis()}.$ext"
                shelfManager.addBytesToShelf(
                    fileName = rawSegment,
                    mimeType = mime,
                    bytes = bytes,
                    sourceName = serviceName,
                    sourceServiceId = serviceId,
                    autoArm = true,
                )
                shelfManager.showToast("Saved to Shared Shelf (Ready for 1-Tap Attach)")
            } catch (_: Exception) {
                shelfManager.showToast("Could not save image to Shared Shelf")
            } finally {
                conn?.disconnect()
            }
        }
    }

    private fun captureBlobImageViaJs(slot: ServiceSlot, blobUrl: String) {
        val quotedUrl = JSONObject.quote(blobUrl)
        val quotedNonce = JSONObject.quote(slot.nonce)
        val script = """
            (function() {
              var targetUrl = $quotedUrl;
              var nonce = $quotedNonce;
              fetch(targetUrl)
                .then(function(r) { return r.blob(); })
                .then(function(blob) {
                  var reader = new FileReader();
                  reader.onloadend = function() {
                    if (typeof reader.result === 'string' && window.$JS_BRIDGE_NAME) {
                      window.$JS_BRIDGE_NAME.postCapturedImageBase64(
                        nonce,
                        reader.result,
                        blob.type || 'image/png',
                        'chat_image_' + Date.now() + '.png'
                      );
                    }
                  };
                  reader.readAsDataURL(blob);
                })
                .catch(function() {
                  var imgs = document.querySelectorAll('img');
                  for (var i = 0; i < imgs.length; i++) {
                    if (imgs[i].src === targetUrl && imgs[i].naturalWidth > 0) {
                      try {
                        var c = document.createElement('canvas');
                        c.width = imgs[i].naturalWidth;
                        c.height = imgs[i].naturalHeight;
                        c.getContext('2d').drawImage(imgs[i], 0, 0);
                        var dataUrl = c.toDataURL('image/png');
                        if (window.$JS_BRIDGE_NAME) {
                          window.$JS_BRIDGE_NAME.postCapturedImageBase64(
                            nonce,
                            dataUrl,
                            'image/png',
                            'chat_image_' + Date.now() + '.png'
                          );
                        }
                      } catch (e) {}
                      break;
                    }
                  }
                });
            })();
        """.trimIndent()
        slot.webView.evaluateJavascript(script, null)
    }

    // -------------------------------------------------------------------------
    // Layout & Stage Bounds Application (1-Pane / 2-Pane Split + Auto DIP/PX Detection)
    // -------------------------------------------------------------------------

    private fun applyStageVisibilityAndBounds() {
        val pId = primaryServiceId
        val pBounds = primaryBounds
        if (
            overlayActive ||
            lockHidden ||
            pId.isNullOrBlank() ||
            hibernated[pId] == true ||
            pBounds == null ||
            pBounds.width <= 1.0 ||
            pBounds.height <= 1.0
        ) {
            serviceStageLayout.visibility = View.GONE
            return
        }

        val primarySlot = slots[pId] ?: ensureSlot(pId)
        if (primarySlot == null) {
            serviceStageLayout.visibility = View.GONE
            return
        }

        val sId = secondaryServiceId?.takeIf { hibernated[it] != true }
        val sBounds = if (sId != null) secondaryBounds?.takeIf { it.width > 1.0 && it.height > 1.0 } else null
        val secondarySlot = if (sId != null && sBounds != null) (slots[sId] ?: ensureSlot(sId)) else null

        val density = activity.resources.displayMetrics.density.coerceAtLeast(1.0f)
        val stageW = serviceStageLayout.width.takeIf { it > 0 }
            ?: activity.resources.displayMetrics.widthPixels
        val stageH = serviceStageLayout.height.takeIf { it > 0 }
            ?: activity.resources.displayMetrics.heightPixels

        val scale = computeCoordinateScale(pBounds, sBounds, stageW, stageH, density)
        val availableBottomPx = (stageH - imeOverlapPx).coerceAtLeast(0)

        // Detach any child WebViews that are no longer active
        val desiredChildren = HashSet<View>()
        desiredChildren.add(primarySlot.webView)
        if (secondarySlot != null) {
            desiredChildren.add(secondarySlot.webView)
            desiredChildren.add(dividerView)
        }

        for (i in serviceStageLayout.childCount - 1 downTo 0) {
            val child = serviceStageLayout.getChildAt(i)
            if (!desiredChildren.contains(child)) {
                serviceStageLayout.removeViewAt(i)
            }
        }

        positionPaneWebView(primarySlot.webView, pBounds, scale, availableBottomPx)

        if (secondarySlot != null && sBounds != null) {
            positionPaneWebView(secondarySlot.webView, sBounds, scale, availableBottomPx)
            val divLeft = (sBounds.x * scale).roundToInt().coerceAtLeast(0)
            val divTop = (sBounds.y * scale).roundToInt().coerceAtLeast(0)
            val divBottom = minOf(((sBounds.y + sBounds.height) * scale).roundToInt(), availableBottomPx)
            val divHeight = (divBottom - divTop).coerceAtLeast(0)
            val divWidthPx = (1.5f * density).roundToInt().coerceAtLeast(2)
            val divLp = FrameLayout.LayoutParams(divWidthPx, divHeight).apply {
                gravity = Gravity.TOP or Gravity.START
                leftMargin = (divLeft - divWidthPx / 2).coerceAtLeast(0)
                topMargin = divTop
            }
            if (dividerView.parent == null) {
                serviceStageLayout.addView(dividerView, divLp)
            } else {
                dividerView.layoutParams = divLp
            }
            dividerView.visibility = View.VISIBLE
        } else {
            dividerView.visibility = View.GONE
        }

        serviceStageLayout.visibility = View.VISIBLE
    }

    private fun positionPaneWebView(
        webView: WebView,
        bounds: RectBounds,
        scale: Float,
        availableBottomPx: Int,
    ) {
        val leftPx = (bounds.x * scale).roundToInt().coerceAtLeast(0)
        val topPx = (bounds.y * scale).roundToInt().coerceAtLeast(0)
        val widthPx = (bounds.width * scale).roundToInt().coerceAtLeast(1)
        val rawBottomPx = ((bounds.y + bounds.height) * scale).roundToInt()
        val clampedBottomPx = if (availableBottomPx > topPx) {
            minOf(rawBottomPx, availableBottomPx)
        } else {
            rawBottomPx
        }
        val heightPx = (clampedBottomPx - topPx).coerceAtLeast(1)

        val lp = FrameLayout.LayoutParams(widthPx, heightPx).apply {
            gravity = Gravity.TOP or Gravity.START
            leftMargin = leftPx
            topMargin = topPx
        }
        val currentParent = webView.parent as? ViewGroup
        if (currentParent != null && currentParent !== serviceStageLayout) {
            currentParent.removeView(webView)
        }
        if (webView.parent == null) {
            serviceStageLayout.addView(webView, lp)
        } else {
            webView.layoutParams = lp
        }
    }

    /**
     * Automatically detects whether JS passed CSS DIP coordinates (`getBoundingClientRect()`)
     * or pre-multiplied physical pixel coordinates (`rect * devicePixelRatio`).
     */
    private fun computeCoordinateScale(
        primary: RectBounds,
        secondary: RectBounds?,
        stageWidthPx: Int,
        stageHeightPx: Int,
        density: Float,
    ): Float {
        if (density <= 1.05f || stageWidthPx <= 0 || stageHeightPx <= 0) {
            return 1.0f
        }
        val maxRight = maxOf(
            primary.x + primary.width,
            secondary?.let { it.x + it.width } ?: 0.0,
        )
        val maxBottom = maxOf(
            primary.y + primary.height,
            secondary?.let { it.y + it.height } ?: 0.0,
        )
        val stageWidthDp = stageWidthPx.toDouble() / density.toDouble()
        val stageHeightDp = stageHeightPx.toDouble() / density.toDouble()

        val looksLikeDip = maxRight <= stageWidthDp + 24.0 &&
            maxBottom <= stageHeightDp + 32.0 &&
            abs(maxRight - stageWidthPx.toDouble()) > abs(maxRight - stageWidthDp)

        return if (looksLikeDip) density else 1.0f
    }

    // -------------------------------------------------------------------------
    // User-Agent, Focus CSS & Nonce-Authenticated Observer Injection
    // -------------------------------------------------------------------------

    private fun configureWebSettings(
        webView: WebView,
        recipeId: String,
        mode: String,
        zoomFactor: Double,
        forceCompat: Boolean = false,
    ) {
        val isDesktopUa = requiresDesktopUa(recipeId, mode, forceCompat)
        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            allowFileAccess = false
            allowContentAccess = true
            setSupportMultipleWindows(true)
            javaScriptCanOpenWindowsAutomatically = true
            userAgentString = if (isDesktopUa) DESKTOP_CHROME_UA else defaultMobileUserAgent
            useWideViewPort = true
            loadWithOverviewMode = true
            setSupportZoom(true)
            builtInZoomControls = true
            displayZoomControls = false
            textZoom = (zoomFactor * 100.0).roundToInt().coerceIn(50, 250)
        }
    }

    private fun recoverFromPromoTrap(
        slot: ServiceSlot,
        descriptor: ServiceDescriptor,
    ): Boolean {
        if (isPromoOrDownloadTrapUrl(descriptor.url, descriptor.url, descriptor.recipeId)) {
            return false
        }
        val now = System.currentTimeMillis()
        if (now - slot.lastTrapRecoveryAtMs < 2_500L) {
            return false
        }
        slot.lastTrapRecoveryAtMs = now
        slot.forceDesktopUaForCompat = true
        configureWebSettings(
            webView = slot.webView,
            recipeId = descriptor.recipeId,
            mode = slot.appliedMode,
            zoomFactor = descriptor.zoomFactor,
            forceCompat = true,
        )
        slot.webView.stopLoading()
        slot.webView.loadUrl(descriptor.url)
        return true
    }

    private fun applyZoomFactor(webView: WebView, zoomFactor: Double) {
        webView.settings.textZoom = (zoomFactor * 100.0).roundToInt().coerceIn(50, 250)
    }

    private fun applyDisplayModeToSlot(
        slot: ServiceSlot,
        resolvedMode: String,
        showFocusChatList: Boolean,
        reloadIfUaChanged: Boolean,
    ) {
        val descriptor = descriptors[slot.serviceId]
        val recipeId = descriptor?.recipeId ?: "custom"
        val prevDesktopUa = slot.webView.settings.userAgentString == DESKTOP_CHROME_UA
        if (resolvedMode != slot.appliedMode) {
            slot.forceDesktopUaForCompat = false
        }
        val nextDesktopUa = requiresDesktopUa(recipeId, resolvedMode, slot.forceDesktopUaForCompat)
        slot.appliedMode = resolvedMode
        slot.showFocusChatList = showFocusChatList

        val zoom = descriptor?.zoomFactor ?: 1.0
        configureWebSettings(
            webView = slot.webView,
            recipeId = recipeId,
            mode = resolvedMode,
            zoomFactor = zoom,
            forceCompat = slot.forceDesktopUaForCompat,
        )

        val currentUrl = slot.webView.url
        val serviceUrl = descriptor?.url
        val onInvalidOrTrapPage = !serviceUrl.isNullOrBlank() && (
            currentUrl.isNullOrBlank() ||
                currentUrl == "about:blank" ||
                isPromoOrDownloadTrapUrl(currentUrl, serviceUrl, recipeId)
            )

        if (onInvalidOrTrapPage && serviceUrl != null) {
            slot.webView.loadUrl(serviceUrl)
        } else if (reloadIfUaChanged && prevDesktopUa != nextDesktopUa) {
            if (
                !serviceUrl.isNullOrBlank() &&
                (currentUrl.isNullOrBlank() || !isSameServiceChatHost(currentUrl, serviceUrl, recipeId))
            ) {
                slot.webView.loadUrl(serviceUrl)
            } else {
                slot.webView.reload()
            }
        } else {
            injectStylesAndObserver(slot)
        }
    }

    private fun injectStylesAndObserver(slot: ServiceSlot) {
        val descriptor = descriptors[slot.serviceId] ?: return
        val focusCss = if (slot.appliedMode == "desktop-focus") {
            buildDesktopFocusCss(descriptor.recipeId, slot.showFocusChatList)
        } else {
            ""
        }
        val quotedMode = JSONObject.quote(slot.appliedMode)
        val quotedFocusCss = JSONObject.quote(focusCss)
        val quotedCustomCss = JSONObject.quote(descriptor.customCss)
        val quotedRecipe = JSONObject.quote(descriptor.recipeId)
        val quotedNonce = JSONObject.quote(slot.nonce)
        val isDesktopUa = requiresDesktopUa(
            descriptor.recipeId,
            slot.appliedMode,
            slot.forceDesktopUaForCompat,
        )

        val script = """
            (function() {
              try {
                if ($isDesktopUa && navigator.userAgentData && !window.__onechatUaDataPatched) {
                  window.__onechatUaDataPatched = true;
                  var brands = [
                    { brand: 'Google Chrome', version: '131' },
                    { brand: 'Chromium', version: '131' },
                    { brand: 'Not_A Brand', version: '24' }
                  ];
                  var uaData = {
                    brands: brands,
                    mobile: false,
                    platform: 'Windows',
                    getHighEntropyValues: function() {
                      return Promise.resolve({
                        brands: brands,
                        fullVersionList: [
                          { brand: 'Google Chrome', version: '131.0.0.0' },
                          { brand: 'Chromium', version: '131.0.0.0' },
                          { brand: 'Not_A Brand', version: '24.0.0.0' }
                        ],
                        mobile: false,
                        platform: 'Windows',
                        platformVersion: '15.0.0',
                        architecture: 'x86',
                        bitness: '64',
                        model: '',
                        uaFullVersion: '131.0.0.0'
                      });
                    },
                    toJSON: function() {
                      return { brands: brands, mobile: false, platform: 'Windows' };
                    }
                  };
                  try {
                    Object.defineProperty(navigator, 'userAgentData', {
                      get: function() { return uaData; },
                      configurable: true
                    });
                  } catch (_) {}
                }

                if (
                  $quotedRecipe === 'whatsapp' &&
                  location.hostname &&
                  location.hostname.toLowerCase().indexOf('whatsapp.com') !== -1 &&
                  !sessionStorage.getItem('__onechat_wa_healed')
                ) {
                  var hasWaUi = !!(document.querySelector('#pane-side, #side, canvas, [data-ref], [data-testid="qrcode"]'));
                  var bodyTxt = (document.body && document.body.innerText) ? document.body.innerText : '';
                  var isGate = !hasWaUi && (
                    !!document.querySelector('a[href*="google.com/chrome"]') ||
                    /(works with|requires|update)\s+Google\s+Chrome/i.test(bodyTxt) ||
                    /Chrome\s+\d{2,3}\+/i.test(bodyTxt)
                  );
                  if (isGate) {
                    sessionStorage.setItem('__onechat_wa_healed', '1');
                    Promise.all([
                      navigator.serviceWorker && navigator.serviceWorker.getRegistrations
                        ? navigator.serviceWorker.getRegistrations().then(function(rs) {
                            return Promise.all(rs.map(function(r) { return r.unregister(); }));
                          })
                        : Promise.resolve(),
                      typeof caches !== 'undefined' && caches.keys
                        ? caches.keys().then(function(ks) {
                            return Promise.all(ks.map(function(k) { return caches.delete(k); }));
                          })
                        : Promise.resolve()
                    ]).finally(function() {
                      location.reload();
                    });
                    return;
                  }
                }

                function hasAuthenticatedChatShell(recipe) {
                  if (recipe === 'zalo') {
                    return !!(document.querySelector('#sidebarNav, #conversationListId, #chatView'));
                  }
                  if (recipe === 'whatsapp') {
                    return !!(document.querySelector('#pane-side, #side, #main'));
                  }
                  if (recipe === 'messenger') {
                    return !!(document.querySelector('[role="navigation"]') && document.querySelector('[role="main"]'));
                  }
                  if (recipe === 'teams') {
                    return !!(document.querySelector('[data-tid="app-bar"], [data-tid="left-rail"], [data-tid*="chat-list"]'));
                  }
                  return true;
                }

                function syncLayoutAdaptation() {
                  var head = document.head || document.documentElement;
                  if (!head) return;
                  var mode = $quotedMode;
                  var recipe = $quotedRecipe;
                  var chatMounted = hasAuthenticatedChatShell(recipe);

                  var vp = document.querySelector('meta[name="viewport"]');
                  if (mode === 'desktop-pan') {
                    if (!vp) {
                      vp = document.createElement('meta');
                      vp.setAttribute('name', 'viewport');
                      vp.setAttribute('data-onechat-created-vp', '1');
                      head.appendChild(vp);
                    } else if (!vp.hasAttribute('data-onechat-orig-vp') && !vp.hasAttribute('data-onechat-created-vp')) {
                      vp.setAttribute('data-onechat-orig-vp', vp.getAttribute('content') || '');
                    }
                    vp.setAttribute(
                      'content',
                      'width=1280, initial-scale=0.45, minimum-scale=0.25, maximum-scale=4.0, user-scalable=yes'
                    );
                  } else if (mode === 'desktop-focus' && chatMounted) {
                    if (!vp) {
                      vp = document.createElement('meta');
                      vp.setAttribute('name', 'viewport');
                      vp.setAttribute('data-onechat-created-vp', '1');
                      head.appendChild(vp);
                    } else if (!vp.hasAttribute('data-onechat-orig-vp') && !vp.hasAttribute('data-onechat-created-vp')) {
                      vp.setAttribute('data-onechat-orig-vp', vp.getAttribute('content') || '');
                    }
                    vp.setAttribute(
                      'content',
                      'width=device-width, initial-scale=1.0, maximum-scale=5.0, user-scalable=yes'
                    );
                  } else if (vp) {
                    if (vp.hasAttribute('data-onechat-created-vp')) {
                      if (vp.parentNode) vp.parentNode.removeChild(vp);
                    } else if (vp.hasAttribute('data-onechat-orig-vp')) {
                      vp.setAttribute('content', vp.getAttribute('data-onechat-orig-vp') || '');
                      vp.removeAttribute('data-onechat-orig-vp');
                    }
                  }

                  var focusEl = document.getElementById('__onechat_focus_css');
                  if (!focusEl) {
                    focusEl = document.createElement('style');
                    focusEl.id = '__onechat_focus_css';
                    head.appendChild(focusEl);
                  }
                  focusEl.textContent = (mode === 'desktop-focus' && chatMounted) ? $quotedFocusCss : '';

                  var customEl = document.getElementById('__onechat_custom_css');
                  if (!customEl) {
                    customEl = document.createElement('style');
                    customEl.id = '__onechat_custom_css';
                    head.appendChild(customEl);
                  }
                  customEl.textContent = $quotedCustomCss;
                }
                window.__onechatSyncLayout = syncLayoutAdaptation;
                syncLayoutAdaptation();

                if (window.__onechatObserverInstalled) return;
                Object.defineProperty(window, '__onechatObserverInstalled', {
                  value: true,
                  configurable: false,
                  enumerable: false,
                  writable: false
                });

                var NONCE = $quotedNonce;
                var RECIPE = $quotedRecipe;
                var bridge = window.$JS_BRIDGE_NAME;

                function clamp(n) {
                  if (!Number.isFinite(n) || n <= 0) return 0;
                  return Math.min(Math.floor(n), 9999);
                }
                function parsePosInt(raw) {
                  if (!raw || typeof raw !== 'string') return 0;
                  var m = raw.match(/\d+/);
                  return m ? clamp(parseInt(m[0], 10)) : 0;
                }
                function parseTitleCount(title) {
                  if (!title || typeof title !== 'string') return 0;
                  var m = title.match(/[([](?:\s*)(\d+)\+?(?:\s*)[)\]]/);
                  return m ? clamp(parseInt(m[1], 10)) : 0;
                }
                function qAll(sel) {
                  try { return Array.prototype.slice.call(document.querySelectorAll(sel)); }
                  catch (e) { return []; }
                }
                function sumCounts(els, dotAsOne) {
                  var total = 0;
                  for (var i = 0; i < els.length; i++) {
                    var tc = parsePosInt(els[i].textContent);
                    if (tc > 0) { total += tc; continue; }
                    var ac = parsePosInt(els[i].getAttribute && els[i].getAttribute('aria-label'));
                    if (ac > 0) { total += ac; continue; }
                    if (dotAsOne) total += 1;
                  }
                  return clamp(total);
                }

                function detectBadges() {
                  var title = document.title || '';
                  var tDirect = parseTitleCount(title);
                  if (RECIPE === 'zalo') {
                    var d = sumCounts(qAll('[data-id*="unread"]:not([class*="muted"]), .conv-unread:not(.muted), .unread-count:not(.muted), [class*="badge-unread"]:not([class*="muted"])'), false);
                    var ind = sumCounts(qAll('[data-id*="unread"][class*="muted"], .conv-unread.muted, [class*="muted"][class*="unread"]'), true);
                    return { direct: Math.max(tDirect, d), indirect: ind };
                  }
                  if (RECIPE === 'telegram') {
                    var td = sumCounts(qAll('.Badge.unread:not(.muted), .dialog-subtitle-badge-unread:not(.is-muted), .unread-count:not(.muted)'), false);
                    var ti = sumCounts(qAll('.Badge.unread.muted, .dialog-subtitle-badge-unread.is-muted, .unread-count.muted'), true);
                    return { direct: Math.max(tDirect, td), indirect: ti };
                  }
                  if (RECIPE === 'messenger') {
                    var md = sumCounts(qAll('[data-testid*="unread"], [aria-label*="unread message" i], [aria-label*="unread chat" i]'), true);
                    return { direct: Math.max(tDirect, md), indirect: 0 };
                  }
                  if (RECIPE === 'whatsapp') {
                    var nodes = qAll('[data-testid="icon-unread-count"], span[aria-label*="unread message" i]');
                    var wd = 0, wi = 0;
                    for (var j = 0; j < nodes.length; j++) {
                      var c = parsePosInt(nodes[j].textContent) || parsePosInt(nodes[j].getAttribute('aria-label'));
                      var row = nodes[j].closest && nodes[j].closest('[role="listitem"], [data-testid="cell-frame-container"]');
                      var muted = !!(row && row.querySelector('[data-testid="muted"], [data-icon="muted"]'));
                      if (muted) wi += (c > 0 ? c : 1); else wd += c;
                    }
                    return { direct: Math.max(tDirect, clamp(wd)), indirect: clamp(wi) };
                  }
                  if (RECIPE === 'discord') {
                    var dd = sumCounts(qAll('[class*="numberBadge"]'), false);
                    var di = Math.max(/^\s*[•●]/.test(title) ? 1 : 0, clamp(qAll('[class*="unreadImportant"], [class*="modeUnread"]').length));
                    return { direct: Math.max(tDirect, dd), indirect: di };
                  }
                  if (RECIPE === 'slack') {
                    var sd = sumCounts(qAll('.p-channel_sidebar__badge, [data-qa="channel_sidebar_badge"]'), false);
                    var si = Math.max(/^\s*[*!•]/.test(title) ? 1 : 0, clamp(qAll('.p-channel_sidebar__channel--unread, [data-qa="channel_sidebar_name_unread"]').length));
                    return { direct: Math.max(tDirect, sd), indirect: si };
                  }
                  if (RECIPE === 'teams') {
                    var tmd = sumCounts(qAll('[data-tid="app-bar-badge"], [data-tid*="unread-badge"], [class*="unread-badge"]'), false);
                    var tmi = clamp(qAll('[data-tid*="chat-list-item"][aria-label*="unread" i], [data-inp*="unread"]').length);
                    var directVal = Math.max(tDirect, tmd);
                    return { direct: directVal, indirect: directVal === 0 ? tmi : 0 };
                  }
                  var customNodes = qAll('[data-onechat-unread]');
                  var cd = 0;
                  for (var k = 0; k < customNodes.length; k++) {
                    cd += parsePosInt(customNodes[k].getAttribute('data-onechat-unread'));
                  }
                  return { direct: Math.max(tDirect, clamp(cd)), indirect: /^\s*[*•●]/.test(title) ? 1 : 0 };
                }

                var lastDirect = -1, lastIndirect = -1, timer = null;
                function reportNow() {
                  if (typeof window.__onechatSyncLayout === 'function') {
                    window.__onechatSyncLayout();
                  }
                  if (!bridge || typeof bridge.postBadge !== 'function') return;
                  var b = detectBadges();
                  if (b.direct === lastDirect && b.indirect === lastIndirect) return;
                  lastDirect = b.direct;
                  lastIndirect = b.indirect;
                  bridge.postBadge(NONCE, b.direct, b.indirect);
                }
                function scheduleReport() {
                  if (timer !== null) return;
                  timer = setTimeout(function() { timer = null; reportNow(); }, 400);
                }

                reportNow();
                if (typeof MutationObserver !== 'undefined' && document.documentElement) {
                  var obs = new MutationObserver(scheduleReport);
                  obs.observe(document.documentElement, {
                    subtree: true,
                    childList: true,
                    characterData: true,
                    attributes: true,
                    attributeFilter: ['class', 'aria-label', 'data-onechat-unread']
                  });
                }
                setInterval(reportNow, 1500);

                var NativeNotif = window.Notification;
                function OneChatNotification(title, options) {
                  var cleanTitle = String(title || '').trim();
                  var cleanBody = options && options.body ? String(options.body).trim() : '';
                  if (cleanTitle && bridge && typeof bridge.postNotification === 'function') {
                    bridge.postNotification(NONCE, cleanTitle, cleanBody);
                  }
                  this.title = cleanTitle;
                  this.body = cleanBody;
                  this.onclick = null;
                  this.onclose = null;
                }
                OneChatNotification.permission = 'granted';
                OneChatNotification.requestPermission = function(cb) {
                  if (typeof cb === 'function') cb('granted');
                  return Promise.resolve('granted');
                };
                if (NativeNotif && NativeNotif.prototype) {
                  OneChatNotification.prototype = Object.create(NativeNotif.prototype);
                }
                OneChatNotification.prototype.close = function() {};
                window.Notification = OneChatNotification;
              } catch (err) {}
            })();
        """.trimIndent()

        slot.webView.evaluateJavascript(script, null)
    }

    private fun buildDesktopFocusCss(recipeId: String, showChatList: Boolean): String {
        val baseCss = """
            html, body, #app, #root {
              min-width: 0 !important;
              max-width: 100vw !important;
              width: 100vw !important;
              overflow-x: hidden !important;
            }
        """.trimIndent()

        val recipeCss = when (recipeId) {
            "zalo" -> if (showChatList) {
                """
                #sidebarNav, nav[class*="nav"] { width: 48px !important; min-width: 48px !important; }
                #contact-search, #conversationListId, [class*="conv-list"], aside {
                  width: calc(100vw - 48px) !important;
                  max-width: calc(100vw - 48px) !important;
                  flex: 1 1 auto !important;
                }
                #chatView, main, [class*="chat-box-container"] {
                  display: none !important;
                }
                """.trimIndent()
            } else {
                """
                #sidebarNav, #contact-search, #conversationListId, [class*="conv-list"], aside {
                  display: none !important;
                }
                #chatView, main, [class*="chat-box-container"] {
                  width: 100vw !important;
                  max-width: 100vw !important;
                  min-width: 0 !important;
                  flex: 1 1 100vw !important;
                }
                """.trimIndent()
            }

            "whatsapp" -> if (showChatList) {
                """
                #app > div > div, .two, ._aigs { min-width: 0 !important; width: 100vw !important; }
                #side, header + div, [data-testid="chat-list"] {
                  width: 100vw !important;
                  max-width: 100vw !important;
                  flex: 1 1 100vw !important;
                }
                #main { display: none !important; }
                """.trimIndent()
            } else {
                """
                #app > div > div, .two, ._aigs { min-width: 0 !important; width: 100vw !important; }
                #side { display: none !important; }
                #main {
                  width: 100vw !important;
                  max-width: 100vw !important;
                  min-width: 0 !important;
                  flex: 1 1 100vw !important;
                }
                """.trimIndent()
            }

            "messenger" -> if (showChatList) {
                """
                [role="navigation"] {
                  width: 100vw !important;
                  max-width: 100vw !important;
                  min-width: 0 !important;
                }
                [role="main"] { display: none !important; }
                """.trimIndent()
            } else {
                """
                [role="navigation"] { display: none !important; }
                [role="main"] {
                  width: 100vw !important;
                  max-width: 100vw !important;
                  min-width: 0 !important;
                }
                """.trimIndent()
            }

            "teams" -> if (showChatList) {
                """
                [data-tid="app-bar"] { width: 48px !important; min-width: 48px !important; }
                [data-tid="left-rail"], nav[aria-label*="Chat" i] {
                  width: calc(100vw - 48px) !important;
                  max-width: calc(100vw - 48px) !important;
                }
                main, [role="main"] { display: none !important; }
                """.trimIndent()
            } else {
                """
                [data-tid="left-rail"] { display: none !important; }
                main, [role="main"] {
                  width: 100vw !important;
                  max-width: 100vw !important;
                  min-width: 0 !important;
                }
                """.trimIndent()
            }

            else -> ""
        }

        return "$baseCss\n$recipeCss"
    }

    // -------------------------------------------------------------------------
    // Nonce-Authenticated @JavascriptInterface
    // -------------------------------------------------------------------------

    inner class OneChatJsBridge(
        private val serviceId: String,
        private val expectedNonce: String,
    ) {
        private fun isAuthorized(candidateNonce: String?): Boolean {
            if (candidateNonce.isNullOrEmpty()) return false
            return MessageDigest.isEqual(
                candidateNonce.toByteArray(Charsets.UTF_8),
                expectedNonce.toByteArray(Charsets.UTF_8),
            )
        }

        @JavascriptInterface
        fun postBadge(nonce: String?, direct: Int, indirect: Int) {
            if (!isAuthorized(nonce)) return
            mainHandler.post {
                onBadgeReported(serviceId, direct, indirect)
            }
        }

        @JavascriptInterface
        fun postNotification(nonce: String?, title: String?, body: String?) {
            if (!isAuthorized(nonce)) return
            val cleanTitle = title?.trim() ?: return
            if (cleanTitle.isEmpty()) return
            val cleanBody = body?.trim() ?: ""
            mainHandler.post {
                onNotificationReported(serviceId, cleanTitle, cleanBody)
            }
        }

        @JavascriptInterface
        fun postCapturedImageBase64(
            nonce: String?,
            dataUrlOrBase64: String?,
            mimeType: String?,
            suggestedName: String?,
        ) {
            if (!isAuthorized(nonce)) return
            val raw = dataUrlOrBase64?.trim() ?: return
            if (raw.isEmpty()) return
            val serviceName = descriptors[serviceId]?.name ?: "Chat"
            ioExecutor.execute {
                try {
                    val b64 = raw.substringAfter("base64,", raw)
                    val bytes = Base64.decode(b64, Base64.DEFAULT)
                    if (bytes.isEmpty()) return@execute
                    shelfManager.addBytesToShelf(
                        fileName = suggestedName?.ifBlank { "chat_image.png" } ?: "chat_image.png",
                        mimeType = mimeType?.ifBlank { "image/png" } ?: "image/png",
                        bytes = bytes,
                        sourceName = serviceName,
                        sourceServiceId = serviceId,
                        autoArm = true,
                    )
                    shelfManager.showToast("Saved to Shared Shelf (Ready for 1-Tap Attach)")
                } catch (_: Exception) {
                    shelfManager.showToast("Could not save image to Shared Shelf")
                }
            }
        }
    }

    // -------------------------------------------------------------------------
    // Helpers
    // -------------------------------------------------------------------------

    private fun destroySlot(serviceId: String) {
        val slot = slots.remove(serviceId) ?: return
        try {
            slot.webView.stopLoading()
            slot.webView.removeJavascriptInterface(JS_BRIDGE_NAME)
            slot.webView.webChromeClient = null
            (slot.webView.parent as? ViewGroup)?.removeView(slot.webView)
            slot.webView.loadUrl("about:blank")
            slot.webView.clearHistory()
            slot.webView.destroy()
        } catch (_: Exception) {
            // Ignore WebView teardown race
        }
    }

    private fun clearDefaultWebViewStorageFallback() {
        try {
            WebStorage.getInstance().deleteAllData()
            CookieManager.getInstance().flush()
        } catch (_: Exception) {
            // Ignore fallback error
        }
    }

    private fun emitHibernationSnapshot() {
        val json = JSONObject()
        for ((id, flag) in hibernated.entries) {
            json.put(id, flag)
        }
        mainHandler.post {
            onHibernationChanged(json)
        }
    }

    private fun openExternalHttpsBrowser(url: String) {
        try {
            val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url))
            activity.startActivity(intent)
        } catch (_: Exception) {
            // Ignore missing browser handler
        }
    }

    companion object {
        private const val JS_BRIDGE_NAME = "__onechatBridge"
        private const val MAX_CACHED_WEBVIEWS = 8
        private const val DESKTOP_CHROME_UA =
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"

        private val COMMON_AUTH_HOST_SUFFIXES = listOf(
            "microsoftonline.com",
            "microsoft.com",
            "cloud.microsoft",
            "live.com",
            "office.com",
            "office365.com",
            "microsoft365.com",
            "sharepoint.com",
            "skype.com",
            "msauth.net",
            "msftauth.net",
            "windows.net",
            "accounts.google.com",
            "facebook.com",
            "messenger.com",
            "zalo.me",
            "telegram.org",
            "whatsapp.com",
            "discord.com",
            "slack.com",
            "appleid.apple.com",
            "auth0.com",
            "okta.com",
            "oktapreview.com",
            "duosecurity.com",
            "onelogin.com",
            "pingidentity.com",
            "cloudflareaccess.com",
        )

        fun inferEffectiveRecipeId(recipeId: String, serviceUrl: String?): String {
            if (recipeId != "custom" || serviceUrl.isNullOrBlank()) return recipeId
            return try {
                val host = Uri.parse(serviceUrl.trim()).host?.lowercase() ?: return recipeId
                if (
                    host == "teams.cloud.microsoft" ||
                    host.endsWith(".teams.cloud.microsoft") ||
                    host == "teams.microsoft.com" ||
                    host.endsWith(".teams.microsoft.com") ||
                    host == "teams.live.com"
                ) {
                    "teams"
                } else {
                    recipeId
                }
            } catch (_: Exception) {
                recipeId
            }
        }

        fun isAuthOrInternalPopupUrl(
            candidateUrl: String,
            serviceUrl: String,
            recipeId: String,
        ): Boolean {
            if (!isSafeHttpUrl(candidateUrl)) return false
            return try {
                val targetUri = Uri.parse(candidateUrl.trim())
                val host = targetUri.host?.lowercase() ?: return false
                val svcHost = Uri.parse(serviceUrl.trim()).host?.lowercase() ?: ""
                if (svcHost.isNotEmpty() && (host == svcHost || host.endsWith(".$svcHost"))) {
                    return true
                }
                if (recipeId == "teams" && host.endsWith(".microsoft")) {
                    return true
                }
                if (COMMON_AUTH_HOST_SUFFIXES.any { host == it || host.endsWith(".$it") }) {
                    return true
                }
                val pathAndQuery = "${targetUri.path ?: ""}?${targetUri.query ?: ""}".lowercase()
                Regex("/(oauth2?|authorize|saml2?|adfs|signin|login|sso|auth)\\b")
                    .containsMatchIn(targetUri.path?.lowercase() ?: "") ||
                    Regex("[?&](client_id|response_type|samlrequest|redirect_uri)=")
                        .containsMatchIn(pathAndQuery)
            } catch (_: Exception) {
                false
            }
        }

        fun toProfileName(serviceId: String): String {
            val sanitized = serviceId.replace(Regex("[^A-Za-z0-9_]"), "_").take(64)
            return "service_$sanitized"
        }

        fun resolveDisplayMode(
            @Suppress("UNUSED_PARAMETER") recipeId: String,
            requestedMode: String?,
        ): String {
            if (
                requestedMode == "mobile-responsive" ||
                requestedMode == "desktop-focus" ||
                requestedMode == "desktop-pan"
            ) {
                return requestedMode
            }
            return "mobile-responsive"
        }

        fun requiresDesktopUa(
            recipeId: String,
            mode: String,
            forceCompat: Boolean = false,
        ): Boolean {
            if (mode == "desktop-focus" || mode == "desktop-pan" || forceCompat) {
                return true
            }
            return when (recipeId) {
                "zalo", "whatsapp", "messenger", "teams" -> true
                else -> false
            }
        }

        fun isPromoOrDownloadTrapUrl(
            candidateUrl: String,
            serviceUrl: String,
            recipeId: String,
        ): Boolean {
            if (!isSafeHttpUrl(candidateUrl)) return false
            return try {
                val targetUri = Uri.parse(candidateUrl.trim())
                val host = targetUri.host?.lowercase() ?: return false
                val path = targetUri.path?.lowercase() ?: ""
                val svcHost = Uri.parse(serviceUrl.trim()).host?.lowercase() ?: ""

                if (
                    host == "play.google.com" ||
                    host == "market.android.com" ||
                    host == "apps.apple.com" ||
                    host == "itunes.apple.com" ||
                    host == "apps.microsoft.com"
                ) {
                    return true
                }

                if (recipeId == "zalo" || svcHost == "chat.zalo.me") {
                    if (host == "zalo.me" || host == "www.zalo.me") {
                        return true
                    }
                }

                if (recipeId == "whatsapp" || svcHost == "web.whatsapp.com") {
                    if (host == "whatsapp.com" || host == "www.whatsapp.com") {
                        return true
                    }
                }

                if (
                    recipeId == "messenger" ||
                    svcHost == "www.messenger.com" ||
                    svcHost == "messenger.com"
                ) {
                    if (host == "m.me" || host == "www.m.me") {
                        return true
                    }
                    if (
                        (host == "www.messenger.com" || host == "messenger.com") &&
                        (path.startsWith("/desktop") ||
                            path.startsWith("/mobile") ||
                            path.startsWith("/download") ||
                            path.startsWith("/app"))
                    ) {
                        return true
                    }
                    if (
                        host.endsWith("facebook.com") &&
                        (path.startsWith("/unsupportedbrowser") ||
                            path.startsWith("/mobileprotection"))
                    ) {
                        return true
                    }
                }

                if (
                    recipeId == "teams" ||
                    svcHost == "teams.cloud.microsoft" ||
                    svcHost == "teams.microsoft.com"
                ) {
                    if (host == "aka.ms") {
                        return true
                    }
                    if (
                        (host == "microsoft.com" || host == "www.microsoft.com") &&
                        (path.contains("microsoft-teams") || path.contains("download"))
                    ) {
                        return true
                    }
                    if (
                        (host == "teams.microsoft.com" ||
                            host == "teams.cloud.microsoft" ||
                            host == "teams.live.com") &&
                        (path.startsWith("/downloads") ||
                            path.startsWith("/download") ||
                            path.startsWith("/mobile-app") ||
                            path.startsWith("/get-app"))
                    ) {
                        return true
                    }
                }

                if (recipeId == "discord" && host == "discord.com" && path.startsWith("/download")) {
                    return true
                }
                if (
                    recipeId == "slack" &&
                    (host == "slack.com" || host == "www.slack.com") &&
                    path.startsWith("/downloads")
                ) {
                    return true
                }
                false
            } catch (_: Exception) {
                false
            }
        }

        fun isSameServiceChatHost(
            currentUrl: String,
            serviceUrl: String,
            recipeId: String,
        ): Boolean {
            if (!isSafeHttpUrl(currentUrl) || !isSafeHttpUrl(serviceUrl)) return false
            if (isPromoOrDownloadTrapUrl(currentUrl, serviceUrl, recipeId)) return false
            return try {
                val currUri = Uri.parse(currentUrl.trim())
                val svcUri = Uri.parse(serviceUrl.trim())
                val currHost = currUri.host?.lowercase() ?: return false
                val svcHost = svcUri.host?.lowercase() ?: return false
                val currPath = currUri.path?.lowercase() ?: ""
                if (
                    currPath.startsWith("/login") ||
                    currPath.startsWith("/signin") ||
                    currPath.contains("/oauth") ||
                    currPath.contains("/authorize") ||
                    currPath.contains("/unsupported") ||
                    currPath.contains("/error")
                ) {
                    return false
                }
                if (recipeId == "teams") {
                    return currHost == "teams.cloud.microsoft" ||
                        currHost == "teams.microsoft.com" ||
                        currHost == "teams.live.com"
                }
                currHost == svcHost
            } catch (_: Exception) {
                false
            }
        }

        fun isSafeHttpUrl(rawUrl: String?): Boolean {
            if (rawUrl.isNullOrBlank()) return false
            return try {
                val uri = Uri.parse(rawUrl.trim())
                val scheme = uri.scheme?.lowercase()
                (scheme == "https" || scheme == "http") && !uri.host.isNullOrBlank()
            } catch (_: Exception) {
                false
            }
        }
    }
}
