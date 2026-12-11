package io.onechatapp.mobile.engine

import android.Manifest
import android.app.Activity
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.view.WindowManager
import androidx.appcompat.app.AppCompatActivity
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricPrompt
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import io.onechatapp.mobile.MainActivity
import io.onechatapp.mobile.R
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.security.MessageDigest
import java.security.SecureRandom
import java.time.Instant
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.PBEKeySpec

/**
 * Manages atomic `app-config.json` persistence, PBKDF2-HMAC-SHA256 PIN storage in isolated
 * `security-prefs`, AndroidX BiometricPrompt authentication, `FLAG_SECURE` privacy shield,
 * unread badge aggregation, and DND-aware native Android notification dispatching.
 */
class SecurityAndNotificationManager(private val context: Context) {

    data class BadgeCount(val direct: Int, val indirect: Int)

    private val appContext: Context = context.applicationContext
    private val configLock = Any()
    private val notifLock = Any()
    private val configFile = File(appContext.filesDir, "app-config.json")
    private val notificationsFile = File(appContext.filesDir, "notifications.json")
    private val prefs = appContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    private val secureRandom = SecureRandom()

    private val badges = ConcurrentHashMap<String, BadgeCount>()
    private var notificationHistory: MutableList<JSONObject> = mutableListOf()

    @Volatile
    private var cachedConfig: JSONObject

    @Volatile
    private var locked: Boolean = false

    @Volatile
    private var lastBackgroundTimestampMs: Long = 0L

    init {
        ensureNotificationChannel()
        cachedConfig = loadOrInitializeConfig()
        notificationHistory = loadNotificationsFromDisk()
        locked = hasPin()
    }

    // -------------------------------------------------------------------------
    // AppConfig Atomic Persistence & Backup JSON
    // -------------------------------------------------------------------------

    fun getConfig(): JSONObject = synchronized(configLock) {
        sanitizeConfigForClient(cloneJson(cachedConfig))
    }

    fun saveConfig(candidate: JSONObject, preserveLocalLockState: Boolean = true): JSONObject =
        synchronized(configLock) {
            val normalized = validateAndNormalizeConfig(candidate, preserveLocalLockState)
            persistJsonAtomically(configFile, normalized)
            cachedConfig = normalized
            sanitizeConfigForClient(cloneJson(normalized))
        }

    fun updateServiceDisplayModeInConfig(serviceId: String, mode: String): JSONObject =
        synchronized(configLock) {
            val copy = cloneJson(cachedConfig)
            val services = copy.optJSONArray("services") ?: JSONArray()
            for (i in 0 until services.length()) {
                val svc = services.optJSONObject(i) ?: continue
                if (svc.optString("id") == serviceId) {
                    svc.put("mobileDisplayMode", mode)
                }
            }
            persistJsonAtomically(configFile, copy)
            cachedConfig = copy
            sanitizeConfigForClient(cloneJson(copy))
        }

    fun updateServiceUrlInConfig(serviceId: String, newUrl: String): JSONObject =
        synchronized(configLock) {
            val copy = cloneJson(cachedConfig)
            val trimmed = newUrl.trim()
            if (ServiceWebViewPool.isSafeHttpUrl(trimmed)) {
                val services = copy.optJSONArray("services") ?: JSONArray()
                for (i in 0 until services.length()) {
                    val svc = services.optJSONObject(i) ?: continue
                    if (svc.optString("id") == serviceId) {
                        svc.put("url", trimmed)
                    }
                }
                persistJsonAtomically(configFile, copy)
                cachedConfig = copy
            }
            sanitizeConfigForClient(cloneJson(copy))
        }

    fun getServiceName(serviceId: String): String = synchronized(configLock) {
        val services = cachedConfig.optJSONArray("services") ?: return@synchronized "Account"
        for (i in 0 until services.length()) {
            val svc = services.optJSONObject(i) ?: continue
            if (svc.optString("id") == serviceId) {
                val name = svc.optString("name", "").trim()
                if (name.isNotEmpty()) return@synchronized name
            }
        }
        "Account"
    }

