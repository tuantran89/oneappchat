package io.onechatapp.mobile

import android.os.Build
import androidx.webkit.WebViewFeature
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import io.onechatapp.mobile.engine.BackgroundSyncController
import io.onechatapp.mobile.engine.ServiceWebViewPool
import org.json.JSONObject
import java.time.Instant
import java.util.concurrent.Executors

/**
 * Capacitor native plugin (`OneChatEngine`) exposing Multi-Profile Service WebViews,
 * Shared Media Shelf + 1-Tap Armed File Chooser, PBKDF2 PIN + Biometric App Lock,
 * Privacy Shield (`FLAG_SECURE`), Native Notification Center, and Certificate-Pinned
 * Desktop LAN Sync to the OneChatApp React mobile shell.
 */
@CapacitorPlugin(name = "OneChatEngine")
class OneChatEnginePlugin : Plugin() {

    private val lanExecutor = Executors.newCachedThreadPool()

    private val hostActivity: MainActivity?
        get() = activity as? MainActivity

    override fun load() {
        super.load()
        hostActivity?.attachEnginePlugin(this)
    }

    internal fun emitEngineEvent(eventName: String, payload: JSObject) {
        notifyListeners(eventName, payload)
    }

    // -------------------------------------------------------------------------
    // Runtime & Configuration
    // -------------------------------------------------------------------------

    @PluginMethod
    fun getRuntimeInfo(call: PluginCall) {
        val host = hostActivity
        val multiProfile = try {
            WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)
        } catch (_: Exception) {
            false
        }
        val bioAvailable = host?.securityManager?.isBiometricAvailable() ?: false
        val bgSyncEnabled = BackgroundSyncController.isEnabled(context)

