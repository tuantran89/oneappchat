package io.onechatapp.mobile.engine

import android.Manifest
import android.app.Activity
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ClipboardManager
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.MediaScannerConnection
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.provider.MediaStore
import android.util.Base64
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import io.onechatapp.mobile.MainActivity
import io.onechatapp.mobile.R
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.Collections

/**
 * Manages Play-Store-compliant native messaging app discovery, allowlisted auth deep-link
 * handoff, temporary Gallery QR persistence with automatic cleanup, high-priority linking assist
 * notifications, and clipboard pairing-code linking for Same-Phone and Desktop-to-Phone sign-in.
 */
class NativeAppLinkManager(private val activity: Activity) {

    private val context: Context
        get() = activity.applicationContext

    private data class NativeAppSpec(
        val recipeId: String,
        val appName: String,
        val candidatePackages: List<String>,
        val supportsInstantQrDeepLink: Boolean,
        val supportsGalleryQrScan: Boolean,
        val supportsPhoneCodeLink: Boolean,
    )

    private val mainHandler = Handler(Looper.getMainLooper())
    private val trackedMediaUris: MutableSet<Uri> = Collections.synchronizedSet(LinkedHashSet())
    private val trackedCacheFiles: MutableSet<File> = Collections.synchronizedSet(LinkedHashSet())

    @Volatile
    private var lastLinkTriggeredAtMs: Long = 0L

    init {
        ensureLinkAssistNotificationChannel()
    }

    /**
     * Detects which supported native messaging apps are installed on this Android device using
     * explicit `<queries>` package declarations.
     */
    fun detectInstalledApps(): JSONArray {
        val result = JSONArray()
        for (spec in APP_SPECS) {
            val matchedPkg = spec.candidatePackages.firstOrNull { isPackageInstalled(it) }
            val installed = matchedPkg != null
            val item = JSONObject()
                .put("recipeId", spec.recipeId)
                .put("packageName", matchedPkg ?: spec.candidatePackages.first())
                .put("appName", spec.appName)
                .put("installed", installed)
                .put("supportsInstantQrDeepLink", spec.supportsInstantQrDeepLink)
                .put("supportsGalleryQrScan", spec.supportsGalleryQrScan)
                .put("supportsPhoneCodeLink", spec.supportsPhoneCodeLink)
            result.put(item)
        }
        return result
    }

    /**
     * Strict allowlist matching `@onechat/shared`'s `isAllowedNativeAuthDeepLink`.
     * Rejects `javascript:`, `file:`, `content:`, `data:`, `intent:`, and unapproved URLs.
     */
    fun isAllowedAuthDeepLink(rawUri: String?): Boolean {
        if (rawUri.isNullOrBlank()) return false
        val trimmed = rawUri.trim()
        if (trimmed.isEmpty() || trimmed.length > MAX_URI_LENGTH) return false

        val parsed = try {
            Uri.parse(trimmed)
        } catch (_: Exception) {
            return false
        }

        val scheme = parsed.scheme?.lowercase() ?: return false
        val host = parsed.host?.lowercase() ?: ""
        val path = parsed.path?.lowercase() ?: ""

        if (scheme == "tg") {
            return host == "login" ||
                path.startsWith("/login") ||
                trimmed.lowercase().startsWith("tg://login")
        }

        if (scheme in ALLOWED_CUSTOM_AUTH_SCHEMES) {
            return true
        }

        if (scheme == "http") {
            return (host == "zaloapp.com" || host.endsWith(".zaloapp.com")) &&
                path.startsWith("/qr")
        }

        if (scheme == "https") {
            if ((host == "discord.com" || host == "discordapp.com") && path.startsWith("/ra/")) {
                return true
            }
            if (
                (host == "zaloapp.com" || host.endsWith(".zaloapp.com")) &&
                (path.startsWith("/qr") || path.contains("qr"))
            ) {
                return true
            }
            if (host == "zalo.me" && (path.startsWith("/qr/") || path.startsWith("/s/"))) {
                return true
            }
            if (host == "id.zalo.me" && (path.contains("qr") || path.contains("loginqr"))) {
                return true
            }
            if (host == "wa.me" && path.startsWith("/settings/linked_devices")) {
                return true
            }
        }

        return false
    }