    fun exportBackupJson(): String = synchronized(configLock) {
        val safeConfig = sanitizeConfigForClient(cloneJson(cachedConfig))
        safeConfig.optJSONObject("settings")?.put("appLockEnabled", false)
        val envelope = JSONObject().apply {
            put("format", "onechat-backup")
            put("version", 1)
            put("exportedAt", Instant.now().toString())
            put("config", safeConfig)
        }
        envelope.toString(2)
    }

    fun importBackupJson(rawJson: String): Result<JSONObject> = synchronized(configLock) {
        try {
            val parsed = JSONObject(rawJson)
            if (parsed.optString("format") != "onechat-backup" || parsed.optInt("version", -1) != 1) {
                return Result.failure(IllegalArgumentException("Invalid OneChatApp backup envelope."))
            }
            val configObj = parsed.optJSONObject("config")
                ?: return Result.failure(IllegalArgumentException("Backup payload is missing config object."))
            if (!isStructurallyValidConfig(configObj)) {
                return Result.failure(IllegalArgumentException("Backup config failed structural validation."))
            }
            val saved = saveConfig(configObj, preserveLocalLockState = true)
            Result.success(saved)
        } catch (e: Exception) {
            Result.failure(IllegalArgumentException(e.message ?: "Backup JSON could not be parsed."))
        }
    }

    private fun loadOrInitializeConfig(): JSONObject {
        if (configFile.exists()) {
            try {
                val raw = configFile.readText(Charsets.UTF_8)
                val parsed = JSONObject(raw)
                if (isStructurallyValidConfig(parsed)) {
                    val normalized = validateAndNormalizeConfig(parsed, preserveLocalLockState = true)
                    if (!prefs.getBoolean(KEY_MIGRATED_RESPONSIVE_V103, false)) {
                        val services = normalized.optJSONArray("services")
                        if (services != null) {
                            for (i in 0 until services.length()) {
                                services.optJSONObject(i)?.put("mobileDisplayMode", "auto")
                            }
                        }
                        persistJsonAtomically(configFile, normalized)
                        prefs.edit().putBoolean(KEY_MIGRATED_RESPONSIVE_V103, true).apply()
                    }
                    return normalized
                }
            } catch (_: Exception) {
                // Fall back safely to default schema-valid config
            }
        }
        val defaults = createDefaultConfigJson()
        persistJsonAtomically(configFile, defaults)
        prefs.edit().putBoolean(KEY_MIGRATED_RESPONSIVE_V103, true).apply()
        return defaults
    }

    private fun isStructurallyValidConfig(obj: JSONObject): Boolean {
        if (obj.optInt("version", -1) != 1) return false
        if (obj.optString("activeWorkspaceId").isBlank()) return false
        val workspaces = obj.optJSONArray("workspaces") ?: return false
        if (workspaces.length() == 0) return false
        if (obj.optJSONArray("services") == null) return false
        if (obj.optJSONArray("snippets") == null) return false
        if (obj.optJSONObject("settings") == null) return false
        return true
    }

    private fun validateAndNormalizeConfig(
        source: JSONObject,
        preserveLocalLockState: Boolean,
    ): JSONObject {
        val copy = if (isStructurallyValidConfig(source)) {
            cloneJson(source)
        } else {
            createDefaultConfigJson()
        }

        // Ensure nullable non-optional schema keys remain explicit JSONObject.NULL
        val workspaces = copy.optJSONArray("workspaces") ?: JSONArray()
        for (i in 0 until workspaces.length()) {
            val ws = workspaces.optJSONObject(i) ?: continue
            if (!ws.has("activeServiceId") || ws.isNull("activeServiceId")) {
                ws.put("activeServiceId", JSONObject.NULL)
            }
            if (!ws.has("splitServiceId") || ws.isNull("splitServiceId")) {
                ws.put("splitServiceId", JSONObject.NULL)
            }
        }

        val settings = copy.optJSONObject("settings") ?: JSONObject().also { copy.put("settings", it) }
        if (!settings.has("dndUntil") || settings.isNull("dndUntil")) {
            settings.put("dndUntil", JSONObject.NULL)
        }
        settings.remove("lockHash")
        settings.remove("lockSalt")
        if (preserveLocalLockState) {
            settings.put("appLockEnabled", hasPin())
        }
        return copy
    }

