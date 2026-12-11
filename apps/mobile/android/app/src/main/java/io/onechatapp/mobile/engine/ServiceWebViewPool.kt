package io.onechatapp.mobile.engine

import android.annotation.SuppressLint
import android.content.ComponentCallbacks2
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Rect
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.os.Message
import android.util.Base64
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.webkit.ClientCertRequest
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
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
    private val appLinkManager: NativeAppLinkManager,
    private val onBadgeReported: (serviceId: String, direct: Int, indirect: Int) -> Unit,
    private val onNotificationReported: (serviceId: String, title: String, body: String) -> Unit,
    private val onHibernationChanged: (hibernatedMap: JSONObject) -> Unit,
    private val onAuthStateChanged: (serviceId: String, authenticated: Boolean) -> Unit = { _, _ -> },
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
        var mobileResponsivePane: String = "list",
        var activeFindQuery: String = "",
        var forceDesktopUaForCompat: Boolean = false,
        var lastTrapRecoveryAtMs: Long = 0L,
        var usedTeamsComFallback: Boolean = false,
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
    private val lastKnownAuthStates = ConcurrentHashMap<String, Boolean>()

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
        if (serviceStageLayout.visibility != View.VISIBLE) return false
        if (slot.appliedMode == "mobile-responsive" && slot.mobileResponsivePane == "chat") {
            return true
        }
        return slot.webView.canGoBack()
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
        if (slot.appliedMode == "mobile-responsive" && slot.mobileResponsivePane == "chat") {
            slot.mobileResponsivePane = "list"
            slot.webView.evaluateJavascript(
                "(function(){ if (typeof window.__onechatGoBackToList === 'function') { window.__onechatGoBackToList(); } else { window.__onechatMobilePane = 'list'; if (typeof window.__onechatSyncLayout === 'function') window.__onechatSyncLayout(); } })();",
                null,
            )
            return true
        }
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

    /**
     * Captures the active service's live login QR code or phone pairing code with smart polling,
     * automatic Telegram Desktop-UA QR activation, and crisp `<svg>`/`<canvas>`/`<img>` rasterization.
     */
    fun captureServiceLoginQr(
        serviceId: String,
        modeHint: String = "auto",
        onResult: (JSONObject) -> Unit,
    ) {
        val runCapture = {
            val slot = slots[serviceId] ?: ensureSlot(serviceId)
            val descriptor = descriptors[serviceId]
            if (slot == null || descriptor == null) {
                onResult(
                    JSONObject()
                        .put("ok", false)
                        .put("authenticated", false)
                        .put("error", "Service WebView is not active."),
                )
            } else {
                // Ensure active WebView is attached and laid out (even if overlayActive == true)
                if (slot.webView.parent == null || slot.webView.width <= 0) {
                    applyStageVisibilityAndBounds()
                }

                val normalizedHint = modeHint.trim().lowercase().ifEmpty { "auto" }
                var reloadedForTelegramQr = false
                if (
                    descriptor.recipeId == "telegram" &&
                    normalizedHint == "qr" &&
                    slot.webView.settings.userAgentString != DESKTOP_CHROME_UA
                ) {
                    slot.forceDesktopUaForCompat = true
                    configureWebSettings(
                        webView = slot.webView,
                        recipeId = "telegram",
                        mode = slot.appliedMode,
                        zoomFactor = descriptor.zoomFactor,
                        forceCompat = true,
                    )
                    slot.webView.loadUrl(descriptor.url)
                    reloadedForTelegramQr = true
                }

                val maxAttempts = if (reloadedForTelegramQr) 12 else 10
                val initialDelayMs = if (reloadedForTelegramQr) 950L else 0L

                fun pollAttempt(attempt: Int) {
                    val activeSlot = slots[serviceId]
                    val activeDesc = descriptors[serviceId]
                    if (activeSlot == null || activeDesc == null) {
                        onResult(
                            JSONObject()
                                .put("ok", false)
                                .put("authenticated", false)
                                .put("error", "Service WebView is not active."),
                        )
                        return
                    }

                    val shouldToggle = (normalizedHint == "qr" || normalizedHint == "phone-code") &&
                        (attempt % 2 == 0 || (reloadedForTelegramQr && attempt == 2))
                    val probeScript = buildLoginQrProbeScript(
                        recipeId = activeDesc.recipeId,
                        modeHint = normalizedHint,
                        performToggle = shouldToggle,
                    )

                    activeSlot.webView.evaluateJavascript(probeScript) { raw ->
                        val probeData = decodeEvaluateJsJson(raw)
                        val isAuth = probeData?.optBoolean("authenticated", false) == true
                        val pageUrl = probeData?.optString("pageUrl", "")
                            ?.trim()
                            ?.takeIf { it.isNotEmpty() && it != "null" }
                            ?: activeSlot.webView.url

                        if (isAuth) {
                            lastKnownAuthStates[serviceId] = true
                            onAuthStateChanged(serviceId, true)
                            val out = JSONObject()
                                .put("ok", true)
                                .put("authenticated", true)
                            if (!pageUrl.isNullOrBlank()) {
                                out.put("pageUrl", pageUrl)
                            }
                            onResult(out)
                            return@evaluateJavascript
                        }

                        val directDataUrl = probeData?.optString("directDataUrl", "")
                            ?.takeIf { it.startsWith("data:image/") }
                        val pairingCode = probeData?.optString("pairingCode", "")
                            ?.trim()
                            ?.takeIf { it.isNotEmpty() && it != "null" }
                        val svgRasterizing = probeData?.optBoolean("svgRasterizing", false) == true
                        val clickedToggle = probeData?.optBoolean("clickedToggle", false) == true
                        val qrTag = probeData?.optString("qrTag", "")?.uppercase() ?: ""
                        val rectObj = probeData?.optJSONObject("rect")
                        val dpr = probeData?.optDouble("dpr", 1.0)
                            ?.takeIf { !it.isNaN() && it > 0.0 } ?: 1.0

                        // Immediate success when direct rasterized QR or pairing code is ready;
                        // also attach fallback Skia crop when a bounding rect is known.
                        if (!directDataUrl.isNullOrBlank() || !pairingCode.isNullOrBlank()) {
                            val out = JSONObject()
                                .put("ok", true)
                                .put("authenticated", false)
                            if (!directDataUrl.isNullOrBlank()) {
                                out.put("qrImageDataUrl", directDataUrl)
                                if (rectObj != null) {
                                    val fallbackCrop = captureWebViewQrBitmapDataUrl(
                                        activeSlot.webView,
                                        rectObj,
                                        dpr,
                                    )
                                    if (!fallbackCrop.isNullOrBlank()) {
                                        out.put("fallbackQrImageDataUrl", fallbackCrop)
                                    }
                                }
                            }
                            if (!pairingCode.isNullOrBlank()) {
                                out.put("pairingCode", pairingCode)
                            }
                            if (!pageUrl.isNullOrBlank()) {
                                out.put("pageUrl", pageUrl)
                            }
                            onResult(out)
                            return@evaluateJavascript
                        }

                        // For SVG QRs (e.g. Telegram qr-code-styling <clipPath>), capture exact
                        // Skia-rendered WebView pixels after one paint frame so center sticker
                        // hiding and white background take effect cleanly.
                        if (qrTag == "SVG" && rectObj != null && !clickedToggle) {
                            mainHandler.postDelayed({
                                val liveSlot = slots[serviceId]
                                val cropped = if (liveSlot != null) {
                                    captureWebViewQrBitmapDataUrl(liveSlot.webView, rectObj, dpr)
                                } else {
                                    null
                                }
                                if (!cropped.isNullOrBlank()) {
                                    val out = JSONObject()
                                        .put("ok", true)
                                        .put("authenticated", false)
                                        .put("qrImageDataUrl", cropped)
                                    if (!pageUrl.isNullOrBlank()) {
                                        out.put("pageUrl", pageUrl)
                                    }
                                    onResult(out)
                                } else if (attempt < maxAttempts - 1) {
                                    mainHandler.postDelayed({ pollAttempt(attempt + 1) }, 450L)
                                } else {
                                    val failOut = JSONObject()
                                        .put("ok", false)
                                        .put("authenticated", false)
                                        .put(
                                            "error",
                                            "Login QR code is still loading in WebView. Wait 2 seconds and tap Refresh QR.",
                                        )
                                    if (!pageUrl.isNullOrBlank()) {
                                        failOut.put("pageUrl", pageUrl)
                                    }
                                    onResult(failOut)
                                }
                            }, 90L)
                            return@evaluateJavascript
                        }

                        // Keep polling while QR token loads, toggle settles, or SVG rasterizes
                        val isFinalAttempt = attempt >= maxAttempts - 1
                        if (!isFinalAttempt && (svgRasterizing || clickedToggle || rectObj == null || attempt < 2)) {
                            mainHandler.postDelayed({ pollAttempt(attempt + 1) }, 450L)
                            return@evaluateJavascript
                        }

                        // Fallback: crop the detected QR element rect from live WebView canvas
                        if (rectObj != null) {
                            val cropped = captureWebViewQrBitmapDataUrl(activeSlot.webView, rectObj, dpr)
                            if (!cropped.isNullOrBlank()) {
                                val out = JSONObject()
                                    .put("ok", true)
                                    .put("authenticated", false)
                                    .put("qrImageDataUrl", cropped)
                                if (!pageUrl.isNullOrBlank()) {
                                    out.put("pageUrl", pageUrl)
                                }
                                onResult(out)
                                return@evaluateJavascript
                            }
                        }

                        if (!isFinalAttempt) {
                            mainHandler.postDelayed({ pollAttempt(attempt + 1) }, 450L)
                            return@evaluateJavascript
                        }

                        val failOut = JSONObject()
                            .put("ok", false)
                            .put("authenticated", false)
                            .put("error", "Login QR code is still loading in WebView. Wait 2 seconds and tap Refresh QR.")
                        if (!pageUrl.isNullOrBlank()) {
                            failOut.put("pageUrl", pageUrl)
                        }
                        onResult(failOut)
                    }
                }

                if (initialDelayMs > 0L) {
                    mainHandler.postDelayed({ pollAttempt(0) }, initialDelayMs)
                } else {
                    pollAttempt(0)
                }
            }
        }

        if (Looper.myLooper() == Looper.getMainLooper()) {
            runCapture()
        } else {
            mainHandler.post { runCapture() }
        }
    }

    /**
     * Switches Telegram Web to its phone-number login view so the user can receive a 5-digit
     * login code directly in their installed Telegram app notification.
     */
    fun switchTelegramToPhoneLogin(
        serviceId: String,
        onResult: (JSONObject) -> Unit,
    ) {
        switchServiceLoginMethod(serviceId, "phone", onResult)
    }

    /**
     * Switches a service's active sign-in flow:
     * - `"phone"`: clicks Telegram's "Log in by phone Number" button inside `web.telegram.org/a/`.
     * - `"qr"`: clicks the QR login toggle (Telegram / Zalo).
     * - `"teams-com"`: navigates Microsoft Teams to `https://teams.microsoft.com/v2/`.
     */
    fun switchServiceLoginMethod(
        serviceId: String,
        method: String,
        onResult: (JSONObject) -> Unit,
    ) {
        val runSwitch = {
            val slot = slots[serviceId] ?: ensureSlot(serviceId)
            val descriptor = descriptors[serviceId]
            val normalizedMethod = method.trim().lowercase()
            if (slot == null || descriptor == null) {
                onResult(
                    JSONObject()
                        .put("ok", false)
                        .put("error", "Service WebView is not active."),
                )
            } else if (normalizedMethod == "teams-com") {
                slot.usedTeamsComFallback = true
                descriptor.url = TEAMS_COM_FALLBACK_URL
                slot.webView.stopLoading()
                slot.webView.loadUrl(TEAMS_COM_FALLBACK_URL)
                onResult(
                    JSONObject()
                        .put("ok", true)
                        .put("url", TEAMS_COM_FALLBACK_URL),
                )
            } else if (normalizedMethod == "phone" || normalizedMethod == "qr") {
                val modeJson = JSONObject.quote(normalizedMethod)
                val script = """
                    (function() {
                      try {
                        var mode = $modeJson;
                        function isShown(el) {
                          if (!el) return false;
                          var st = window.getComputedStyle(el);
                          if (!st || st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity || '1') === 0) return false;
                          var r = el.getBoundingClientRect();
                          return r.width >= 16 && r.height >= 16;
                        }
                        if (mode === 'phone') {
                          if (document.querySelector('input#sign-in-phone-number, input[type="tel"], input[inputmode="tel"]')) {
                            return JSON.stringify({ ok: true, alreadyActive: true });
                          }
                        }
                        var nodes = document.querySelectorAll('button, a, [role="button"], [role="tab"], span');
                        for (var i = 0; i < nodes.length; i++) {
                          var el = nodes[i];
                          if (!isShown(el)) continue;
                          var txt = (el.textContent || '').trim();
                          if (!txt || txt.length > 80) continue;
                          var matched = false;
                          if (mode === 'phone') {
                            matched = /(log\s*in\s*by\s*phone\s*number|sign\s*in\s*by\s*phone|đăng\s*nhập\s*bằng\s*số\s*điện\s*thoại)/i.test(txt);
                          } else if (mode === 'qr') {
                            matched = /(log\s*in\s*by\s*qr\s*code|đăng\s*nhập\s*bằng\s*mã\s*qr|với\s*mã\s*qr|mã\s*qr)/i.test(txt);
                          }
                          if (matched) {
                            el.click();
                            return JSON.stringify({ ok: true, clicked: true });
                          }
                        }
                        return JSON.stringify({ ok: false });
                      } catch (err) {
                        return JSON.stringify({ ok: false });
                      }
                    })();
                """.trimIndent()
                slot.webView.evaluateJavascript(script) { raw ->
                    val data = decodeEvaluateJsJson(raw)
                    val ok = data?.optBoolean("ok", false) == true
                    onResult(JSONObject().put("ok", ok))
                }
            } else {
                onResult(
                    JSONObject()
                        .put("ok", false)
                        .put("error", "Unsupported login method: $normalizedMethod"),
                )
            }
        }

        if (Looper.myLooper() == Looper.getMainLooper()) {
            runSwitch()
        } else {
            mainHandler.post { runSwitch() }
        }
    }

    /**
     * Automates WhatsApp Web's "Link with phone number" flow by entering the user's international
     * phone number, submitting "Next", polling for the 8-character pairing code (`XXXX-XXXX`),
     * and copying it to the Android clipboard.
     */
    fun submitWhatsAppPhonePairing(
        serviceId: String,
        phoneNumber: String,
        onResult: (JSONObject) -> Unit,
    ) {
        val runSubmit = {
            val slot = slots[serviceId] ?: ensureSlot(serviceId)
            val cleanPhone = phoneNumber.trim().replace(Regex("[^+0-9]"), "")
            val digitCount = cleanPhone.count { it.isDigit() }
            if (slot == null) {
                onResult(
                    JSONObject()
                        .put("ok", false)
                        .put("error", "Service WebView is not active."),
                )
            } else if (digitCount < 7) {
                onResult(
                    JSONObject()
                        .put("ok", false)
                        .put("error", "Enter a valid phone number with country code (e.g. +84912345678)."),
                )
            } else {
                if (slot.webView.parent == null || slot.webView.width <= 0) {
                    applyStageVisibilityAndBounds()
                }
                val normalizedPhone = if (cleanPhone.startsWith("+")) cleanPhone else "+$cleanPhone"

                fun pollForPairingCode(attempt: Int) {
                    val activeSlot = slots[serviceId]
                    if (activeSlot == null) {
                        onResult(JSONObject().put("ok", false).put("error", "Service WebView is not active."))
                        return
                    }
                    val probeScript = buildLoginQrProbeScript(
                        recipeId = "whatsapp",
                        modeHint = "phone-code",
                        performToggle = false,
                    )
                    activeSlot.webView.evaluateJavascript(probeScript) { raw ->
                        val data = decodeEvaluateJsJson(raw)
                        if (data?.optBoolean("authenticated", false) == true) {
                            lastKnownAuthStates[serviceId] = true
                            onAuthStateChanged(serviceId, true)
                            onResult(
                                JSONObject()
                                    .put("ok", false)
                                    .put("error", "WhatsApp is already signed in inside OneChatApp."),
                            )
                            return@evaluateJavascript
                        }
                        val code = data?.optString("pairingCode", "")
                            ?.trim()
                            ?.takeIf { it.isNotEmpty() && it != "null" }
                        if (!code.isNullOrBlank()) {
                            appLinkManager.copyPairingCode(code)
                            onResult(
                                JSONObject()
                                    .put("ok", true)
                                    .put("pairingCode", code),
                            )
                            return@evaluateJavascript
                        }
                        if (attempt < 13) {
                            mainHandler.postDelayed({ pollForPairingCode(attempt + 1) }, 500L)
                        } else {
                            onResult(
                                JSONObject()
                                    .put("ok", false)
                                    .put("error", "Could not retrieve 8-character code from WhatsApp Web. Verify the country code and try again."),
                            )
                        }
                    }
                }

                fun fillPhoneAndSubmit(inputAttempt: Int) {
                    val activeSlot = slots[serviceId]
                    if (activeSlot == null) {
                        onResult(JSONObject().put("ok", false).put("error", "Service WebView is not active."))
                        return
                    }
                    val fillScript = buildWhatsAppPhoneFillScript(normalizedPhone)
                    activeSlot.webView.evaluateJavascript(fillScript) { raw ->
                        val data = decodeEvaluateJsJson(raw)
                        val status = data?.optString("status", "") ?: ""
                        when (status) {
                            "authenticated" -> {
                                lastKnownAuthStates[serviceId] = true
                                onAuthStateChanged(serviceId, true)
                                onResult(
                                    JSONObject()
                                        .put("ok", false)
                                        .put("error", "WhatsApp is already signed in inside OneChatApp."),
                                )
                            }
                            "code-ready" -> {
                                val code = data?.optString("pairingCode", "")?.trim()
                                if (!code.isNullOrBlank()) {
                                    appLinkManager.copyPairingCode(code)
                                    onResult(JSONObject().put("ok", true).put("pairingCode", code))
                                } else {
                                    mainHandler.postDelayed({ pollForPairingCode(0) }, 500L)
                                }
                            }
                            "submitted" -> {
                                mainHandler.postDelayed({ pollForPairingCode(0) }, 600L)
                            }
                            "clicked-toggle", "waiting-input" -> {
                                if (inputAttempt < 5) {
                                    mainHandler.postDelayed({ fillPhoneAndSubmit(inputAttempt + 1) }, 500L)
                                } else {
                                    onResult(
                                        JSONObject()
                                            .put("ok", false)
                                            .put("error", "WhatsApp phone input did not appear. Open WhatsApp view and tap Link with phone number."),
                                    )
                                }
                            }
                            else -> {
                                if (inputAttempt < 3) {
                                    mainHandler.postDelayed({ fillPhoneAndSubmit(inputAttempt + 1) }, 500L)
                                } else {
                                    onResult(
                                        JSONObject()
                                            .put("ok", false)
                                            .put("error", "Could not submit phone number on WhatsApp Web."),
                                    )
                                }
                            }
                        }
                    }
                }

                fillPhoneAndSubmit(0)
            }
        }

        if (Looper.myLooper() == Looper.getMainLooper()) {
            runSubmit()
        } else {
            mainHandler.post { runSubmit() }
        }
    }

    private fun buildWhatsAppPhoneFillScript(phoneNumber: String): String {
        val phoneJson = JSONObject.quote(phoneNumber)
        return """
            (function() {
              try {
                if (document.querySelector('#pane-side, #side, #main')) {
                  return JSON.stringify({ status: 'authenticated' });
                }

                var linkCodeEl = document.querySelector('[data-link-code]');
                if (linkCodeEl) {
                  var rawCode = (linkCodeEl.getAttribute('data-link-code') || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
                  if (rawCode.length === 8) {
                    return JSON.stringify({ status: 'code-ready', pairingCode: rawCode.slice(0, 4) + '-' + rawCode.slice(4) });
                  }
                }

                function isShown(el) {
                  if (!el) return false;
                  var st = window.getComputedStyle(el);
                  if (!st || st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity || '1') === 0) return false;
                  var r = el.getBoundingClientRect();
                  return r.width > 10 && r.height > 10;
                }

                var inputSelectors = [
                  'input[type="tel"]',
                  'input[inputmode="tel"]',
                  'input[aria-label*="phone" i]',
                  'input[aria-label*="number" i]',
                  'input[placeholder*="phone" i]',
                  'input[type="text"]'
                ];
                var phoneInput = null;
                for (var s = 0; s < inputSelectors.length && !phoneInput; s++) {
                  var candidates = document.querySelectorAll(inputSelectors[s]);
                  for (var c = 0; c < candidates.length; c++) {
                    if (isShown(candidates[c]) && !candidates[c].disabled && !candidates[c].readOnly) {
                      phoneInput = candidates[c];
                      break;
                    }
                  }
                }

                if (!phoneInput) {
                  var triggers = document.querySelectorAll('button, a, [role="button"], span');
                  for (var i = 0; i < triggers.length; i++) {
                    var el = triggers[i];
                    if (!isShown(el)) continue;
                    var txt = (el.textContent || '').trim();
                    if (txt && txt.length <= 64 && /link\s*with\s*phone\s*number|log\s*in\s*with\s*phone\s*number|liên\s*kết\s*bằng\s*số\s*điện\s*thoại/i.test(txt)) {
                      el.click();
                      return JSON.stringify({ status: 'clicked-toggle' });
                    }
                  }
                  return JSON.stringify({ status: 'waiting-input' });
                }

                var targetVal = $phoneJson;
                phoneInput.focus();
                var proto = window.HTMLInputElement && window.HTMLInputElement.prototype;
                var setter = proto ? Object.getOwnPropertyDescriptor(proto, 'value') : null;
                if (setter && typeof setter.set === 'function') {
                  setter.set.call(phoneInput, targetVal);
                } else {
                  phoneInput.value = targetVal;
                }
                phoneInput.dispatchEvent(new Event('input', { bubbles: true }));
                phoneInput.dispatchEvent(new Event('change', { bubbles: true }));

                var nextBtn = null;
                var buttons = document.querySelectorAll('button, [role="button"]');
                for (var b = 0; b < buttons.length; b++) {
                  var btn = buttons[b];
                  if (!isShown(btn) || btn.disabled) continue;
                  var btxt = (btn.textContent || '').trim();
                  if (/^(next|tiếp|tiếp tục|continue)$/i.test(btxt)) {
                    nextBtn = btn;
                    break;
                  }
                }
                if (nextBtn) {
                  setTimeout(function() { try { nextBtn.click(); } catch (_) {} }, 150);
                } else {
                  setTimeout(function() {
                    try {
                      phoneInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
                      phoneInput.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
                    } catch (_) {}
                  }, 150);
                }
                return JSON.stringify({ status: 'submitted' });
              } catch (err) {
                return JSON.stringify({ status: 'error' });
              }
            })();
        """.trimIndent()
    }

    private fun captureWebViewQrBitmapDataUrl(
        webView: WebView,
        rectObj: JSONObject?,
        dpr: Double,
    ): String? {
        val viewW = webView.width
        val viewH = webView.height
        if (viewW <= 0 || viewH <= 0) return null

        var fullBitmap: Bitmap? = null
        var outBitmap: Bitmap? = null
        return try {
            fullBitmap = Bitmap.createBitmap(viewW, viewH, Bitmap.Config.ARGB_8888)
            Canvas(fullBitmap).apply {
                drawColor(Color.WHITE)
                webView.draw(this)
            }

            val cropRect = resolveQrCropRect(viewW, viewH, rectObj, dpr)
            val border = 32
            val cw = cropRect.width().coerceAtLeast(1)
            val ch = cropRect.height().coerceAtLeast(1)
            val maxSide = maxOf(cw, ch)
            val scale = when {
                maxSide < 320 -> 360f / maxSide.toFloat()
                maxSide > 640 -> 640f / maxSide.toFloat()
                else -> 1f
            }
            val destW = (cw * scale).roundToInt().coerceAtLeast(1)
            val destH = (ch * scale).roundToInt().coerceAtLeast(1)

            outBitmap = Bitmap.createBitmap(
                destW + border * 2,
                destH + border * 2,
                Bitmap.Config.ARGB_8888,
            )
            val outCanvas = Canvas(outBitmap)
            outCanvas.drawColor(Color.WHITE)
            val drawPaint = Paint().apply {
                isFilterBitmap = scale < 1f
            }
            outCanvas.drawBitmap(
                fullBitmap,
                cropRect,
                Rect(border, border, border + destW, border + destH),
                drawPaint,
            )

            val baos = ByteArrayOutputStream()
            outBitmap.compress(Bitmap.CompressFormat.PNG, 100, baos)
            val encoded = Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP)
            "data:image/png;base64,$encoded"
        } catch (_: Exception) {
            null
        } finally {
            fullBitmap?.recycle()
            outBitmap?.recycle()
        }
    }

    private fun resolveQrCropRect(
        viewW: Int,
        viewH: Int,
        rectObj: JSONObject?,
        dpr: Double,
    ): Rect {
        if (rectObj != null) {
            val scale = dpr.toFloat().coerceAtLeast(1.0f)
            val rx = (rectObj.optDouble("x", Double.NaN) * scale).takeIf { !it.isNaN() }?.roundToInt()
            val ry = (rectObj.optDouble("y", Double.NaN) * scale).takeIf { !it.isNaN() }?.roundToInt()
            val rw = (rectObj.optDouble("width", Double.NaN) * scale).takeIf { !it.isNaN() }?.roundToInt()
            val rh = (rectObj.optDouble("height", Double.NaN) * scale).takeIf { !it.isNaN() }?.roundToInt()
            if (rx != null && ry != null && rw != null && rh != null && rw >= 40 && rh >= 40) {
                val left = rx.coerceIn(0, (viewW - 1).coerceAtLeast(0))
                val top = ry.coerceIn(0, (viewH - 1).coerceAtLeast(0))
                val right = (rx + rw).coerceIn((left + 1).coerceAtMost(viewW), viewW)
                val bottom = (ry + rh).coerceIn((top + 1).coerceAtMost(viewH), viewH)
                if (right - left >= 40 && bottom - top >= 40) {
                    return Rect(left, top, right, bottom)
                }
            }
        }
        val side = minOf(viewW, viewH).coerceAtLeast(1)
        val left = ((viewW - side) / 2).coerceAtLeast(0)
        val top = ((viewH - side) / 2).coerceAtLeast(0)
        return Rect(left, top, left + side, top + side)
    }

    private fun decodeEvaluateJsJson(raw: String?): JSONObject? {
        if (raw.isNullOrBlank() || raw == "null") return null
        return try {
            val unwrapped = if (raw.startsWith("\"") && raw.endsWith("\"")) {
                JSONObject("{\"v\":$raw}").optString("v")
            } else {
                raw
            }
            JSONObject(unwrapped)
        } catch (_: Exception) {
            null
        }
    }

    private fun buildLoginQrProbeScript(
        recipeId: String,
        modeHint: String,
        performToggle: Boolean,
    ): String {
        val recipeJson = JSONObject.quote(recipeId)
        val hintJson = JSONObject.quote(modeHint)
        val toggleFlag = if (performToggle) "true" else "false"
        return """
            (function() {
              try {
                var recipe = $recipeJson;
                var modeHint = $hintJson;
                var shouldToggle = $toggleFlag;
                var clickedToggle = false;
                var svgRasterizing = false;
                var host = (location.hostname || '').toLowerCase();

                function detectAuth(r) {
                  if (r === 'telegram') {
                    return !!document.querySelector('#LeftColumn, .chat-list, .ChatFolders, [class*="chat-list"]');
                  }
                  if (r === 'zalo') {
                    return !!document.querySelector('#sidebarNav, #conversationListId, #chatView');
                  }
                  if (r === 'whatsapp') {
                    return !!document.querySelector('#pane-side, #side, #main');
                  }
                  if (r === 'messenger') {
                    return !!(document.querySelector('[role="navigation"]') && document.querySelector('[role="main"]'));
                  }
                  if (r === 'teams') {
                    return !!document.querySelector('[data-tid="app-bar"], [data-tid="left-rail"], [data-tid*="chat-list"]');
                  }
                  if (r === 'discord') {
                    return !!document.querySelector('[class*="guilds"], [aria-label*="Servers" i]');
                  }
                  if (r === 'slack') {
                    return !!document.querySelector('.p-client_workspace, [data-qa="channel_sidebar"]');
                  }
                  return false;
                }

                var isAuthenticated = detectAuth(recipe);
                if (isAuthenticated) {
                  return JSON.stringify({
                    authenticated: true,
                    clickedToggle: false,
                    svgRasterizing: false,
                    rect: null,
                    dpr: window.devicePixelRatio || 1,
                    directDataUrl: null,
                    pairingCode: null,
                    pageUrl: location.href
                  });
                }

                function isVisible(el, minSize) {
                  if (!el) return false;
                  var st = window.getComputedStyle(el);
                  if (!st || st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity || '1') === 0) {
                    return false;
                  }
                  var r = el.getBoundingClientRect();
                  var threshold = minSize || 16;
                  return r.width >= threshold && r.height >= threshold;
                }

                var pairingCode = null;
                var linkCodeEl = document.querySelector('[data-link-code]');
                if (linkCodeEl) {
                  var rawCode = (linkCodeEl.getAttribute('data-link-code') || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
                  if (rawCode.length === 8) {
                    pairingCode = rawCode.slice(0, 4) + '-' + rawCode.slice(4);
                  }
                }
                if (!pairingCode) {
                  var containers = document.querySelectorAll('[aria-label*="code" i], [data-testid*="code" i], div');
                  for (var c = 0; c < containers.length && !pairingCode; c++) {
                    var box = containers[c];
                    if (!isVisible(box, 16)) continue;
                    var spans = box.querySelectorAll('span, div');
                    var chars = [];
                    for (var s = 0; s < spans.length; s++) {
                      var node = spans[s];
                      if (node.children.length > 0) continue;
                      var t = (node.textContent || '').trim();
                      if (/^[A-Z0-9]$/.test(t)) {
                        chars.push(t);
                      }
                    }
                    if (chars.length === 8) {
                      var joined = chars.join('');
                      pairingCode = joined.slice(0, 4) + '-' + joined.slice(4);
                    }
                  }
                }

                function isLikelyQrSvg(svgEl) {
                  if (!svgEl) return false;
                  var cls = ((svgEl.getAttribute && svgEl.getAttribute('class')) || '').toLowerCase();
                  if (cls.indexOf('spinner') !== -1 || cls.indexOf('loader') !== -1) return false;
                  if (svgEl.closest && svgEl.closest('.Spinner, [class*="spinner" i], [class*="loader" i]')) {
                    return false;
                  }
                  var shapes = svgEl.querySelectorAll('path, rect, circle, polygon');
                  if (shapes.length >= 25) return true;
                  var paths = svgEl.querySelectorAll('path');
                  for (var p = 0; p < paths.length; p++) {
                    var d = paths[p].getAttribute('d') || '';
                    if (d.length >= 400) return true;
                  }
                  return false;
                }

                function pickLargestSquare(selector, maxSide, svgCheck) {
                  var nodes = document.querySelectorAll(selector);
                  var bestEl = null;
                  var bestRect = null;
                  var bestArea = 0;
                  for (var k = 0; k < nodes.length; k++) {
                    var candidate = nodes[k];
                    if (!isVisible(candidate, 80)) continue;
                    var tagName = (candidate.tagName || '').toUpperCase();
                    if (svgCheck && tagName === 'SVG' && !isLikelyQrSvg(candidate)) continue;
                    var r = candidate.getBoundingClientRect();
                    if (r.width < 80 || r.height < 80) continue;
                    if (maxSide && (r.width > maxSide || r.height > maxSide)) continue;
                    if (Math.abs(r.width - r.height) > 90) continue;
                    var area = r.width * r.height;
                    if (area > bestArea) {
                      bestArea = area;
                      bestEl = candidate;
                      bestRect = { x: r.left, y: r.top, width: r.width, height: r.height };
                    }
                  }
                  return { el: bestEl, rect: bestRect };
                }

                // Prefer direct graphic nodes (canvas, svg, img) inside QR containers first;
                // always validate SVGs with isLikelyQrSvg so .Spinner loaders are never matched.
                var chosen = pickLargestSquare(
                  '[data-ref] canvas, [data-ref] svg, [class*="qr" i] canvas, [class*="qr" i] svg, [class*="qr" i] img, [data-testid*="qr" i] canvas, [data-testid*="qr" i] svg, [data-testid*="qr" i] img',
                  620,
                  true
                );
                if (!chosen.el) {
                  chosen = pickLargestSquare('canvas, img[src^="data:image"], img[src^="blob:"], img[class*="qr" i], svg', 600, true);
                }
                if (!chosen.el) {
                  chosen = pickLargestSquare('[data-ref], [class*="qr" i]', 520, true);
                }

                if (!chosen.el && shouldToggle && modeHint === 'qr') {
                  var qrTriggers = document.querySelectorAll('button, a, [role="tab"], [role="button"], li, span');
                  for (var i = 0; i < qrTriggers.length; i++) {
                    var el = qrTriggers[i];
                    if (!isVisible(el, 16)) continue;
                    var txt = (el.textContent || '').trim();
                    if (!txt || txt.length > 64) continue;
                    var isZaloQrTab = host.indexOf('zalo') !== -1 &&
                      (/(với\s*mã\s*qr|mã\s*qr|quét\s*mã|qr\s*code)/i.test(txt) || (el.className || '').toString().toLowerCase().indexOf('qr') !== -1);
                    var isTelegramQrBtn = host.indexOf('telegram') !== -1 &&
                      /(log\s*in\s*by\s*qr\s*code|đăng\s*nhập\s*bằng\s*mã\s*qr)/i.test(txt);
                    if (isZaloQrTab || isTelegramQrBtn) {
                      var alreadyActive = el.getAttribute('aria-selected') === 'true' ||
                        (el.className || '').toString().toLowerCase().indexOf('active') !== -1;
                      if (!alreadyActive) {
                        el.click();
                        clickedToggle = true;
                        break;
                      }
                    }
                  }
                } else if (shouldToggle && modeHint === 'phone-code') {
                  var phoneTriggers = document.querySelectorAll('button, a, [role="button"], span');
                  for (var j = 0; j < phoneTriggers.length; j++) {
                    var pel = phoneTriggers[j];
                    if (!isVisible(pel, 16)) continue;
                    var ptxt = (pel.textContent || '').trim();
                    if (!ptxt || ptxt.length > 64) continue;
                    if (host.indexOf('whatsapp') !== -1 && /link\s*with\s*phone\s*number|log\s*in\s*with\s*phone\s*number|liên\s*kết\s*bằng\s*số\s*điện\s*thoại/i.test(ptxt)) {
                      pel.click();
                      clickedToggle = true;
                      break;
                    }
                  }
                }

                var directDataUrl = null;
                var qrTag = chosen.el ? (chosen.el.tagName || '').toUpperCase() : '';
                if (chosen.el) {
                  var tag = qrTag;
                  if (tag === 'CANVAS') {
                    try {
                      var w = chosen.el.width || 0;
                      var h = chosen.el.height || 0;
                      if (w >= 80 && h >= 80) {
                        var pad = 32;
                        var off = document.createElement('canvas');
                        off.width = w + pad * 2;
                        off.height = h + pad * 2;
                        var ctx = off.getContext('2d');
                        if (ctx) {
                          ctx.fillStyle = '#FFFFFF';
                          ctx.fillRect(0, 0, off.width, off.height);
                          ctx.drawImage(chosen.el, pad, pad);
                          var encodedCanvas = off.toDataURL('image/png');
                          if (encodedCanvas && encodedCanvas.indexOf('data:image/png;base64,') === 0 && encodedCanvas.length > 200) {
                            directDataUrl = encodedCanvas;
                          }
                        }
                      }
                    } catch (_canvasErr) {}
                  } else if (tag === 'IMG') {
                    var src = chosen.el.getAttribute('src') || '';
                    try {
                      if (chosen.el.complete && chosen.el.naturalWidth >= 80 && chosen.el.naturalHeight >= 80) {
                        var iw = chosen.el.naturalWidth;
                        var ih = chosen.el.naturalHeight;
                        var ipad = 32;
                        var ioff = document.createElement('canvas');
                        ioff.width = iw + ipad * 2;
                        ioff.height = ih + ipad * 2;
                        var ictx = ioff.getContext('2d');
                        if (ictx) {
                          ictx.fillStyle = '#FFFFFF';
                          ictx.fillRect(0, 0, ioff.width, ioff.height);
                          ictx.drawImage(chosen.el, ipad, ipad, iw, ih);
                          var encodedImg = ioff.toDataURL('image/png');
                          if (encodedImg && encodedImg.indexOf('data:image/png;base64,') === 0 && encodedImg.length > 200) {
                            directDataUrl = encodedImg;
                          }
                        }
                      }
                    } catch (_imgErr) {}
                    if (!directDataUrl && src.indexOf('data:image/') === 0 && src.length > 200) {
                      directDataUrl = src;
                    }
                  } else if (tag === 'SVG') {
                    // Do NOT mutate/serialize <svg> (<clipPath> in qr-code-styling breaks under
                    // XMLSerializer fill rewriting). Hide any center logo/sticker overlays and
                    // force crisp white background so Kotlin Skia bitmap crop decodes cleanly.
                    try {
                      var qrContainer = chosen.el.closest
                        ? chosen.el.closest('.qr-container, [class*="qr" i]')
                        : chosen.el.parentElement;
                      if (qrContainer) {
                        qrContainer.style.setProperty('background', '#FFFFFF', 'important');
                        qrContainer.style.setProperty('background-color', '#FFFFFF', 'important');
                        var overlays = qrContainer.querySelectorAll(
                          '.AnimatedSticker, canvas, img, [class*="logo" i], [class*="sticker" i]'
                        );
                        for (var oi = 0; oi < overlays.length; oi++) {
                          overlays[oi].style.setProperty('opacity', '0', 'important');
                          overlays[oi].style.setProperty('visibility', 'hidden', 'important');
                        }
                      }
                      chosen.el.style.setProperty('background', '#FFFFFF', 'important');
                      chosen.el.style.setProperty('background-color', '#FFFFFF', 'important');
                    } catch (_svgPrepErr) {}
                  }
                }

                return JSON.stringify({
                  authenticated: false,
                  clickedToggle: clickedToggle,
                  svgRasterizing: svgRasterizing,
                  qrTag: qrTag,
                  rect: chosen.rect,
                  dpr: window.devicePixelRatio || 1,
                  directDataUrl: directDataUrl,
                  pairingCode: pairingCode,
                  pageUrl: location.href
                });
              } catch (err) {
                return JSON.stringify({
                  authenticated: false,
                  clickedToggle: false,
                  svgRasterizing: false,
                  rect: null,
                  dpr: 1,
                  directDataUrl: null,
                  pairingCode: null,
                  pageUrl: location.href
                });
              }
            })();
        """.trimIndent()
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
                val targetUrl = targetUri.toString()
                val scheme = targetUri.scheme?.lowercase() ?: return true
                val liveDesc = descriptors[serviceId] ?: descriptor
                if (scheme != "https" && scheme != "http") {
                    if (handleCustomSchemeOrIntentUrl(view, targetUrl, liveDesc)) {
                        return true
                    }
                    if (appLinkManager.isAllowedAuthDeepLink(targetUrl)) {
                        appLinkManager.launchAuthDeepLink(targetUrl, liveDesc.recipeId, false)
                        return true
                    }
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
                if (!url.isNullOrBlank() && !url.equals("about:blank", ignoreCase = true)) {
                    val lowerUrl = url.trim().lowercase()
                    if (!lowerUrl.startsWith("https://") && !lowerUrl.startsWith("http://")) {
                        if (view != null) {
                            view.stopLoading()
                            if (!handleCustomSchemeOrIntentUrl(view, url, liveDesc)) {
                                if (appLinkManager.isAllowedAuthDeepLink(url)) {
                                    appLinkManager.launchAuthDeepLink(url, liveDesc.recipeId, false)
                                } else if (view.canGoBack()) {
                                    view.goBack()
                                }
                            }
                        }
                        return
                    }
                    if (
                        isPromoOrDownloadTrapUrl(url, liveDesc.url, liveDesc.recipeId) &&
                        recoverFromPromoTrap(slot, liveDesc)
                    ) {
                        return
                    }
                }
                injectStylesAndObserver(slot)
            }

            override fun onReceivedError(
                view: WebView,
                request: WebResourceRequest,
                error: WebResourceError,
            ) {
                if (request.isForMainFrame) {
                    val liveDesc = descriptors[serviceId] ?: descriptor
                    val failingUrl = request.url?.toString() ?: ""
                    if (handlePKeyAuthChallenge(view, failingUrl)) {
                        return
                    }
                    if (error.errorCode == WebViewClient.ERROR_UNSUPPORTED_SCHEME) {
                        view.stopLoading()
                        if (tryLoadIntentFallbackUrl(view, failingUrl, liveDesc)) {
                            return
                        }
                        if (view.canGoBack()) {
                            view.goBack()
                        } else {
                            view.loadUrl(resolveTeamsFallbackUrl(liveDesc))
                        }
                        return
                    }
                    if (
                        liveDesc.recipeId == "teams" &&
                        !slot.usedTeamsComFallback &&
                        failingUrl.contains("teams.cloud.microsoft", ignoreCase = true) &&
                        error.errorCode in listOf(
                            WebViewClient.ERROR_HOST_LOOKUP,
                            WebViewClient.ERROR_CONNECT,
                            WebViewClient.ERROR_TIMEOUT,
                            WebViewClient.ERROR_UNKNOWN,
                        )
                    ) {
                        slot.usedTeamsComFallback = true
                        liveDesc.url = TEAMS_COM_FALLBACK_URL
                        view.stopLoading()
                        view.loadUrl(TEAMS_COM_FALLBACK_URL)
                        return
                    }
                }
                super.onReceivedError(view, request, error)
            }

            override fun onReceivedClientCertRequest(
                view: WebView?,
                request: ClientCertRequest?,
            ) {
                request?.cancel()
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
                    @Suppress("DEPRECATION")
                    databaseEnabled = true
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
                        val urlStr = targetUri.toString()
                        val scheme = targetUri.scheme?.lowercase() ?: return true
                        val liveDesc = descriptors[serviceId] ?: descriptor
                        if (scheme != "https" && scheme != "http") {
                            if (v != null && handleCustomSchemeOrIntentUrl(v, urlStr, liveDesc)) {
                                return true
                            }
                            if (appLinkManager.isAllowedAuthDeepLink(urlStr)) {
                                appLinkManager.launchAuthDeepLink(urlStr, liveDesc.recipeId, false)
                            }
                            return true
                        }
                        if (!firstLoadChecked) {
                            firstLoadChecked = true
                            if (!isAuthOrInternalPopupUrl(urlStr, liveDesc.url, liveDesc.recipeId)) {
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
                        val liveDesc = descriptors[serviceId] ?: descriptor
                        if (!url.isNullOrBlank() && !url.equals("about:blank", ignoreCase = true)) {
                            val lowerUrl = url.trim().lowercase()
                            if (!lowerUrl.startsWith("https://") && !lowerUrl.startsWith("http://")) {
                                if (v != null) {
                                    v.stopLoading()
                                    if (!handleCustomSchemeOrIntentUrl(v, url, liveDesc)) {
                                        if (appLinkManager.isAllowedAuthDeepLink(url)) {
                                            appLinkManager.launchAuthDeepLink(url, liveDesc.recipeId, false)
                                        } else if (v.canGoBack()) {
                                            v.goBack()
                                        }
                                    }
                                }
                                return
                            }
                            if (!firstLoadChecked) {
                                firstLoadChecked = true
                                if (!isAuthOrInternalPopupUrl(url, liveDesc.url, liveDesc.recipeId)) {
                                    closeActiveAuthPopup()
                                    openExternalHttpsBrowser(url)
                                    return
                                }
                            }
                            overlay.visibility = View.VISIBLE
                        }
                    }

                    override fun onReceivedError(
                        v: WebView,
                        request: WebResourceRequest,
                        error: WebResourceError,
                    ) {
                        if (request.isForMainFrame) {
                            val liveDesc = descriptors[serviceId] ?: descriptor
                            val failingUrl = request.url?.toString() ?: ""
                            if (handlePKeyAuthChallenge(v, failingUrl)) {
                                return
                            }
                            if (error.errorCode == WebViewClient.ERROR_UNSUPPORTED_SCHEME) {
                                v.stopLoading()
                                if (tryLoadIntentFallbackUrl(v, failingUrl, liveDesc)) {
                                    return
                                }
                                if (v.canGoBack()) {
                                    v.goBack()
                                } else {
                                    v.loadUrl(resolveTeamsFallbackUrl(liveDesc))
                                }
                                return
                            }
                            if (
                                liveDesc.recipeId == "teams" &&
                                !slot.usedTeamsComFallback &&
                                failingUrl.contains("teams.cloud.microsoft", ignoreCase = true) &&
                                error.errorCode in listOf(
                                    WebViewClient.ERROR_HOST_LOOKUP,
                                    WebViewClient.ERROR_CONNECT,
                                    WebViewClient.ERROR_TIMEOUT,
                                    WebViewClient.ERROR_UNKNOWN,
                                )
                            ) {
                                slot.usedTeamsComFallback = true
                                liveDesc.url = TEAMS_COM_FALLBACK_URL
                                v.stopLoading()
                                v.loadUrl(TEAMS_COM_FALLBACK_URL)
                                return
                            }
                        }
                        super.onReceivedError(v, request, error)
                    }

                    override fun onReceivedClientCertRequest(
                        v: WebView?,
                        request: ClientCertRequest?,
                    ) {
                        request?.cancel()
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
        if (lockHidden || pId.isNullOrBlank() || hibernated[pId] == true) {
            serviceStageLayout.visibility = View.GONE
            return
        }

        val density = activity.resources.displayMetrics.density.coerceAtLeast(1.0f)
        val stageW = serviceStageLayout.width.takeIf { it > 0 }
            ?: activity.resources.displayMetrics.widthPixels
        val stageH = serviceStageLayout.height.takeIf { it > 0 }
            ?: activity.resources.displayMetrics.heightPixels

        val rawPBounds = primaryBounds
        val pBounds = if (rawPBounds != null && rawPBounds.width > 1.0 && rawPBounds.height > 1.0) {
            rawPBounds
        } else if (overlayActive) {
            // Keep WebView measured and drawable during overlay even before bounds report arrives
            RectBounds(
                x = 0.0,
                y = 0.0,
                width = stageW.toDouble().coerceAtLeast(320.0),
                height = stageH.toDouble().coerceAtLeast(480.0),
            )
        } else {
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

        // During overlays (e.g. PhoneLinkSheet), keep WebView measured & composited via INVISIBLE
        // so Capacitor sheets receive 100% of touches while QR capture/JS probes work reliably.
        serviceStageLayout.isClickable = false
        serviceStageLayout.visibility = if (overlayActive) View.INVISIBLE else View.VISIBLE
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
            @Suppress("DEPRECATION")
            databaseEnabled = true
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
        val responsivePreCss = buildMobileResponsiveCss(descriptor.recipeId)
        val responsiveListCss = buildDesktopFocusCss(descriptor.recipeId, true)
        val responsiveChatCss = buildDesktopFocusCss(descriptor.recipeId, false)

        val quotedMode = JSONObject.quote(slot.appliedMode)
        val quotedFocusCss = JSONObject.quote(focusCss)
        val quotedRespPreCss = JSONObject.quote(responsivePreCss)
        val quotedRespListCss = JSONObject.quote(responsiveListCss)
        val quotedRespChatCss = JSONObject.quote(responsiveChatCss)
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

                window.__onechatCurrentMode = $quotedMode;
                window.__onechatCurrentRecipe = $quotedRecipe;
                window.__onechatCurrentNonce = $quotedNonce;

                function detectIsAuthenticated(recipe) {
                  if (recipe === 'telegram') {
                    return !!document.querySelector('#LeftColumn, .chat-list, .ChatFolders, [class*="chat-list"]');
                  }
                  if (recipe === 'zalo') {
                    return !!document.querySelector('#sidebarNav, #conversationListId, #chatView');
                  }
                  if (recipe === 'whatsapp') {
                    return !!document.querySelector('#pane-side, #side, #main');
                  }
                  if (recipe === 'messenger') {
                    return !!(document.querySelector('[role="navigation"]') && document.querySelector('[role="main"]'));
                  }
                  if (recipe === 'teams') {
                    return !!document.querySelector('[data-tid="app-bar"], [data-tid="left-rail"], [data-tid*="chat-list"]');
                  }
                  if (recipe === 'discord') {
                    return !!document.querySelector('[class*="guilds"], [aria-label*="Servers" i]');
                  }
                  if (recipe === 'slack') {
                    return !!document.querySelector('.p-client_workspace, [data-qa="channel_sidebar"]');
                  }
                  return false;
                }

                function hasAuthenticatedChatShell(recipe) {
                  if (
                    recipe === 'zalo' ||
                    recipe === 'whatsapp' ||
                    recipe === 'messenger' ||
                    recipe === 'teams' ||
                    recipe === 'telegram' ||
                    recipe === 'discord' ||
                    recipe === 'slack'
                  ) {
                    return detectIsAuthenticated(recipe);
                  }
                  return true;
                }

                function isMultiColumnMobileRecipe(recipe) {
                  return recipe === 'zalo' || recipe === 'whatsapp' || recipe === 'messenger' || recipe === 'teams';
                }

                function notifyNativePane(pane) {
                  var b = window.$JS_BRIDGE_NAME;
                  if (b && typeof b.postMobilePane === 'function') {
                    try { b.postMobilePane(window.__onechatCurrentNonce || $quotedNonce, pane); } catch (_) {}
                  }
                }

                function unmountBackToListPill() {
                  var existing = document.getElementById('__onechat_back_to_list');
                  if (existing && existing.parentNode) {
                    existing.parentNode.removeChild(existing);
                  }
                }

                function mountBackToListPill() {
                  if (document.getElementById('__onechat_back_to_list')) return;
                  var root = document.body || document.documentElement;
                  if (!root) return;
                  var btn = document.createElement('button');
                  btn.id = '__onechat_back_to_list';
                  btn.type = 'button';
                  btn.textContent = '\u2190 Chats';
                  btn.setAttribute('aria-label', 'Back to conversation list');
                  btn.setAttribute(
                    'style',
                    'position:fixed;top:10px;left:10px;z-index:2147483646;' +
                    'background:rgba(15,23,42,0.92);color:#F8FAFC;' +
                    'border:1px solid rgba(148,163,184,0.35);border-radius:9999px;' +
                    'padding:6px 12px;font-size:13px;font-weight:600;' +
                    'font-family:system-ui,-apple-system,sans-serif;' +
                    'box-shadow:0 4px 12px rgba(0,0,0,0.35);cursor:pointer;line-height:1.2;'
                  );
                  btn.addEventListener('click', function(ev) {
                    ev.preventDefault();
                    ev.stopPropagation();
                    window.__onechatMobilePane = 'list';
                    notifyNativePane('list');
                    if (typeof window.__onechatSyncLayout === 'function') {
                      window.__onechatSyncLayout();
                    }
                  });
                  root.appendChild(btn);
                }

                window.__onechatGoBackToList = function() {
                  window.__onechatMobilePane = 'list';
                  notifyNativePane('list');
                  if (typeof window.__onechatSyncLayout === 'function') {
                    window.__onechatSyncLayout();
                  }
                };

                function syncLayoutAdaptation() {
                  var head = document.head || document.documentElement;
                  if (!head) return;
                  var mode = $quotedMode;
                  var recipe = $quotedRecipe;
                  var chatMounted = hasAuthenticatedChatShell(recipe);
                  var isNarrow = (window.innerWidth || document.documentElement.clientWidth || 0) < 720;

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
                  } else if ((mode === 'desktop-focus' && chatMounted) || mode === 'mobile-responsive') {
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

                  var respEl = document.getElementById('__onechat_responsive_css');
                  if (!respEl) {
                    respEl = document.createElement('style');
                    respEl.id = '__onechat_responsive_css';
                    head.appendChild(respEl);
                  }
                  if (mode === 'mobile-responsive' && isNarrow) {
                    if (!chatMounted) {
                      respEl.textContent = $quotedRespPreCss;
                      unmountBackToListPill();
                    } else if (isMultiColumnMobileRecipe(recipe)) {
                      if (!window.__onechatMobilePane) {
                        window.__onechatMobilePane = 'list';
                        notifyNativePane('list');
                      }
                      if (window.__onechatMobilePane === 'chat') {
                        respEl.textContent = $quotedRespChatCss;
                        mountBackToListPill();
                      } else {
                        respEl.textContent = $quotedRespListCss;
                        unmountBackToListPill();
                      }
                    } else {
                      respEl.textContent = $quotedRespPreCss;
                      unmountBackToListPill();
                    }
                  } else {
                    respEl.textContent = '';
                    unmountBackToListPill();
                  }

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

                if (!window.__onechatListClickBound) {
                  window.__onechatListClickBound = true;
                  document.addEventListener('click', function(ev) {
                    try {
                      if (window.__onechatCurrentMode !== 'mobile-responsive') return;
                      var w = window.innerWidth || document.documentElement.clientWidth || 0;
                      if (w >= 720) return;
                      var r = window.__onechatCurrentRecipe || '';
                      if (!isMultiColumnMobileRecipe(r)) return;
                      if (!hasAuthenticatedChatShell(r)) return;
                      if ((window.__onechatMobilePane || 'list') !== 'list') return;
                      var target = ev.target;
                      if (!target || !target.closest) return;
                      if (target.closest('#__onechat_back_to_list, input, textarea, [contenteditable="true"], #sidebarNav, [data-tid="app-bar"]')) {
                        return;
                      }
                      var inConvList = target.closest(
                        '#conversationListId, #pane-side, #side, [role="navigation"], [data-tid="left-rail"]'
                      );
                      if (!inConvList) return;
                      var looksLikeItem = target.closest(
                        '[role="listitem"], [role="row"], [role="option"], [role="treeitem"], a, [data-testid="cell-frame-container"], [data-tid*="chat-list-item"], [class*="conv"], [class*="item"]'
                      );
                      if (!looksLikeItem) return;
                      setTimeout(function() {
                        window.__onechatMobilePane = 'chat';
                        notifyNativePane('chat');
                        if (typeof window.__onechatSyncLayout === 'function') {
                          window.__onechatSyncLayout();
                        }
                      }, 80);
                    } catch (_) {}
                  }, true);
                }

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

                var lastDirect = -1, lastIndirect = -1, lastAuth = null, timer = null;
                function reportNow() {
                  if (typeof window.__onechatSyncLayout === 'function') {
                    window.__onechatSyncLayout();
                  }
                  if (!bridge) return;
                  var isAuthNow = detectIsAuthenticated(RECIPE);
                  if (isAuthNow !== lastAuth && typeof bridge.postAuthState === 'function') {
                    lastAuth = isAuthNow;
                    bridge.postAuthState(NONCE, isAuthNow);
                  }
                  if (typeof bridge.postBadge !== 'function') return;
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

    private fun buildMobileResponsiveCss(recipeId: String): String {
        val baseCss = """
            html, body {
              max-width: 100vw !important;
              min-width: 0 !important;
              width: 100% !important;
              overflow-x: hidden !important;
              box-sizing: border-box !important;
            }
            *, *::before, *::after {
              box-sizing: border-box !important;
            }
        """.trimIndent()

        val recipeCss = when (recipeId) {
            "whatsapp" -> """
                html, body, #app, #app > div, #app > div > div,
                .landing-wrapper, .landing-window, .landing-header, .landing-main,
                .landing-wrapper > div, .landing-window > div, .landing-main > div,
                [class*="landing"], section, main, [role="main"] {
                  min-width: 0 !important;
                  max-width: 100vw !important;
                  width: 100% !important;
                  box-sizing: border-box !important;
                  overflow-x: hidden !important;
                }
                html body #app div, html body #app section, html body #app main {
                  min-width: 0 !important;
                  max-width: 100% !important;
                  box-sizing: border-box !important;
                }
                html body #app span, html body #app p, html body #app li, html body #app h1, html body #app h2 {
                  max-width: 100% !important;
                  overflow-wrap: break-word !important;
                }
                .landing-wrapper, .landing-window, .landing-main {
                  flex-direction: column !important;
                  align-items: center !important;
                  padding: 12px !important;
                  height: auto !important;
                  min-height: 0 !important;
                  margin: 0 !important;
                }
                .landing-header {
                  padding: 12px 16px !important;
                  height: auto !important;
                }
                [data-ref], [data-ref] canvas, [data-testid="qrcode"] {
                  max-width: 100% !important;
                  height: auto !important;
                }
                img, canvas {
                  max-width: 100% !important;
                }
            """.trimIndent()

            "zalo" -> """
                html body > div, html body #app, html body #root,
                html body .wrapper-page, html body .zLogin-layout, html body .zLogin-layout > div,
                html body .zLogin-layout .body, html body .zLogin-layout .zcard,
                html body .zcard, html body .zcard.body-container,
                html body .zcard.body-container.show-pc-banner,
                html body .body-container, html body .card, html body .header, html body .footer,
                html body [class*="login"], html body [class*="card"],
                html body [class*="wrapper"], html body [class*="container"] {
                  min-width: 0 !important;
                  max-width: calc(100vw - 16px) !important;
                  box-sizing: border-box !important;
                }
                html body .zcard, html body .zcard.body-container,
                html body .zcard.body-container.show-pc-banner,
                html body .zLogin-layout, html body .body-container, html body .card {
                  width: calc(100vw - 16px) !important;
                  height: auto !important;
                  margin-left: auto !important;
                  margin-right: auto !important;
                  padding-left: 12px !important;
                  padding-right: 12px !important;
                  overflow-x: hidden !important;
                }
                html body .zcard div, html body .body-container div {
                  min-width: 0 !important;
                  max-width: 100% !important;
                  box-sizing: border-box !important;
                }
                html body .show-pc-banner .pc-banner, html body [class*="banner"] {
                  flex-wrap: wrap !important;
                  height: auto !important;
                  gap: 8px !important;
                  max-width: 100% !important;
                }
                html body .btn, html body a.btn {
                  max-width: 100% !important;
                }
                .qrcode, .qrcode img, .qrcode canvas {
                  max-width: 100% !important;
                }
            """.trimIndent()

            "messenger" -> """
                html, body, #mount_0_0, body > div, header, nav, main, footer,
                [role="main"], [role="banner"], ._4-u2, [class*="login"] {
                  min-width: 0 !important;
                  max-width: 100vw !important;
                  width: 100% !important;
                  box-sizing: border-box !important;
                  overflow-x: hidden !important;
                }
                html body header, html body header._4n9r, html body header._8orh,
                html body [role="banner"] {
                  left: 0 !important;
                  right: 0 !important;
                  margin-left: 0 !important;
                  margin-right: 0 !important;
                  padding-left: 16px !important;
                  padding-right: 16px !important;
                  width: 100% !important;
                  max-width: 100vw !important;
                }
                div, section, form, table {
                  max-width: 100vw !important;
                  min-width: 0 !important;
                }
                img, video {
                  max-width: 100% !important;
                  height: auto !important;
                }
            """.trimIndent()

            "teams" -> """
                html, body, #app, #root, .outer, .middle, .inner, .lightbox, form, main {
                  min-width: 0 !important;
                  max-width: 100vw !important;
                  width: 100% !important;
                  box-sizing: border-box !important;
                  overflow-x: hidden !important;
                }
                .inner, .lightbox {
                  padding: 16px !important;
                  margin: 0 auto !important;
                }
            """.trimIndent()

            "discord" -> """
                html, body, #app-mount, #app, #root, [class*="appMount"],
                [class*="characterBackground"], [class*="centeringWrapper"] {
                  min-width: 0 !important;
                  max-width: 100vw !important;
                  width: 100% !important;
                  overflow-x: hidden !important;
                }
                [class*="authBox"] {
                  min-width: 0 !important;
                  width: calc(100vw - 16px) !important;
                  max-width: calc(100vw - 16px) !important;
                  padding: 16px !important;
                  margin: 8px auto !important;
                }
                [class*="centeringWrapper"], [class*="authBox"] > div {
                  flex-direction: column !important;
                  align-items: center !important;
                  gap: 16px !important;
                  min-width: 0 !important;
                  max-width: 100% !important;
                }
                [class*="verticalSeparator"] {
                  display: none !important;
                }
                [class*="mainLoginContainer"], [class*="qrLogin"] {
                  min-width: 0 !important;
                  width: 100% !important;
                  max-width: 100% !important;
                }
                html body [class*="qrLogin"], html body [class*="qrCode"] {
                  display: flex !important;
                  flex-direction: column !important;
                  align-items: center !important;
                  visibility: visible !important;
                }
            """.trimIndent()

            "slack" -> """
                html, body, #app, #root, main, section {
                  min-width: 0 !important;
                  max-width: 100vw !important;
                  overflow-x: hidden !important;
                }
            """.trimIndent()

            else -> """
                html, body, #app, #root {
                  min-width: 0 !important;
                  max-width: 100vw !important;
                  overflow-x: hidden !important;
                }
            """.trimIndent()
        }

        return "$baseCss\n$recipeCss"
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
        fun postAuthState(nonce: String?, authenticated: Boolean) {
            if (!isAuthorized(nonce)) return
            mainHandler.post {
                lastKnownAuthStates[serviceId] = authenticated
                onAuthStateChanged(serviceId, authenticated)
            }
        }

        @JavascriptInterface
        fun postMobilePane(nonce: String?, pane: String?) {
            if (!isAuthorized(nonce)) return
            val normalized = if (pane == "chat") "chat" else "list"
            mainHandler.post {
                slots[serviceId]?.mobileResponsivePane = normalized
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

    private fun handlePKeyAuthChallenge(view: WebView, rawUrl: String): Boolean {
        val parsed = parsePKeyAuthChallenge(rawUrl) ?: return false
        val (contextUrl, version) = parsed
        view.stopLoading()
        view.loadUrl(
            contextUrl,
            mapOf("Authorization" to "PKeyAuth Version=\"$version\""),
        )
        return true
    }

    private fun tryLoadIntentFallbackUrl(
        view: WebView,
        rawUrl: String,
        liveDesc: ServiceDescriptor,
    ): Boolean {
        if (!rawUrl.trim().startsWith("intent://", ignoreCase = true)) return false
        return try {
            val parsedIntent = Intent.parseUri(rawUrl.trim(), Intent.URI_INTENT_SCHEME)
            val fallback = parsedIntent.getStringExtra("browser_fallback_url")?.trim()
            if (
                isSafeHttpUrl(fallback) &&
                !isPromoOrDownloadTrapUrl(fallback!!, liveDesc.url, liveDesc.recipeId)
            ) {
                view.stopLoading()
                view.loadUrl(fallback)
                true
            } else {
                false
            }
        } catch (_: Exception) {
            false
        }
    }

    private fun handleCustomSchemeOrIntentUrl(
        view: WebView,
        rawUrl: String,
        liveDesc: ServiceDescriptor,
    ): Boolean {
        val trimmed = rawUrl.trim()
        if (trimmed.isEmpty()) return false

        if (handlePKeyAuthChallenge(view, trimmed)) {
            return true
        }

        if (trimmed.startsWith("intent://", ignoreCase = true)) {
            try {
                val parsedIntent = Intent.parseUri(trimmed, Intent.URI_INTENT_SCHEME)
                val fallback = parsedIntent.getStringExtra("browser_fallback_url")?.trim()
                if (
                    isSafeHttpUrl(fallback) &&
                    !isPromoOrDownloadTrapUrl(fallback!!, liveDesc.url, liveDesc.recipeId)
                ) {
                    view.stopLoading()
                    view.loadUrl(fallback)
                    return true
                }
                val intentScheme = parsedIntent.scheme?.lowercase()
                val intentData = parsedIntent.dataString
                if (intentScheme == "msauth" && !intentData.isNullOrBlank()) {
                    appLinkManager.launchAuthDeepLink(intentData, liveDesc.recipeId, false)
                    return true
                }
            } catch (_: Exception) {
                // Suppress invalid intent URI so WebView never shows ERR_UNKNOWN_URL_SCHEME
            }
            view.stopLoading()
            return true
        }

        if (
            trimmed.startsWith("msteams:", ignoreCase = true) ||
            trimmed.startsWith("ms-appx-web:", ignoreCase = true) ||
            trimmed.equals("about:blank", ignoreCase = true)
        ) {
            if (!trimmed.equals("about:blank", ignoreCase = true)) {
                view.stopLoading()
            }
            return true
        }

        return false
    }

    private fun resolveTeamsFallbackUrl(liveDesc: ServiceDescriptor): String {
        if (
            liveDesc.recipeId == "teams" &&
            liveDesc.url.contains("teams.cloud.microsoft", ignoreCase = true)
        ) {
            return TEAMS_COM_FALLBACK_URL
        }
        return liveDesc.url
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
        const val TEAMS_COM_FALLBACK_URL = "https://teams.microsoft.com/v2/"
        private const val JS_BRIDGE_NAME = "__onechatBridge"
        private const val MAX_CACHED_WEBVIEWS = 8
        private const val DESKTOP_CHROME_UA =
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"

        /**
         * Parses an Entra ID `urn:http-auth:PKeyAuth?Version=...&Context=https%3A%2F%2F...`
         * redirect challenge into `(contextUrl, version)` when `Context` is a safe HTTP(S) URL.
         */
        fun parsePKeyAuthChallenge(rawUrl: String?): Pair<String, String>? {
            if (rawUrl.isNullOrBlank()) return null
            val trimmed = rawUrl.trim()
            if (!trimmed.startsWith("urn:http-auth:pkeyauth", ignoreCase = true)) return null
            return try {
                val queryPart = trimmed.substringAfter("?", "")
                val parsed = Uri.parse("https://pkeyauth.local/?$queryPart")
                val contextUrl = parsed.getQueryParameter("Context")?.trim()
                val version = parsed.getQueryParameter("Version")?.trim()?.ifBlank { "1.0" } ?: "1.0"
                if (isSafeHttpUrl(contextUrl)) {
                    contextUrl!! to version
                } else {
                    null
                }
            } catch (_: Exception) {
                null
            }
        }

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
                "zalo", "telegram", "whatsapp", "messenger", "teams" -> true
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