    /**
     * Launches an allowlisted native auth deep-link, preferring the installed package matching
     * [preferredRecipeId]. Upgrades `http://zaloapp.com/...` QR links to `https://zaloapp.com/...`
     * first to match Zalo's `DeepLinkActivity` `<intent-filter>`, attaches `CATEGORY_BROWSABLE`,
     * and never falls through to a web browser for `http`/`https` App Links.
     */
    fun launchAuthDeepLink(
        rawUri: String,
        preferredRecipeId: String?,
        launchAdjacent: Boolean,
    ): Boolean {
        if (!isAllowedAuthDeepLink(rawUri)) return false
        val candidateUriStrings = buildCandidateDeepLinkUris(rawUri)
        if (candidateUriStrings.isEmpty()) return false

        val primaryUri = try {
            Uri.parse(candidateUriStrings.first())
        } catch (_: Exception) {
            return false
        }

        val scheme = primaryUri.scheme?.lowercase() ?: return false
        val flags = buildLaunchFlags(launchAdjacent)

        val preferredSpec = findSpec(preferredRecipeId)
        if (preferredSpec != null) {
            for (candidateStr in candidateUriStrings) {
                val candidateUri = try {
                    Uri.parse(candidateStr)
                } catch (_: Exception) {
                    continue
                }
                for (pkg in preferredSpec.candidatePackages) {
                    if (!isPackageInstalled(pkg)) continue
                    val targeted = Intent(Intent.ACTION_VIEW, candidateUri).apply {
                        addCategory(Intent.CATEGORY_BROWSABLE)
                        setPackage(pkg)
                        if (flags != 0) addFlags(flags)
                    }
                    try {
                        activity.startActivity(targeted)
                        return true
                    } catch (_: ActivityNotFoundException) {
                        // Package does not handle this URI; try next candidate package or URI
                    } catch (_: Exception) {
                        // Try next candidate package or URI
                    }
                }
            }
        }

        // Never fall through to a generic browser ACTION_VIEW for http/https auth URLs
        if (scheme == "http" || scheme == "https") {
            return false
        }

        // For custom schemes (e.g. tg://login?token=..., msauth://...), dispatch directly without
        // gating on resolveActivity(pm) so unqueried third-party Telegram forks still resolve.
        val generalIntent = Intent(Intent.ACTION_VIEW, primaryUri).apply {
            addCategory(Intent.CATEGORY_BROWSABLE)
            if (flags != 0) addFlags(flags)
        }
        return try {
            activity.startActivity(generalIntent)
            true
        } catch (_: ActivityNotFoundException) {
            false
        } catch (_: Exception) {
            false
        }
    }

    /**
     * Opens the first installed native messaging app associated with [recipeId].
     */
    fun openInstalledNativeApp(
        recipeId: String,
        launchAdjacent: Boolean,
    ): Pair<Boolean, String?> {
        val spec = findSpec(recipeId) ?: return false to null
        val pm = activity.packageManager
        val flags = buildLaunchFlags(launchAdjacent)

        for (pkg in spec.candidatePackages) {
            if (!isPackageInstalled(pkg)) continue
            val launchIntent = pm.getLaunchIntentForPackage(pkg) ?: continue
            if (flags != 0) {
                launchIntent.addFlags(flags)
            }
            try {
                activity.startActivity(launchIntent)
                return true to pkg
            } catch (_: Exception) {
                // Try next candidate package
            }
        }
        return false to null
    }