    private fun sanitizeConfigForClient(config: JSONObject): JSONObject {
        val settings = config.optJSONObject("settings")
        if (settings != null) {
            settings.remove("lockHash")
            settings.remove("lockSalt")
            settings.put("appLockEnabled", hasPin())
            if (!settings.has("dndUntil") || settings.isNull("dndUntil")) {
                settings.put("dndUntil", JSONObject.NULL)
            }
        }
        return config
    }

    private fun createDefaultConfigJson(): JSONObject {
        val now = Instant.now().toString()
        val workspaces = JSONArray()
            .put(
                JSONObject()
                    .put("id", "ws-work")
                    .put("name", "Work")
                    .put("icon", "\uD83D\uDCBC")
                    .put("isMuted", false)
                    .put("order", 0)
                    .put("activeServiceId", "svc-zalo-work")
                    .put("splitServiceId", JSONObject.NULL)
                    .put("splitRatio", 0.5),
            )
            .put(
                JSONObject()
                    .put("id", "ws-personal")
                    .put("name", "Personal")
                    .put("icon", "\uD83C\uDFE0")
                    .put("isMuted", false)
                    .put("order", 1)
                    .put("activeServiceId", "svc-messenger-personal")
                    .put("splitServiceId", JSONObject.NULL)
                    .put("splitRatio", 0.5),
            )

        val services = JSONArray()
            .put(
                JSONObject()
                    .put("id", "svc-zalo-work")
                    .put("workspaceId", "ws-work")
                    .put("recipeId", "zalo")
                    .put("name", "Zalo")
                    .put("url", "https://chat.zalo.me")
                    .put("customCss", "")
                    .put("isMuted", false)
                    .put("audioMuted", false)
                    .put("zoomFactor", 1)
                    .put("hibernationMinutes", 0)
                    .put("order", 0)
                    .put("createdAt", now),
            )
            .put(
                JSONObject()
                    .put("id", "svc-telegram-work")
                    .put("workspaceId", "ws-work")
                    .put("recipeId", "telegram")
                    .put("name", "Telegram")
                    .put("url", "https://web.telegram.org/a/")
                    .put("customCss", "")
                    .put("isMuted", false)
                    .put("audioMuted", false)
                    .put("zoomFactor", 1)
                    .put("hibernationMinutes", 30)
                    .put("order", 1)
                    .put("createdAt", now),
            )
            .put(
                JSONObject()
                    .put("id", "svc-teams-work")
                    .put("workspaceId", "ws-work")
                    .put("recipeId", "teams")
                    .put("name", "Microsoft Teams")
                    .put("url", "https://teams.cloud.microsoft")
                    .put("customCss", "")
                    .put("isMuted", false)
                    .put("audioMuted", false)
                    .put("zoomFactor", 1)
                    .put("hibernationMinutes", 30)
                    .put("order", 2)
                    .put("createdAt", now),
            )
            .put(
                JSONObject()
                    .put("id", "svc-messenger-personal")
                    .put("workspaceId", "ws-personal")
                    .put("recipeId", "messenger")
                    .put("name", "Messenger")
                    .put("url", "https://www.messenger.com")
                    .put("customCss", "")
                    .put("isMuted", false)
                    .put("audioMuted", false)
                    .put("zoomFactor", 1)
                    .put("hibernationMinutes", 30)
                    .put("order", 0)
                    .put("createdAt", now),
            )

        val snippets = JSONArray()
            .put(
                JSONObject()
                    .put("id", "snip-brb")
                    .put("title", "Be right back")
                    .put("content", "On it—will follow up in a few minutes!")
                    .put("order", 0),
            )
            .put(
                JSONObject()
                    .put("id", "snip-thanks")
                    .put("title", "Quick thanks")
                    .put("content", "Thanks for the update, received!")
                    .put("order", 1),
            )

        val settings = JSONObject()
            .put("theme", "system")
            .put("globalDnd", false)
            .put("dndUntil", JSONObject.NULL)
            .put("minimizeToTray", true)
            .put("launchOnStartup", false)
            .put("spellcheckEnabled", true)
            .put("autoSubfolderDownloads", true)
            .put("appLockEnabled", hasPin())
            .put("autoLockMinutes", 15)

        return JSONObject()
            .put("version", 1)
            .put("activeWorkspaceId", "ws-work")
            .put("workspaces", workspaces)
            .put("services", services)
            .put("snippets", snippets)
            .put("settings", settings)
    }