        val ret = JSObject().apply {
            put("flavor", BuildConfig.DIST_FLAVOR)
            put("multiProfileSupported", multiProfile)
            put("biometricAvailable", bioAvailable)
            put("backgroundSyncEnabled", bgSyncEnabled)
            put("backgroundSyncSupported", BackgroundSyncController.isForegroundSupported)
            put("versionName", BuildConfig.VERSION_NAME)
            put("sdkInt", Build.VERSION.SDK_INT)
        }
        call.resolve(ret)
    }

    @PluginMethod
    fun getConfig(call: PluginCall) {
        val host = hostActivity ?: return call.reject("MainActivity is unavailable.")
        val configJson = host.securityManager.getConfig()
        val ret = JSObject().apply {
            put("config", JSObject.fromJSONObject(configJson))
        }
        call.resolve(ret)
    }

    @PluginMethod
    fun saveConfig(call: PluginCall) {
        val host = hostActivity ?: return call.reject("MainActivity is unavailable.")
        val candidate = call.data.optJSONObject("config") ?: call.data
        val saved = host.securityManager.saveConfig(candidate, preserveLocalLockState = true)
        host.runOnUiThread {
            host.webViewPool.syncServicesFromJson(saved.optJSONArray("services"))
        }
        val ret = JSObject().apply {
            put("config", JSObject.fromJSONObject(saved))
        }
        call.resolve(ret)
    }

    @PluginMethod
    fun exportBackupJson(call: PluginCall) {
        val host = hostActivity ?: return call.reject("MainActivity is unavailable.")
        return try {
            val jsonString = host.securityManager.exportBackupJson()
            call.resolve(
                JSObject().apply {
                    put("ok", true)
                    put("json", jsonString)
                },
            )
        } catch (e: Exception) {
            call.resolve(
                JSObject().apply {
                    put("ok", false)
                    put("error", e.message ?: "Failed to export backup JSON.")
                },
            )
        }
    }

    @PluginMethod
    fun importBackupJson(call: PluginCall) {
        val host = hostActivity ?: return call.reject("MainActivity is unavailable.")
        val rawJson = call.optNullableString("json") ?: call.optNullableString("backupJson")
        if (rawJson.isNullOrBlank()) {
            call.resolve(
                JSObject().apply {
                    put("ok", false)
                    put("error", "Backup JSON string is required.")
                },
            )
            return
        }

        val imported = host.securityManager.importBackupJson(rawJson)
        imported.fold(
            onSuccess = { savedConfig ->
                host.runOnUiThread {
                    host.webViewPool.syncServicesFromJson(savedConfig.optJSONArray("services"))
                }
                call.resolve(
                    JSObject().apply {
                        put("ok", true)
                        put("config", JSObject.fromJSONObject(savedConfig))
                    },
                )
            },
            onFailure = { err ->
                call.resolve(
                    JSObject().apply {
                        put("ok", false)
                        put("error", err.message ?: "Invalid backup JSON.")
                    },
                )
            },
        )
    }

    // -------------------------------------------------------------------------
    // Native Multi-Profile Service WebViews & Split Stage
    // -------------------------------------------------------------------------

    @PluginMethod
    fun activateViews(call: PluginCall) {
        val host = hostActivity ?: return call.reject("MainActivity is unavailable.")
        val primaryId = call.optNullableString("primaryServiceId")
        val secondaryId = call.optNullableString("secondaryServiceId")
        val passedServices = call.data.optJSONArray("services")
            ?: host.securityManager.getConfig().optJSONArray("services")

        host.runOnUiThread {
            host.webViewPool.activateViews(primaryId, secondaryId, passedServices)
            call.resolve(JSObject().put("ok", true))
        }
    }

    @PluginMethod
    fun setViewportBounds(call: PluginCall) {
        val host = hostActivity ?: return call.reject("MainActivity is unavailable.")
        val primaryBounds = parseRectBounds(call.data.optJSONObject("primary"))
        val secondaryBounds = parseRectBounds(call.data.optJSONObject("secondary"))
        val overlayActive = if (call.data.has("overlayActive") && !call.data.isNull("overlayActive")) {
            call.data.optBoolean("overlayActive", false)
        } else {
            null
        }

        host.runOnUiThread {
            host.webViewPool.setViewportBounds(primaryBounds, secondaryBounds, overlayActive)
            call.resolve(JSObject().put("ok", true))
        }
    }

    @PluginMethod
    fun setOverlayActive(call: PluginCall) {
        val host = hostActivity ?: return call.reject("MainActivity is unavailable.")
        val active = call.getBoolean("active", false) ?: false
        host.runOnUiThread {
            host.webViewPool.setOverlayActive(active)
            call.resolve(JSObject().put("ok", true))
        }
    }

    @PluginMethod
    fun setServiceDisplayMode(call: PluginCall) {
        val host = hostActivity ?: return call.reject("MainActivity is unavailable.")
        val serviceId = call.optNullableString("serviceId")
        val mode = call.optNullableString("mode") ?: "auto"
        val showFocusChatList = if (call.data.has("showFocusChatList") && !call.data.isNull("showFocusChatList")) {
            call.data.optBoolean("showFocusChatList")
        } else {
            null
        }

        if (serviceId.isNullOrBlank()) {
            call.resolve(JSObject().put("ok", false))
            return
        }

        host.securityManager.updateServiceDisplayModeInConfig(serviceId, mode)
        host.runOnUiThread {
            host.webViewPool.setServiceDisplayMode(serviceId, mode, showFocusChatList)
            call.resolve(JSObject().put("ok", true))
        }
    }

    @PluginMethod
    fun reloadService(call: PluginCall) {
        val host = hostActivity ?: return call.reject("MainActivity is unavailable.")
        val serviceId = call.optNullableString("serviceId")
        val hard = call.getBoolean("hard", false) ?: false
        if (serviceId.isNullOrBlank()) {
            call.resolve(JSObject().put("ok", false))
            return
        }
        host.runOnUiThread {
            host.webViewPool.reloadService(serviceId, hard)
            call.resolve(JSObject().put("ok", true))
        }
    }

    @PluginMethod
    fun resetServiceSession(call: PluginCall) {
        val host = hostActivity ?: return call.reject("MainActivity is unavailable.")
        val serviceId = call.optNullableString("serviceId")
        if (serviceId.isNullOrBlank()) {
            call.resolve(JSObject().put("ok", false))
            return
        }

        val updatedBadges = host.securityManager.resetBadge(serviceId)
        emitEngineEvent(
            "badgesUpdated",
            JSObject().put("badges", JSObject.fromJSONObject(updatedBadges)),
        )

        host.runOnUiThread {
            host.webViewPool.resetServiceSession(serviceId)
            call.resolve(JSObject().put("ok", true))
        }
    }

    @PluginMethod
    fun hibernateService(call: PluginCall) {
        val host = hostActivity ?: return call.reject("MainActivity is unavailable.")
        val serviceId = call.optNullableString("serviceId")
        if (serviceId.isNullOrBlank()) {
            call.resolve(JSObject().put("ok", false))
            return
        }
        host.runOnUiThread {
            host.webViewPool.hibernateService(serviceId)
            call.resolve(JSObject().put("ok", true))
        }
    }

    @PluginMethod
    fun wakeService(call: PluginCall) {
        val host = hostActivity ?: return call.reject("MainActivity is unavailable.")
        val serviceId = call.optNullableString("serviceId")
        if (serviceId.isNullOrBlank()) {
            call.resolve(JSObject().put("ok", false))
            return
        }
        host.runOnUiThread {
            host.webViewPool.wakeService(serviceId)
            call.resolve(JSObject().put("ok", true))
        }
    }

    @PluginMethod
    fun insertText(call: PluginCall) {
        val host = hostActivity ?: return call.reject("MainActivity is unavailable.")
        val serviceId = call.optNullableString("serviceId")
        val text = call.getString("text") ?: ""
        if (serviceId.isNullOrBlank() || text.isEmpty()) {
            call.resolve(JSObject().put("ok", false))
            return
        }
        host.runOnUiThread {
            host.webViewPool.insertText(serviceId, text) { inserted ->
                call.resolve(JSObject().put("ok", inserted))
            }
        }
    }

    @PluginMethod
    fun findInPage(call: PluginCall) {
        val host = hostActivity ?: return call.reject("MainActivity is unavailable.")
        val serviceId = call.optNullableString("serviceId")
        val query = call.getString("query") ?: ""
        val forward = call.getBoolean("forward", true) ?: true
        if (serviceId.isNullOrBlank() || query.isBlank()) {
            call.resolve(
                JSObject()
                    .put("ok", false)
                    .put("activeMatchOrdinal", 0)
                    .put("matches", 0),
            )
            return
        }
        host.runOnUiThread {
            host.webViewPool.findInPage(serviceId, query, forward) { ordinal, matches ->
                call.resolve(
                    JSObject()
                        .put("ok", true)
                        .put("activeMatchOrdinal", ordinal)
                        .put("matches", matches),
                )
            }
        }
    }

    @PluginMethod
    fun clearFindInPage(call: PluginCall) {
        val host = hostActivity ?: return call.reject("MainActivity is unavailable.")
        val serviceId = call.optNullableString("serviceId") ?: ""
        host.runOnUiThread {
            host.webViewPool.clearFindInPage(serviceId)
            call.resolve(JSObject().put("ok", true))
        }
    }

    // -------------------------------------------------------------------------
    // Shared Media Shelf & Armed 1-Tap File Chooser
    // -------------------------------------------------------------------------

    @PluginMethod
    fun listShelf(call: PluginCall) {
        val host = hostActivity ?: return call.reject("MainActivity is unavailable.")
        val (items, armedId) = host.shelfManager.getSnapshot()
        call.resolve(
            JSObject().apply {
                put("items", JSArray(items.toString()))
                put("armedItemId", armedId ?: JSONObject.NULL)
            },
        )
    }

    @PluginMethod
    fun pickFilesToShelf(call: PluginCall) {
        val host = hostActivity ?: return call.reject("MainActivity is unavailable.")
        host.shelfManager.launchPickFilesToShelf { items, armedId ->
            call.resolve(
                JSObject().apply {
                    put("items", JSArray(items.toString()))
                    put("armedItemId", armedId ?: JSONObject.NULL)
                },
            )
        }
    }

    @PluginMethod
    fun armShelfItem(call: PluginCall) {
        val host = hostActivity ?: return call.reject("MainActivity is unavailable.")
        val itemId = call.optNullableString("itemId")
        val (ok, armedId) = host.shelfManager.armShelfItem(itemId)
        call.resolve(
            JSObject().apply {
                put("ok", ok)
                put("armedItemId", armedId ?: JSONObject.NULL)
            },
        )
    }

    @PluginMethod
    fun copyShelfItem(call: PluginCall) {
        val host = hostActivity ?: return call.reject("MainActivity is unavailable.")
        val itemId = call.optNullableString("itemId") ?: ""
        val result = host.shelfManager.copyShelfItemToClipboard(itemId)
        result.fold(
            onSuccess = { call.resolve(JSObject().put("ok", true)) },
            onFailure = { err ->
                call.resolve(
                    JSObject()
                        .put("ok", false)
                        .put("error", err.message ?: "Failed to copy shelf item."),
                )
            },
        )
    }

    @PluginMethod
    fun shareShelfItem(call: PluginCall) {
        val host = hostActivity ?: return call.reject("MainActivity is unavailable.")
        val itemId = call.optNullableString("itemId") ?: ""
        val result = host.shelfManager.shareShelfItem(host, itemId)
        result.fold(
            onSuccess = { call.resolve(JSObject().put("ok", true)) },
            onFailure = { err ->
                call.resolve(
                    JSObject()
                        .put("ok", false)
                        .put("error", err.message ?: "Failed to share shelf item."),
                )
            },
        )
    }

    @PluginMethod
    fun removeShelfItem(call: PluginCall) {
        val host = hostActivity ?: return call.reject("MainActivity is unavailable.")
        val itemId = call.optNullableString("itemId") ?: ""
        val (items, armedId) = host.shelfManager.removeShelfItem(itemId)
        call.resolve(
            JSObject().apply {
                put("items", JSArray(items.toString()))
                put("armedItemId", armedId ?: JSONObject.NULL)
            },
        )
    }

    @PluginMethod
    fun clearShelf(call: PluginCall) {
        val host = hostActivity ?: return call.reject("MainActivity is unavailable.")
        host.shelfManager.clearShelf()
        call.resolve(JSObject().put("ok", true))
    }

    // -------------------------------------------------------------------------
    // Notification Center
    // -------------------------------------------------------------------------

    @PluginMethod
    fun listNotifications(call: PluginCall) {
        val host = hostActivity ?: return call.reject("MainActivity is unavailable.")
        val arr = host.securityManager.listNotificationsJson()
        call.resolve(JSObject().put("notifications", JSArray(arr.toString())))
    }

    @PluginMethod
    fun markAllNotificationsRead(call: PluginCall) {
        val host = hostActivity ?: return call.reject("MainActivity is unavailable.")
        val arr = host.securityManager.markAllNotificationsRead()
        call.resolve(JSObject().put("notifications", JSArray(arr.toString())))
    }

    @PluginMethod
    fun clearNotifications(call: PluginCall) {
        val host = hostActivity ?: return call.reject("MainActivity is unavailable.")
        host.securityManager.clearNotifications()
        call.resolve(JSObject().put("ok", true))
    }

    // -------------------------------------------------------------------------
    // App Lock (PBKDF2 PIN + Biometrics), Privacy Shield & Background Sync
    // -------------------------------------------------------------------------

    @PluginMethod
    fun getLockStatus(call: PluginCall) {
        val host = hostActivity ?: return call.reject("MainActivity is unavailable.")
        val sec = host.securityManager
        call.resolve(
            JSObject()
                .put("locked", sec.isLocked())
                .put("hasPin", sec.hasPin())
                .put("biometricAvailable", sec.isBiometricAvailable())
                .put("privacyShield", sec.isPrivacyShieldEnabled()),
        )
    }

    @PluginMethod
    fun setPin(call: PluginCall) {
        val host = hostActivity ?: return call.reject("MainActivity is unavailable.")
        val pin = call.getString("pin") ?: ""
        host.securityManager.setPin(pin).fold(
            onSuccess = { call.resolve(JSObject().put("ok", true)) },
            onFailure = { err ->
                call.resolve(
                    JSObject()
                        .put("ok", false)
                        .put("error", err.message ?: "Invalid PIN."),
                )
            },
        )
    }

    @PluginMethod
    fun disablePin(call: PluginCall) {
        val host = hostActivity ?: return call.reject("MainActivity is unavailable.")
        val currentPin = call.optNullableString("currentPin") ?: call.optNullableString("pin") ?: ""
        host.securityManager.disablePin(currentPin).fold(
            onSuccess = {
                host.runOnUiThread { host.webViewPool.setLockHidden(false) }
                call.resolve(JSObject().put("ok", true))
            },
            onFailure = { err ->
                call.resolve(
                    JSObject()
                        .put("ok", false)
                        .put("error", err.message ?: "Current PIN is incorrect."),
                )
            },
        )
    }

    @PluginMethod
    fun unlockWithPin(call: PluginCall) {
        val host = hostActivity ?: return call.reject("MainActivity is unavailable.")
        val pin = call.getString("pin") ?: ""
        val unlocked = host.securityManager.unlockWithPin(pin)
        if (unlocked) {
            host.runOnUiThread { host.webViewPool.setLockHidden(false) }
            call.resolve(JSObject().put("ok", true))
        } else {
            call.resolve(
                JSObject()
                    .put("ok", false)
                    .put("error", "Incorrect PIN."),
            )
        }
    }

    @PluginMethod
    fun unlockWithBiometrics(call: PluginCall) {
        val host = hostActivity ?: return call.reject("MainActivity is unavailable.")
        host.securityManager.unlockWithBiometrics(host) { ok, error ->
            if (ok) {
                host.runOnUiThread { host.webViewPool.setLockHidden(false) }
                call.resolve(JSObject().put("ok", true))
            } else {
                call.resolve(
                    JSObject()
                        .put("ok", false)
                        .put("error", error ?: "Biometric authentication failed."),
                )
            }
        }
    }

    @PluginMethod
    fun lockNow(call: PluginCall) {
        val host = hostActivity ?: return call.reject("MainActivity is unavailable.")
        val locked = host.securityManager.lockNow()
        if (locked) {
            host.runOnUiThread { host.webViewPool.setLockHidden(true) }
        }
        call.resolve(JSObject().put("ok", locked))
    }

    @PluginMethod
    fun setPrivacyShield(call: PluginCall) {
        val host = hostActivity ?: return call.reject("MainActivity is unavailable.")
        val enabled = call.getBoolean("enabled", false) ?: false
        host.securityManager.setPrivacyShield(host, enabled)
        call.resolve(JSObject().put("ok", true))
    }

    @PluginMethod
    fun setBackgroundSync(call: PluginCall) {
        val requested = call.getBoolean("enabled", false) ?: false
        if (!BackgroundSyncController.isForegroundSupported) {
            call.resolve(
                JSObject()
                    .put("ok", false)
                    .put("enabled", false),
            )
            return
        }
        val ok = BackgroundSyncController.setEnabled(context, requested)
        val activeState = BackgroundSyncController.isEnabled(context)
        call.resolve(
            JSObject()
                .put("ok", ok)
                .put("enabled", activeState),
        )
    }

    // -------------------------------------------------------------------------
    // Desktop ↔ Android Certificate-Pinned HTTPS LAN Sync
    // -------------------------------------------------------------------------

    @PluginMethod
    fun lanPing(call: PluginCall) {
        val host = hostActivity ?: return call.reject("MainActivity is unavailable.")
        val rawPairing = call.data.optJSONObject("pairing") ?: call.data
        lanExecutor.execute {
            val pairing = host.lanSyncClient.parseAndValidatePairing(rawPairing).getOrElse { err ->
                call.resolve(JSObject().put("ok", false).put("error", err.message))
                return@execute
            }
            host.lanSyncClient.ping(pairing).fold(
                onSuccess = { json -> call.resolve(JSObject.fromJSONObject(json)) },
                onFailure = { err ->
                    call.resolve(JSObject().put("ok", false).put("error", err.message))
                },
            )
        }
    }

    @PluginMethod
    fun lanPullConfig(call: PluginCall) {
        val host = hostActivity ?: return call.reject("MainActivity is unavailable.")
        val rawPairing = call.data.optJSONObject("pairing") ?: call.data
        lanExecutor.execute {
            val pairing = host.lanSyncClient.parseAndValidatePairing(rawPairing).getOrElse { err ->
                call.resolve(JSObject().put("ok", false).put("error", err.message))
                return@execute
            }
            host.lanSyncClient.pullConfig(pairing).fold(
                onSuccess = { pulledConfig ->
                    val saved = host.securityManager.saveConfig(
                        pulledConfig,
                        preserveLocalLockState = true,
                    )
                    host.runOnUiThread {
                        host.webViewPool.syncServicesFromJson(saved.optJSONArray("services"))
                    }
                    call.resolve(
                        JSObject()
                            .put("ok", true)
                            .put("config", JSObject.fromJSONObject(saved)),
                    )
                },
                onFailure = { err ->
                    call.resolve(JSObject().put("ok", false).put("error", err.message))
                },
            )
        }
    }

    @PluginMethod
    fun lanListRemoteShelf(call: PluginCall) {
        val host = hostActivity ?: return call.reject("MainActivity is unavailable.")
        val rawPairing = call.data.optJSONObject("pairing") ?: call.data
        lanExecutor.execute {
            val pairing = host.lanSyncClient.parseAndValidatePairing(rawPairing).getOrElse { err ->
                call.resolve(JSObject().put("ok", false).put("error", err.message))
                return@execute
            }
            host.lanSyncClient.listRemoteShelf(pairing).fold(
                onSuccess = { itemsArray ->
                    call.resolve(
                        JSObject()
                            .put("ok", true)
                            .put("items", JSArray(itemsArray.toString())),
                    )
                },
                onFailure = { err ->
                    call.resolve(JSObject().put("ok", false).put("error", err.message))
                },
            )
        }
    }

    @PluginMethod
    fun lanPullShelfItem(call: PluginCall) {
        val host = hostActivity ?: return call.reject("MainActivity is unavailable.")
        val rawPairing = call.data.optJSONObject("pairing")
        val remoteItemId = call.optNullableString("remoteItemId") ?: call.optNullableString("itemId")
        if (remoteItemId.isNullOrBlank()) {
            call.resolve(JSObject().put("ok", false).put("error", "remoteItemId is required."))
            return
        }

        lanExecutor.execute {
            val pairing = host.lanSyncClient.parseAndValidatePairing(rawPairing).getOrElse { err ->
                call.resolve(JSObject().put("ok", false).put("error", err.message))
                return@execute
            }
            host.lanSyncClient.pullShelfItem(pairing, remoteItemId, host.shelfManager).fold(
                onSuccess = { addedItem ->
                    call.resolve(
                        JSObject()
                            .put("ok", true)
                            .put("item", JSObject.fromJSONObject(addedItem)),
                    )
                },
                onFailure = { err ->
                    call.resolve(JSObject().put("ok", false).put("error", err.message))
                },
            )
        }
    }

    @PluginMethod
    fun lanPushShelfItem(call: PluginCall) {
        val host = hostActivity ?: return call.reject("MainActivity is unavailable.")
        val rawPairing = call.data.optJSONObject("pairing")
        val localItemId = call.optNullableString("localItemId") ?: call.optNullableString("itemId")
        if (localItemId.isNullOrBlank()) {
            call.resolve(JSObject().put("ok", false).put("error", "localItemId is required."))
            return
        }

        lanExecutor.execute {
            val pairing = host.lanSyncClient.parseAndValidatePairing(rawPairing).getOrElse { err ->
                call.resolve(JSObject().put("ok", false).put("error", err.message))
                return@execute
            }
            host.lanSyncClient.pushShelfItem(pairing, localItemId, host.shelfManager).fold(
                onSuccess = {
                    call.resolve(JSObject().put("ok", true))
                },
                onFailure = { err ->
                    call.resolve(JSObject().put("ok", false).put("error", err.message))
                },
            )
        }
    }

    // -------------------------------------------------------------------------
    // Native App Deep-Linking, Login QR Capture & Desktop-to-Phone LAN QR Relay
    // -------------------------------------------------------------------------

    @PluginMethod
    fun detectInstalledApps(call: PluginCall) {
        val host = hostActivity ?: return call.reject("MainActivity is unavailable.")
        val appsArray = host.appLinkManager.detectInstalledApps()
        call.resolve(JSObject().put("apps", JSArray(appsArray.toString())))
    }

    @PluginMethod
    fun captureServiceLoginQr(call: PluginCall) {
        val host = hostActivity ?: return call.reject("MainActivity is unavailable.")
        val serviceId = call.optNullableString("serviceId")
        val modeHint = call.optNullableString("modeHint") ?: "auto"
        if (serviceId.isNullOrBlank()) {
            call.resolve(
                JSObject()
                    .put("ok", false)
                    .put("error", "serviceId is required."),
            )
            return
        }
        host.runOnUiThread {
            host.webViewPool.captureServiceLoginQr(serviceId, modeHint) { resultJson ->
                call.resolve(JSObject.fromJSONObject(resultJson))
            }
        }
    }

    @PluginMethod
    fun switchServiceLoginMethod(call: PluginCall) {
        val host = hostActivity ?: return call.reject("MainActivity is unavailable.")
        val serviceId = call.optNullableString("serviceId")
        val method = call.optNullableString("method")?.trim()?.lowercase()
        if (serviceId.isNullOrBlank() || method.isNullOrBlank()) {
            call.resolve(
                JSObject()
                    .put("ok", false)
                    .put("error", "serviceId and method are required."),
            )
            return
        }
        if (method == "teams-com") {
            host.securityManager.updateServiceUrlInConfig(
                serviceId,
                ServiceWebViewPool.TEAMS_COM_FALLBACK_URL,
            )
        }
        host.runOnUiThread {
            host.webViewPool.switchServiceLoginMethod(serviceId, method) { resultJson ->
                call.resolve(JSObject.fromJSONObject(resultJson))
            }
        }
    }

    @PluginMethod
    fun submitPhonePairingNumber(call: PluginCall) {
        val host = hostActivity ?: return call.reject("MainActivity is unavailable.")
        val serviceId = call.optNullableString("serviceId")
        val phoneNumber = call.optNullableString("phoneNumber")
        if (serviceId.isNullOrBlank()) {
            call.resolve(
                JSObject()
                    .put("ok", false)
                    .put("error", "serviceId is required."),
            )
            return
        }
        if (phoneNumber.isNullOrBlank()) {
            call.resolve(
                JSObject()
                    .put("ok", false)
                    .put("error", "phoneNumber is required."),
            )
            return
        }
        host.runOnUiThread {
            host.webViewPool.submitWhatsAppPhonePairing(serviceId, phoneNumber) { resultJson ->
                call.resolve(JSObject.fromJSONObject(resultJson))
            }
        }
    }

    @PluginMethod
    fun triggerNativeAppLink(call: PluginCall) {
        val host = hostActivity ?: return call.reject("MainActivity is unavailable.")
        val recipeId = call.optNullableString("recipeId")
        if (recipeId.isNullOrBlank()) {
            call.resolve(
                JSObject()
                    .put("ok", false)
                    .put("actionTaken", "failed")
                    .put("message", "recipeId is required."),
            )
            return
        }
        val qrText = call.optNullableString("qrText")
        val qrImageDataUrl = call.optNullableString("qrImageDataUrl")
        val pairingCode = call.optNullableString("pairingCode")
        val launchAdjacent = call.getBoolean("launchAdjacent", false) ?: false
        val saveOnly = call.getBoolean("saveOnly", false) ?: false
        val autoCleanupMs = if (call.data.has("autoCleanupMs") && !call.data.isNull("autoCleanupMs")) {
            call.data.optLong("autoCleanupMs", 120_000L)
        } else {
            120_000L
        }

        host.runOnUiThread {
            val outcome = host.appLinkManager.executeTriggerLink(
                recipeId = recipeId,
                qrText = qrText,
                qrImageDataUrl = qrImageDataUrl,
                pairingCode = pairingCode,
                launchAdjacent = launchAdjacent,
                autoCleanupMs = autoCleanupMs,
                saveOnly = saveOnly,
            )
            call.resolve(JSObject.fromJSONObject(outcome))
        }
    }

    @PluginMethod
    fun openInstalledNativeApp(call: PluginCall) {
        val host = hostActivity ?: return call.reject("MainActivity is unavailable.")
        val recipeId = call.optNullableString("recipeId")
        if (recipeId.isNullOrBlank()) {
            call.resolve(
                JSObject()
                    .put("ok", false)
                    .put("error", "recipeId is required."),
            )
            return
        }
        val launchAdjacent = call.getBoolean("launchAdjacent", false) ?: false
        host.runOnUiThread {
            val (ok, pkg) = host.appLinkManager.openInstalledNativeApp(recipeId, launchAdjacent)
            val ret = JSObject().put("ok", ok)
            if (pkg != null) {
                ret.put("packageName", pkg)
            } else if (!ok) {
                ret.put("error", "Native app is not installed on this phone.")
            }
            call.resolve(ret)
        }
    }

    @PluginMethod
    fun lanFetchLoginQr(call: PluginCall) {
        val host = hostActivity ?: return call.reject("MainActivity is unavailable.")
        val rawPairing = call.data.optJSONObject("pairing")
        val serviceId = call.optNullableString("serviceId")
        if (rawPairing == null || serviceId.isNullOrBlank()) {
            call.resolve(
                JSObject()
                    .put("ok", false)
                    .put("serviceId", serviceId ?: "")
                    .put("recipeId", "custom")
                    .put("serviceName", "")
                    .put("capturedAt", Instant.now().toString())
                    .put(
                        "error",
                        if (rawPairing == null) "pairing is required." else "serviceId is required.",
                    ),
            )
            return
        }

        lanExecutor.execute {
            val snapshotJson = host.lanSyncClient.fetchLoginQr(rawPairing, serviceId)
            call.resolve(JSObject.fromJSONObject(snapshotJson))
        }
    }

    // -------------------------------------------------------------------------
    // Helpers
    // -------------------------------------------------------------------------

    private fun parseRectBounds(obj: JSONObject?): ServiceWebViewPool.RectBounds? {
        if (obj == null) return null
        val x = obj.optDouble("x", Double.NaN)
        val y = obj.optDouble("y", Double.NaN)
        val w = obj.optDouble("width", Double.NaN)
        val h = obj.optDouble("height", Double.NaN)
        if (x.isNaN() || y.isNaN() || w.isNaN() || h.isNaN()) return null
        return ServiceWebViewPool.RectBounds(x = x, y = y, width = w, height = h)
    }

    private fun PluginCall.optNullableString(key: String): String? {
        if (!data.has(key) || data.isNull(key)) return null
        val value = data.optString(key, "")
        return value.takeIf { it.isNotBlank() && it != "null" }
    }
}