    /**
     * Saves a base64/data-URL login QR PNG to the Gallery (`Pictures/OneChatApp` on API 29+)
     * or FileProvider cache (API 26–28) with automatic deletion after [autoCleanupMs].
     * Any previously saved session QR images are removed immediately to keep the Gallery clean.
     */
    fun saveLoginQrToGallery(
        dataUrlOrBase64: String,
        label: String,
        autoCleanupMs: Long = DEFAULT_AUTO_CLEANUP_MS,
    ): Uri? {
        val trimmed = dataUrlOrBase64.trim()
        if (trimmed.isEmpty()) return null
        val cleanBase64 = trimmed.substringAfter("base64,", trimmed)
        val pngBytes = try {
            Base64.decode(cleanBase64, Base64.DEFAULT)
        } catch (_: Exception) {
            return null
        }
        if (pngBytes.isEmpty()) return null

        cleanupPreviouslyTrackedQrImages()

        val safeLabel = label.lowercase()
            .replace(Regex("[^a-z0-9_-]"), "")
            .ifBlank { "login" }
        val fileName = "onechat_${safeLabel}_qr_${System.currentTimeMillis()}.png"
        val cleanupDelayMs = autoCleanupMs.coerceIn(MIN_AUTO_CLEANUP_MS, MAX_AUTO_CLEANUP_MS)

        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            saveQrToMediaStoreQPlus(pngBytes, fileName, cleanupDelayMs)
        } else {
            saveQrToCacheFileProviderLegacy(pngBytes, fileName, cleanupDelayMs)
        }
    }

    /**
     * Copies a phone pairing code directly into the Android system clipboard.
     */
    fun copyPairingCode(code: String) {
        val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
            ?: return
        val clip = ClipData.newPlainText("OneChatApp Pairing Code", code)
        clipboard.setPrimaryClip(clip)
    }

    /**
     * Executes the best available Same-Phone or Desktop-to-Phone native app linking action,
     * returning a `PhoneLinkActionOutcome`-compatible JSON object without misleading fallthrough.
     */
    fun executeTriggerLink(
        recipeId: String,
        qrText: String?,
        qrImageDataUrl: String?,
        pairingCode: String?,
        launchAdjacent: Boolean,
        autoCleanupMs: Long,
        saveOnly: Boolean = false,
    ): JSONObject {
        val normalizedRecipe = recipeId.trim().lowercase()
        val cleanQrText = qrText?.trim()?.takeIf { it.isNotEmpty() }
        val cleanQrImage = qrImageDataUrl?.trim()?.takeIf { it.isNotEmpty() }
        val cleanPairingCode = pairingCode?.trim()?.takeIf { it.isNotEmpty() }

        // Telegram & Discord: strict 1-tap deep-link verification — never silently open home screen
        if (normalizedRecipe == "telegram" || normalizedRecipe == "discord") {
            if (cleanQrText == null || !isAllowedAuthDeepLink(cleanQrText)) {
                return buildOutcomeJson(
                    ok = false,
                    actionTaken = "failed",
                    qrText = cleanQrText,
                    qrImageDataUrl = cleanQrImage,
                    pairingCode = cleanPairingCode,
                    message = "Login QR token is still loading in WebView. Wait 2 seconds for the QR code to appear and tap Retry.",
                )
            }
            val launched = launchAuthDeepLink(cleanQrText, normalizedRecipe, launchAdjacent)
            return if (launched) {
                lastLinkTriggeredAtMs = System.currentTimeMillis()
                buildOutcomeJson(
                    ok = true,
                    actionTaken = "deep-link",
                    qrText = cleanQrText,
                    qrImageDataUrl = cleanQrImage,
                    pairingCode = cleanPairingCode,
                    message = "Opened installed app to confirm sign-in.",
                )
            } else {
                buildOutcomeJson(
                    ok = false,
                    actionTaken = "failed",
                    qrText = cleanQrText,
                    qrImageDataUrl = cleanQrImage,
                    pairingCode = cleanPairingCode,
                    message = "Native app is not installed or could not handle the sign-in deep link.",
                )
            }
        }

        // WhatsApp: support 8-char phone pairing code AND 1-tap wa.me/settings/linked_devices deep link
        if (normalizedRecipe == "whatsapp") {
            if (cleanPairingCode != null) {
                copyPairingCode(cleanPairingCode)
                if (!saveOnly) {
                    openInstalledNativeApp(normalizedRecipe, launchAdjacent)
                }
                return buildOutcomeJson(
                    ok = true,
                    actionTaken = "code-copied",
                    qrText = cleanQrText,
                    qrImageDataUrl = cleanQrImage,
                    pairingCode = cleanPairingCode,
                    message = if (saveOnly) {
                        "Copied pairing code ($cleanPairingCode)."
                    } else {
                        "Copied pairing code ($cleanPairingCode) and opened WhatsApp."
                    },
                )
            }
            if (!saveOnly && cleanQrText != null && isAllowedAuthDeepLink(cleanQrText)) {
                if (launchAuthDeepLink(cleanQrText, normalizedRecipe, launchAdjacent)) {
                    return buildOutcomeJson(
                        ok = true,
                        actionTaken = "deep-link",
                        qrText = cleanQrText,
                        qrImageDataUrl = cleanQrImage,
                        pairingCode = null,
                        message = "Opened WhatsApp directly to confirm linked device.",
                    )
                }
                return buildOutcomeJson(
                    ok = false,
                    actionTaken = "failed",
                    qrText = cleanQrText,
                    qrImageDataUrl = cleanQrImage,
                    pairingCode = null,
                    message = "WhatsApp could not open the direct link. Enter your phone number below to generate an 8-character code instead.",
                )
            }
            if (cleanQrImage != null) {
                val savedUri = saveLoginQrToGallery(cleanQrImage, normalizedRecipe, autoCleanupMs)
                if (savedUri == null) {
                    return buildOutcomeJson(
                        ok = false,
                        actionTaken = "failed",
                        qrText = cleanQrText,
                        qrImageDataUrl = cleanQrImage,
                        pairingCode = cleanPairingCode,
                        message = "Failed to save WhatsApp QR image to Gallery.",
                    )
                }
                if (saveOnly) {
                    return buildOutcomeJson(
                        ok = true,
                        actionTaken = "captured-only",
                        qrText = cleanQrText,
                        qrImageDataUrl = cleanQrImage,
                        pairingCode = cleanPairingCode,
                        message = "Saved WhatsApp QR to Gallery (auto-cleans in 2m).",
                    )
                }
                openInstalledNativeApp(normalizedRecipe, launchAdjacent)
                return buildOutcomeJson(
                    ok = true,
                    actionTaken = "gallery-saved",
                    qrText = cleanQrText,
                    qrImageDataUrl = cleanQrImage,
                    pairingCode = cleanPairingCode,
                    message = "Saved QR as newest Gallery photo (auto-cleans in 2m).",
                )
            }
            return buildOutcomeJson(
                ok = false,
                actionTaken = "failed",
                qrText = cleanQrText,
                qrImageDataUrl = cleanQrImage,
                pairingCode = cleanPairingCode,
                message = "Enter your phone number above to generate a WhatsApp 8-character link code first.",
            )
        }

        // Zalo: save QR to Gallery as backup, and launch direct Zalo QR deep-link when available
        if (normalizedRecipe == "zalo") {
            val savedUri = if (cleanQrImage != null) {
                saveLoginQrToGallery(cleanQrImage, normalizedRecipe, autoCleanupMs)
            } else {
                null
            }
            if (saveOnly) {
                if (cleanQrImage == null) {
                    return buildOutcomeJson(
                        ok = false,
                        actionTaken = "failed",
                        qrText = cleanQrText,
                        qrImageDataUrl = null,
                        pairingCode = cleanPairingCode,
                        message = "Zalo login QR is still loading in WebView. Wait 2 seconds and tap Refresh QR.",
                    )
                }
                return if (savedUri != null) {
                    buildOutcomeJson(
                        ok = true,
                        actionTaken = "captured-only",
                        qrText = cleanQrText,
                        qrImageDataUrl = cleanQrImage,
                        pairingCode = cleanPairingCode,
                        message = "Saved fresh Zalo QR to Gallery (auto-cleans in 2m).",
                    )
                } else {
                    buildOutcomeJson(
                        ok = false,
                        actionTaken = "failed",
                        qrText = cleanQrText,
                        qrImageDataUrl = cleanQrImage,
                        pairingCode = cleanPairingCode,
                        message = "Failed to save QR image to Gallery.",
                    )
                }
            }
            if (cleanQrText != null && isAllowedAuthDeepLink(cleanQrText)) {
                if (launchAuthDeepLink(cleanQrText, normalizedRecipe, launchAdjacent)) {
                    lastLinkTriggeredAtMs = System.currentTimeMillis()
                    postZaloGalleryGuideNotification()
                    return buildOutcomeJson(
                        ok = true,
                        actionTaken = "deep-link",
                        qrText = cleanQrText,
                        qrImageDataUrl = cleanQrImage,
                        pairingCode = cleanPairingCode,
                        message = "Opened Zalo directly to confirm sign-in (QR also saved as #1 in Gallery as backup).",
                    )
                }
            }
            if (cleanQrImage == null) {
                return buildOutcomeJson(
                    ok = false,
                    actionTaken = "failed",
                    qrText = cleanQrText,
                    qrImageDataUrl = null,
                    pairingCode = cleanPairingCode,
                    message = "Zalo login QR is still loading in WebView. Wait 2 seconds and tap Refresh QR.",
                )
            }
            if (savedUri == null) {
                return buildOutcomeJson(
                    ok = false,
                    actionTaken = "failed",
                    qrText = cleanQrText,
                    qrImageDataUrl = cleanQrImage,
                    pairingCode = cleanPairingCode,
                    message = "Failed to save QR image to Gallery.",
                )
            }
            lastLinkTriggeredAtMs = System.currentTimeMillis()
            postZaloGalleryGuideNotification()
            openInstalledNativeApp(normalizedRecipe, launchAdjacent)
            return buildOutcomeJson(
                ok = true,
                actionTaken = "gallery-saved",
                qrText = cleanQrText,
                qrImageDataUrl = cleanQrImage,
                pairingCode = cleanPairingCode,
                message = "Saved QR as newest Gallery photo (auto-cleans in 2m). Tap QR Scanner -> Chọn ảnh có sẵn (1st photo) in Zalo.",
            )
        }

        // Other services (Teams, Messenger, Slack, Custom)
        if (cleanQrText != null && isAllowedAuthDeepLink(cleanQrText)) {
            if (launchAuthDeepLink(cleanQrText, normalizedRecipe, launchAdjacent)) {
                return buildOutcomeJson(
                    ok = true,
                    actionTaken = "deep-link",
                    qrText = cleanQrText,
                    qrImageDataUrl = cleanQrImage,
                    pairingCode = cleanPairingCode,
                    message = "Opened installed app to confirm sign-in.",
                )
            }
        }

        if (cleanPairingCode != null) {
            copyPairingCode(cleanPairingCode)
            if (!saveOnly) {
                openInstalledNativeApp(normalizedRecipe, launchAdjacent)
            }
            return buildOutcomeJson(
                ok = true,
                actionTaken = "code-copied",
                qrText = cleanQrText,
                qrImageDataUrl = cleanQrImage,
                pairingCode = cleanPairingCode,
                message = "Copied pairing code ($cleanPairingCode) and opened native app.",
            )
        }

        if (cleanQrImage != null) {
            val savedUri = saveLoginQrToGallery(cleanQrImage, normalizedRecipe, autoCleanupMs)
            if (savedUri == null) {
                return buildOutcomeJson(
                    ok = false,
                    actionTaken = "failed",
                    qrText = cleanQrText,
                    qrImageDataUrl = cleanQrImage,
                    pairingCode = cleanPairingCode,
                    message = "Failed to save QR image to Gallery.",
                )
            }
            if (saveOnly) {
                return buildOutcomeJson(
                    ok = true,
                    actionTaken = "captured-only",
                    qrText = cleanQrText,
                    qrImageDataUrl = cleanQrImage,
                    pairingCode = cleanPairingCode,
                    message = "Saved QR to Gallery (auto-cleans in 2m).",
                )
            }
            openInstalledNativeApp(normalizedRecipe, launchAdjacent)
            return buildOutcomeJson(
                ok = true,
                actionTaken = "gallery-saved",
                qrText = cleanQrText,
                qrImageDataUrl = cleanQrImage,
                pairingCode = cleanPairingCode,
                message = "Saved QR as newest Gallery photo (auto-cleans in 2m). Tap QR Scanner -> Select from Gallery in the app.",
            )
        }

        val (opened, _) = openInstalledNativeApp(normalizedRecipe, launchAdjacent)
        return if (opened) {
            buildOutcomeJson(
                ok = true,
                actionTaken = "opened-app",
                qrText = cleanQrText,
                qrImageDataUrl = cleanQrImage,
                pairingCode = cleanPairingCode,
                message = "Opened installed native app.",
            )
        } else {
            buildOutcomeJson(
                ok = false,
                actionTaken = "failed",
                qrText = cleanQrText,
                qrImageDataUrl = cleanQrImage,
                pairingCode = cleanPairingCode,
                message = "Native app is not installed on this phone.",
            )
        }
    }

    private fun saveQrToMediaStoreQPlus(
        pngBytes: ByteArray,
        fileName: String,
        cleanupDelayMs: Long,
    ): Uri? {
        val resolver = context.applicationContext.contentResolver
        val nowMs = System.currentTimeMillis()
        val nowSec = nowMs / 1000L
        val values = ContentValues().apply {
            put(MediaStore.Images.Media.DISPLAY_NAME, fileName)
            put(MediaStore.Images.Media.MIME_TYPE, "image/png")
            put(MediaStore.Images.Media.RELATIVE_PATH, "Pictures/OneChatApp")
            put(MediaStore.Images.Media.DATE_ADDED, nowSec)
            put(MediaStore.Images.Media.DATE_MODIFIED, nowSec)
            put(MediaStore.Images.Media.DATE_TAKEN, nowMs)
            put(MediaStore.Images.Media.IS_PENDING, 1)
        }

        val uri = try {
            resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values)
        } catch (_: Exception) {
            null
        } ?: return null

        return try {
            resolver.openOutputStream(uri)?.use { out ->
                out.write(pngBytes)
                out.flush()
            } ?: throw IllegalStateException("Failed to open MediaStore output stream.")

            val publishValues = ContentValues().apply {
                put(MediaStore.Images.Media.IS_PENDING, 0)
            }
            resolver.update(uri, publishValues, null, null)

            // Trigger MediaScannerConnection so third-party gallery pickers (e.g. Zalo) index immediately at #1
            val scannedPath = resolveMediaStoreFilePath(uri, fileName)
            if (!scannedPath.isNullOrBlank()) {
                try {
                    MediaScannerConnection.scanFile(
                        context.applicationContext,
                        arrayOf(scannedPath),
                        arrayOf("image/png"),
                        null,
                    )
                } catch (_: Exception) {
                    // Best-effort gallery index refresh
                }
            }

            trackedMediaUris.add(uri)
            mainHandler.postDelayed({
                try {
                    resolver.delete(uri, null, null)
                } catch (_: Exception) {
                    // Ignore already-deleted or revoked MediaStore item
                } finally {
                    trackedMediaUris.remove(uri)
                }
            }, cleanupDelayMs)

            uri
        } catch (_: Exception) {
            try {
                resolver.delete(uri, null, null)
            } catch (_: Exception) {
                // Ignore cleanup failure
            }
            null
        }
    }

    @Suppress("DEPRECATION")
    private fun resolveMediaStoreFilePath(uri: Uri, fileName: String): String? {
        try {
            val resolver = context.applicationContext.contentResolver
            resolver.query(uri, arrayOf(MediaStore.Images.Media.DATA), null, null, null)?.use { cursor ->
                if (cursor.moveToFirst()) {
                    val col = cursor.getColumnIndex(MediaStore.Images.Media.DATA)
                    if (col >= 0) {
                        val path = cursor.getString(col)
                        if (!path.isNullOrBlank()) return path
                    }
                }
            }
        } catch (_: Exception) {
            // Fall back to standard Pictures/OneChatApp path
        }
        return try {
            val picturesDir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_PICTURES)
            File(File(picturesDir, "OneChatApp"), fileName).absolutePath
        } catch (_: Exception) {
            null
        }
    }

    private fun saveQrToCacheFileProviderLegacy(
        pngBytes: ByteArray,
        fileName: String,
        cleanupDelayMs: Long,
    ): Uri? {
        return try {
            val qrDir = File(context.applicationContext.cacheDir, "qr").apply { mkdirs() }
            val outFile = File(qrDir, fileName)
            outFile.writeBytes(pngBytes)
            val uri = FileProvider.getUriForFile(
                context.applicationContext,
                "${context.packageName}.fileprovider",
                outFile,
            )

            trackedCacheFiles.add(outFile)
            mainHandler.postDelayed({
                try {
                    if (outFile.exists()) {
                        outFile.delete()
                    }
                } catch (_: Exception) {
                    // Ignore file deletion race
                } finally {
                    trackedCacheFiles.remove(outFile)
                }
            }, cleanupDelayMs)

            uri
        } catch (_: Exception) {
            null
        }
    }

    private fun cleanupPreviouslyTrackedQrImages() {
        val resolver = context.applicationContext.contentResolver
        val urisToDelete = synchronized(trackedMediaUris) {
            val copy = trackedMediaUris.toList()
            trackedMediaUris.clear()
            copy
        }
        for (uri in urisToDelete) {
            try {
                resolver.delete(uri, null, null)
            } catch (_: Exception) {
                // Ignore cleanup failure
            }
        }

        val filesToDelete = synchronized(trackedCacheFiles) {
            val copy = trackedCacheFiles.toList()
            trackedCacheFiles.clear()
            copy
        }
        for (file in filesToDelete) {
            try {
                if (file.exists()) {
                    file.delete()
                }
            } catch (_: Exception) {
                // Ignore cleanup failure
            }
        }
    }

    /**
     * Returns whether a same-phone native app link flow was initiated within [windowMs].
     */
    fun isRecentlyLinking(windowMs: Long = 180_000L): Boolean {
        val last = lastLinkTriggeredAtMs
        return last > 0L && (System.currentTimeMillis() - last) <= windowMs
    }

    /**
     * Posts a high-priority heads-up guide notification while Zalo is open so the user can
     * immediately complete QR confirmation via Gallery scan if Zalo opens its main screen.
     */
    fun postZaloGalleryGuideNotification() {
        ensureLinkAssistNotificationChannel()
        if (!hasPostNotificationsPermission()) return

        try {
            val returnIntent = Intent(activity, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            }
            val pendingIntent = PendingIntent.getActivity(
                context,
                NOTIF_ID_ZALO_GUIDE,
                returnIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
            val body =
                "Nếu Zalo chưa tự hiện bảng xác nhận: Bấm icon [Mã QR] góc phải trên ➔ Chọn ảnh có sẵn (ảnh QR đầu tiên) ➔ Bấm Đăng nhập!"
            val notification = NotificationCompat.Builder(context, CHANNEL_LINK_ASSIST)
                .setSmallIcon(R.mipmap.ic_launcher)
                .setContentTitle("📲 Xác nhận đăng nhập Zalo (Mã QR đã lưu #1)")
                .setContentText(body)
                .setStyle(NotificationCompat.BigTextStyle().bigText(body))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setDefaults(NotificationCompat.DEFAULT_ALL)
                .setCategory(NotificationCompat.CATEGORY_REMINDER)
                .setAutoCancel(true)
                .setTimeoutAfter(DEFAULT_AUTO_CLEANUP_MS)
                .setContentIntent(pendingIntent)
                .build()

            NotificationManagerCompat.from(context).notify(NOTIF_ID_ZALO_GUIDE, notification)
        } catch (_: SecurityException) {
            // Notification permission revoked dynamically
        }
    }

    /**
     * Posts a high-priority heads-up notification bringing the user straight back into
     * OneChatApp once an account transitions to authenticated while in background or linking.
     */
    fun postAccountLinkedReturnNotification(serviceName: String, serviceId: String) {
        ensureLinkAssistNotificationChannel()
        cancelZaloGuideNotification()
        if (!hasPostNotificationsPermission()) return

        try {
            val launchIntent = Intent(activity, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
                putExtra("focusServiceId", serviceId)
            }
            val pendingIntent = PendingIntent.getActivity(
                context,
                NOTIF_ID_LINKED_RETURN,
                launchIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
            val cleanName = serviceName.trim().ifEmpty { "Account" }
            val body = "Tài khoản $cleanName đã đăng nhập thành công. Chạm để quay lại OneChatApp ngay!"
            val notification = NotificationCompat.Builder(context, CHANNEL_LINK_ASSIST)
                .setSmallIcon(R.mipmap.ic_launcher)
                .setContentTitle("✅ $cleanName đã kết nối!")
                .setContentText(body)
                .setStyle(NotificationCompat.BigTextStyle().bigText(body))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setDefaults(NotificationCompat.DEFAULT_ALL)
                .setCategory(NotificationCompat.CATEGORY_STATUS)
                .setAutoCancel(true)
                .setContentIntent(pendingIntent)
                .build()

            NotificationManagerCompat.from(context).notify(NOTIF_ID_LINKED_RETURN, notification)
        } catch (_: SecurityException) {
            // Notification permission revoked dynamically
        }
    }

    /**
     * Dismisses any active Zalo QR linking guide notification.
     */
    fun cancelZaloGuideNotification() {
        try {
            NotificationManagerCompat.from(context).cancel(NOTIF_ID_ZALO_GUIDE)
        } catch (_: Exception) {
            // Ignore cancellation failure
        }
    }

    /**
     * Dismisses the account-linked return notification once the user returns to OneChatApp.
     */
    fun cancelAccountLinkedReturnNotification() {
        try {
            NotificationManagerCompat.from(context).cancel(NOTIF_ID_LINKED_RETURN)
        } catch (_: Exception) {
            // Ignore cancellation failure
        }
    }

    private fun ensureLinkAssistNotificationChannel() {
        val manager =
            context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
                ?: return
        if (manager.getNotificationChannel(CHANNEL_LINK_ASSIST) == null) {
            val channel = NotificationChannel(
                CHANNEL_LINK_ASSIST,
                "Account Link Assistant",
                NotificationManager.IMPORTANCE_HIGH,
            ).apply {
                description = "Heads-up guidance and instant return alerts while linking accounts"
                enableVibration(true)
            }
            manager.createNotificationChannel(channel)
        }
    }

    private fun hasPostNotificationsPermission(): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return true
        return ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.POST_NOTIFICATIONS,
        ) == PackageManager.PERMISSION_GRANTED
    }

    private fun buildLaunchFlags(launchAdjacent: Boolean): Int {
        return if (launchAdjacent) {
            Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_LAUNCH_ADJACENT
        } else {
            0
        }
    }

    private fun findSpec(recipeId: String?): NativeAppSpec? {
        val normalized = recipeId?.trim()?.lowercase() ?: return null
        return APP_SPECS.firstOrNull { it.recipeId == normalized }
    }

    private fun isPackageInstalled(packageName: String): Boolean {
        return try {
            val pm = context.packageManager
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                pm.getPackageInfo(packageName, PackageManager.PackageInfoFlags.of(0L))
            } else {
                @Suppress("DEPRECATION")
                pm.getPackageInfo(packageName, 0)
            }
            true
        } catch (_: PackageManager.NameNotFoundException) {
            false
        } catch (_: Exception) {
            false
        }
    }

    private fun buildOutcomeJson(
        ok: Boolean,
        actionTaken: String,
        qrText: String?,
        qrImageDataUrl: String?,
        pairingCode: String?,
        message: String,
    ): JSONObject {
        val obj = JSONObject()
            .put("ok", ok)
            .put("actionTaken", actionTaken)
            .put("message", message)
        if (qrText != null) obj.put("qrText", qrText)
        if (qrImageDataUrl != null) obj.put("qrImageDataUrl", qrImageDataUrl)
        if (pairingCode != null) obj.put("pairingCode", pairingCode)
        return obj
    }

    companion object {
        private const val MAX_URI_LENGTH = 4096
        private const val DEFAULT_AUTO_CLEANUP_MS = 120_000L
        private const val MIN_AUTO_CLEANUP_MS = 15_000L
        private const val MAX_AUTO_CLEANUP_MS = 600_000L
        private const val CHANNEL_LINK_ASSIST = "onechat_link_assist"
        private const val NOTIF_ID_ZALO_GUIDE = 6101
        private const val NOTIF_ID_LINKED_RETURN = 6102

        private val ALLOWED_CUSTOM_AUTH_SCHEMES = setOf(
            "zalo",
            "msauth",
            "whatsapp",
            "fb-messenger",
            "slack",
        )

        /**
         * Builds prioritized deep-link URI candidates for dispatch. Upgrades `http://zaloapp.com/...`
         * and `http://www.zaloapp.com/...` to `https://zaloapp.com/...` first to match Zalo's
         * `DeepLinkActivity` `<intent-filter>` before trying the original URI.
         */
        fun buildCandidateDeepLinkUris(rawUri: String): List<String> {
            val trimmed = rawUri.trim()
            if (trimmed.isEmpty()) return emptyList()
            val lower = trimmed.lowercase()
            return when {
                lower.startsWith("http://zaloapp.com/") -> listOf(
                    "https://zaloapp.com/" + trimmed.substring("http://zaloapp.com/".length),
                    trimmed,
                )
                lower.startsWith("http://www.zaloapp.com/") -> listOf(
                    "https://zaloapp.com/" + trimmed.substring("http://www.zaloapp.com/".length),
                    trimmed,
                )
                else -> listOf(trimmed)
            }
        }

        private val APP_SPECS = listOf(
            NativeAppSpec(
                recipeId = "zalo",
                appName = "Zalo",
                candidatePackages = listOf("com.zing.zalo"),
                supportsInstantQrDeepLink = false,
                supportsGalleryQrScan = true,
                supportsPhoneCodeLink = false,
            ),
            NativeAppSpec(
                recipeId = "telegram",
                appName = "Telegram",
                candidatePackages = listOf(
                    "org.telegram.messenger",
                    "org.telegram.messenger.web",
                    "org.thunderdog.challegram",
                    "org.telegram.plus",
                    "tw.nekomimi.nekogram",
                ),
                supportsInstantQrDeepLink = true,
                supportsGalleryQrScan = true,
                supportsPhoneCodeLink = true,
            ),
            NativeAppSpec(
                recipeId = "messenger",
                appName = "Messenger",
                candidatePackages = listOf("com.facebook.orca", "com.facebook.katana"),
                supportsInstantQrDeepLink = false,
                supportsGalleryQrScan = false,
                supportsPhoneCodeLink = true,
            ),
            NativeAppSpec(
                recipeId = "whatsapp",
                appName = "WhatsApp",
                candidatePackages = listOf("com.whatsapp", "com.whatsapp.w4b"),
                supportsInstantQrDeepLink = false,
                supportsGalleryQrScan = true,
                supportsPhoneCodeLink = true,
            ),
            NativeAppSpec(
                recipeId = "teams",
                appName = "Microsoft Teams",
                candidatePackages = listOf("com.microsoft.teams", "com.azure.authenticator"),
                supportsInstantQrDeepLink = false,
                supportsGalleryQrScan = false,
                supportsPhoneCodeLink = true,
            ),
            NativeAppSpec(
                recipeId = "discord",
                appName = "Discord",
                candidatePackages = listOf("com.discord"),
                supportsInstantQrDeepLink = true,
                supportsGalleryQrScan = true,
                supportsPhoneCodeLink = false,
            ),
            NativeAppSpec(
                recipeId = "slack",
                appName = "Slack",
                candidatePackages = listOf("com.Slack"),
                supportsInstantQrDeepLink = false,
                supportsGalleryQrScan = false,
                supportsPhoneCodeLink = true,
            ),
        )
    }
}