    // -------------------------------------------------------------------------
    // PBKDF2 PIN Hashing, Biometrics & FLAG_SECURE Privacy Shield
    // -------------------------------------------------------------------------

    fun hasPin(): Boolean {
        val hash = prefs.getString(KEY_PIN_HASH, null)
        val salt = prefs.getString(KEY_PIN_SALT, null)
        return !hash.isNullOrBlank() && !salt.isNullOrBlank()
    }

    fun isLocked(): Boolean = locked

    fun setLocked(value: Boolean) {
        locked = value
    }

    fun isPrivacyShieldEnabled(): Boolean = prefs.getBoolean(KEY_PRIVACY_SHIELD, false)

    fun setPrivacyShield(activity: Activity?, enabled: Boolean) {
        prefs.edit().putBoolean(KEY_PRIVACY_SHIELD, enabled).apply()
        activity?.runOnUiThread {
            if (enabled) {
                activity.window?.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
            } else {
                activity.window?.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
            }
        }
    }

    fun applyStoredWindowSecurity(activity: Activity) {
        if (isPrivacyShieldEnabled()) {
            activity.window?.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        }
    }

    fun onAppBackgrounded() {
        lastBackgroundTimestampMs = System.currentTimeMillis()
    }

    /**
     * Checks auto-lock timeout on foreground resume and returns true if the app transitioned to locked.
     */
    fun onAppForegrounded(): Boolean {
        if (!hasPin() || locked) return locked
        val bgTs = lastBackgroundTimestampMs
        if (bgTs <= 0L) return false
        val autoLockMinutes = synchronized(configLock) {
            cachedConfig.optJSONObject("settings")?.optInt("autoLockMinutes", 15) ?: 15
        }
        if (autoLockMinutes > 0) {
            val elapsedMs = System.currentTimeMillis() - bgTs
            if (elapsedMs >= autoLockMinutes * 60_000L) {
                locked = true
            }
        }
        return locked
    }

    fun setPin(rawPin: String): Result<Unit> {
        val trimmed = rawPin.trim()
        if (trimmed.length < MIN_PIN_LENGTH || trimmed.length > MAX_PIN_LENGTH) {
            return Result.failure(
                IllegalArgumentException("PIN must be between $MIN_PIN_LENGTH and $MAX_PIN_LENGTH characters."),
            )
        }

        val salt = ByteArray(SALT_BYTES).also { secureRandom.nextBytes(it) }
        val derived = derivePbkdf2(trimmed, salt)

        prefs.edit()
            .putString(KEY_PIN_HASH, derived.toHex())
            .putString(KEY_PIN_SALT, salt.toHex())
            .apply()

        synchronized(configLock) {
            cachedConfig.optJSONObject("settings")?.put("appLockEnabled", true)
            persistJsonAtomically(configFile, cachedConfig)
        }
        return Result.success(Unit)
    }

    fun verifyPin(rawPin: String): Boolean {
        val trimmed = rawPin.trim()
        if (trimmed.isEmpty()) return false
        val storedHashHex = prefs.getString(KEY_PIN_HASH, null) ?: return false
        val storedSaltHex = prefs.getString(KEY_PIN_SALT, null) ?: return false

        return try {
            val expectedBytes = storedHashHex.hexToBytes()
            val saltBytes = storedSaltHex.hexToBytes()
            val actualBytes = derivePbkdf2(trimmed, saltBytes)
            MessageDigest.isEqual(expectedBytes, actualBytes)
        } catch (_: Exception) {
            false
        }
    }

    fun disablePin(currentPin: String): Result<Unit> {
        if (!verifyPin(currentPin)) {
            return Result.failure(IllegalArgumentException("Current PIN is incorrect."))
        }
        prefs.edit()
            .remove(KEY_PIN_HASH)
            .remove(KEY_PIN_SALT)
            .apply()
        locked = false
        synchronized(configLock) {
            cachedConfig.optJSONObject("settings")?.put("appLockEnabled", false)
            persistJsonAtomically(configFile, cachedConfig)
        }
        return Result.success(Unit)
    }

    fun unlockWithPin(pin: String): Boolean {
        if (!hasPin() || verifyPin(pin)) {
            locked = false
            return true
        }
        return false
    }

    fun lockNow(): Boolean {
        if (!hasPin() && !isBiometricAvailable()) {
            return false
        }
        locked = true
        return true
    }

    fun isBiometricAvailable(): Boolean {
        return try {
            val result = BiometricManager.from(appContext).canAuthenticate(
                BiometricManager.Authenticators.BIOMETRIC_STRONG or
                    BiometricManager.Authenticators.BIOMETRIC_WEAK,
            )
            result == BiometricManager.BIOMETRIC_SUCCESS
        } catch (_: Exception) {
            false
        }
    }

    fun unlockWithBiometrics(
        activity: AppCompatActivity,
        onResult: (ok: Boolean, error: String?) -> Unit,
    ) {
        if (!isBiometricAvailable()) {
            onResult(false, "Biometric authentication is not available on this device.")
            return
        }

        activity.runOnUiThread {
            try {
                val executor = ContextCompat.getMainExecutor(activity)
                val prompt = BiometricPrompt(
                    activity,
                    executor,
                    object : BiometricPrompt.AuthenticationCallback() {
                        override fun onAuthenticationSucceeded(
                            result: BiometricPrompt.AuthenticationResult,
                        ) {
                            locked = false
                            onResult(true, null)
                        }

                        override fun onAuthenticationError(errorCode: Int, errString: CharSequence) {
                            onResult(false, errString.toString())
                        }

                        override fun onAuthenticationFailed() {
                            // BiometricPrompt stays open for retry until user cancels or max attempts hit
                        }
                    },
                )

                val promptInfo = BiometricPrompt.PromptInfo.Builder()
                    .setTitle("Unlock OneChatApp")
                    .setSubtitle("Authenticate to access your messaging workspaces")
                    .setNegativeButtonText("Use PIN")
                    .setAllowedAuthenticators(
                        BiometricManager.Authenticators.BIOMETRIC_STRONG or
                            BiometricManager.Authenticators.BIOMETRIC_WEAK,
                    )
                    .build()

                prompt.authenticate(promptInfo)
            } catch (e: Exception) {
                onResult(false, e.message ?: "Failed to launch biometric prompt.")
            }
        }
    }

    private fun derivePbkdf2(pin: String, salt: ByteArray): ByteArray {
        val spec = PBEKeySpec(pin.toCharArray(), salt, PBKDF2_ITERATIONS, PBKDF2_KEY_BITS)
        return try {
            val factory = SecretKeyFactory.getInstance(PBKDF2_ALGORITHM)
            factory.generateSecret(spec).encoded
        } finally {
            spec.clearPassword()
        }
    }

    // -------------------------------------------------------------------------
    // Unread Badges & Native Notification Center
    // -------------------------------------------------------------------------

    /**
     * Updates badge count for [serviceId]. Returns full badge map JSON if changed, or null if unchanged.
     */
    fun updateBadge(serviceId: String, direct: Int, indirect: Int): JSONObject? {
        val safeDirect = direct.coerceIn(0, 9999)
        val safeIndirect = indirect.coerceIn(0, 9999)
        val next = BadgeCount(safeDirect, safeIndirect)
        val previous = badges.put(serviceId, next)
        if (previous == next) {
            return null
        }
        return getBadgesJson()
    }

    fun resetBadge(serviceId: String): JSONObject {
        badges[serviceId] = BadgeCount(0, 0)
        return getBadgesJson()
    }

    fun getBadgesJson(): JSONObject {
        val root = JSONObject()
        for ((serviceId, count) in badges.entries) {
            root.put(
                serviceId,
                JSONObject()
                    .put("direct", count.direct)
                    .put("indirect", count.indirect),
            )
        }
        return root
    }

    fun recordNotification(serviceId: String, rawTitle: String, rawBody: String): JSONObject? {
        val configSnapshot = synchronized(configLock) { cloneJson(cachedConfig) }
        val services = configSnapshot.optJSONArray("services") ?: return null
        var matchedService: JSONObject? = null
        for (i in 0 until services.length()) {
            val candidate = services.optJSONObject(i) ?: continue
            if (candidate.optString("id") == serviceId) {
                matchedService = candidate
                break
            }
        }
        val service = matchedService ?: return null
        val workspaceId = service.optString("workspaceId")
        val serviceName = service.optString("name", "Chat")

        val workspaces = configSnapshot.optJSONArray("workspaces") ?: JSONArray()
        var matchedWorkspace: JSONObject? = null
        for (i in 0 until workspaces.length()) {
            val ws = workspaces.optJSONObject(i) ?: continue
            if (ws.optString("id") == workspaceId) {
                matchedWorkspace = ws
                break
            }
        }

        val cleanTitle = rawTitle.trim().take(200).ifEmpty { serviceName }
        val cleanBody = rawBody.trim().take(500)
        val record = JSONObject()
            .put("id", "notif_${UUID.randomUUID()}")
            .put("serviceId", serviceId)
            .put("workspaceId", workspaceId)
            .put("serviceName", serviceName)
            .put("title", cleanTitle)
            .put("body", cleanBody)
            .put("timestamp", Instant.now().toString())
            .put("read", false)

        synchronized(notifLock) {
            notificationHistory.add(0, record)
            if (notificationHistory.size > MAX_NOTIFICATIONS) {
                notificationHistory = notificationHistory.subList(0, MAX_NOTIFICATIONS).toMutableList()
            }
            persistNotificationsLocked()
        }

        val settings = configSnapshot.optJSONObject("settings") ?: JSONObject()
        if (!isNotificationSuppressed(service, matchedWorkspace, settings)) {
            postSystemNotification(serviceId, serviceName, cleanTitle, cleanBody)
        }

        return cloneJson(record)
    }

    fun listNotificationsJson(): JSONArray = synchronized(notifLock) {
        val arr = JSONArray()
        for (item in notificationHistory) {
            arr.put(cloneJson(item))
        }
        arr
    }

    fun markAllNotificationsRead(): JSONArray = synchronized(notifLock) {
        for (item in notificationHistory) {
            item.put("read", true)
        }
        persistNotificationsLocked()
        val arr = JSONArray()
        for (item in notificationHistory) {
            arr.put(cloneJson(item))
        }
        arr
    }

    fun clearNotifications() {
        synchronized(notifLock) {
            notificationHistory.clear()
            persistNotificationsLocked()
        }
        try {
            NotificationManagerCompat.from(appContext).cancelAll()
        } catch (_: Exception) {
            // Ignore cancellation errors if notifications are restricted
        }
    }

    private fun isNotificationSuppressed(
        service: JSONObject,
        workspace: JSONObject?,
        settings: JSONObject,
    ): Boolean {
        if (settings.optBoolean("globalDnd", false)) return true

        if (!settings.isNull("dndUntil")) {
            val dndUntil = settings.optString("dndUntil", "")
            if (dndUntil.isNotBlank()) {
                try {
                    if (Instant.parse(dndUntil).toEpochMilli() > System.currentTimeMillis()) {
                        return true
                    }
                } catch (_: Exception) {
                    // Ignore malformed timestamp
                }
            }
        }

        if (workspace?.optBoolean("isMuted", false) == true) return true
        if (service.optBoolean("isMuted", false)) return true
        return false
    }

    private fun ensureNotificationChannel() {
        val manager =
            appContext.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
                ?: return
        if (manager.getNotificationChannel(CHANNEL_MESSAGES) == null) {
            val channel = NotificationChannel(
                CHANNEL_MESSAGES,
                "Workspace Messages",
                NotificationManager.IMPORTANCE_DEFAULT,
            ).apply {
                description = "Incoming notifications from active messaging workspaces"
                enableVibration(true)
            }
            manager.createNotificationChannel(channel)
        }
    }

    private fun postSystemNotification(
        serviceId: String,
        serviceName: String,
        title: String,
        body: String,
    ) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val granted = ContextCompat.checkSelfPermission(
                appContext,
                Manifest.permission.POST_NOTIFICATIONS,
            ) == PackageManager.PERMISSION_GRANTED
            if (!granted) return
        }

        try {
            val launchIntent = Intent(appContext, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
                putExtra("focusServiceId", serviceId)
            }
            val pendingIntent = PendingIntent.getActivity(
                appContext,
                serviceId.hashCode(),
                launchIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )

            val notification = NotificationCompat.Builder(appContext, CHANNEL_MESSAGES)
                .setSmallIcon(R.mipmap.ic_launcher)
                .setContentTitle("$serviceName — $title")
                .setContentText(body)
                .setStyle(NotificationCompat.BigTextStyle().bigText(body))
                .setAutoCancel(true)
                .setContentIntent(pendingIntent)
                .setPriority(NotificationCompat.PRIORITY_DEFAULT)
                .build()

            NotificationManagerCompat.from(appContext)
                .notify((System.currentTimeMillis() and 0x7FFFFFFF).toInt(), notification)
        } catch (_: SecurityException) {
            // Notification permission revoked dynamically
        }
    }

    private fun loadNotificationsFromDisk(): MutableList<JSONObject> {
        if (!notificationsFile.exists()) return mutableListOf()
        return try {
            val arr = JSONArray(notificationsFile.readText(Charsets.UTF_8))
            val list = mutableListOf<JSONObject>()
            for (i in 0 until minOf(arr.length(), MAX_NOTIFICATIONS)) {
                val obj = arr.optJSONObject(i) ?: continue
                list.add(obj)
            }
            list
        } catch (_: Exception) {
            mutableListOf()
        }
    }

    private fun persistNotificationsLocked() {
        val arr = JSONArray()
        for (item in notificationHistory) {
            arr.put(item)
        }
        persistTextAtomically(notificationsFile, arr.toString())
    }

    // -------------------------------------------------------------------------
    // Helpers
    // -------------------------------------------------------------------------

    private fun cloneJson(obj: JSONObject): JSONObject = JSONObject(obj.toString())

    private fun persistJsonAtomically(target: File, json: JSONObject) {
        persistTextAtomically(target, json.toString(2))
    }

    private fun persistTextAtomically(target: File, content: String) {
        target.parentFile?.mkdirs()
        val tmpFile = File(target.parentFile, "${target.name}.tmp")
        FileOutputStream(tmpFile).use { fos ->
            fos.write(content.toByteArray(Charsets.UTF_8))
            fos.flush()
            try {
                fos.fd.sync()
            } catch (_: Exception) {
                // Ignore fsync failure on virtualized filesystems
            }
        }
        if (!tmpFile.renameTo(target)) {
            tmpFile.copyTo(target, overwrite = true)
            tmpFile.delete()
        }
    }

    private fun ByteArray.toHex(): String = joinToString("") { "%02x".format(it) }

    private fun String.hexToBytes(): ByteArray {
        check(length % 2 == 0) { "Invalid hex length" }
        return ByteArray(length / 2) { idx ->
            substring(idx * 2, idx * 2 + 2).toInt(16).toByte()
        }
    }

    companion object {
        private const val PREFS_NAME = "security-prefs"
        private const val KEY_PIN_HASH = "pin_hash_hex"
        private const val KEY_PIN_SALT = "pin_salt_hex"
        private const val KEY_PRIVACY_SHIELD = "privacy_shield"
        private const val KEY_MIGRATED_RESPONSIVE_V103 = "migrated_default_responsive_v103"

        private const val PBKDF2_ALGORITHM = "PBKDF2WithHmacSHA256"
        private const val PBKDF2_ITERATIONS = 120_000
        private const val PBKDF2_KEY_BITS = 256
        private const val SALT_BYTES = 16
        private const val MIN_PIN_LENGTH = 4
        private const val MAX_PIN_LENGTH = 32

        private const val CHANNEL_MESSAGES = "onechat_messages"
        private const val MAX_NOTIFICATIONS = 100
    }
}
