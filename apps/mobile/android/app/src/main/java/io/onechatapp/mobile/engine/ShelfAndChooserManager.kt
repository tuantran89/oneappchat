package io.onechatapp.mobile.engine

import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.provider.OpenableColumns
import android.util.Base64
import android.webkit.MimeTypeMap
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.FileProvider
import androidx.core.content.IntentCompat
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileOutputStream
import java.time.Instant
import java.util.UUID
import java.util.concurrent.Executors

/**
 * Persists the Cross-Service Shared Media Shelf (`filesDir/shelf` + `shelf-index.json`),
 * ingests Android `ACTION_SEND` / `ACTION_SEND_MULTIPLE` share intents, bridges WebView
 * `<input type="file">` dialogs via `WebChromeClient.onShowFileChooser` (auto-attaching the
 * armed shelf item with 1 tap or falling back to SAF `ACTION_OPEN_DOCUMENT`), and supports
 * clipboard URI copy and native Android share sheets.
 */
class ShelfAndChooserManager(
    context: Context,
    private val onShelfChanged: (items: JSONArray, armedItemId: String?) -> Unit,
) {

    private val appContext: Context = context.applicationContext
    private val shelfDir = File(appContext.filesDir, "shelf").apply { mkdirs() }
    private val indexFile = File(appContext.filesDir, "shelf-index.json")
    private val lock = Any()
    private val ioExecutor = Executors.newSingleThreadExecutor()
    private val mainHandler = Handler(Looper.getMainLooper())

    private var items: MutableList<JSONObject> = mutableListOf()

    @Volatile
    private var armedItemId: String? = null

    @Volatile
    private var pendingWebFilePathCallback: ValueCallback<Array<Uri>>? = null

    @Volatile
    private var pendingShelfPickCallback: ((items: JSONArray, armedId: String?) -> Unit)? = null

    private var webChooserLauncher: ActivityResultLauncher<Intent>? = null
    private var shelfPickerLauncher: ActivityResultLauncher<Intent>? = null

    init {
        items = loadIndexFromDisk()
    }

    /**
     * Must be called during `MainActivity.onCreate` before `Activity.STARTED`.
     */
    fun registerActivityLaunchers(activity: ComponentActivity) {
        webChooserLauncher = activity.registerForActivityResult(
            ActivityResultContracts.StartActivityForResult(),
        ) { result ->
            val callback = pendingWebFilePathCallback
            pendingWebFilePathCallback = null
            if (callback == null) return@registerForActivityResult

            if (result.resultCode != Activity.RESULT_OK || result.data == null) {
                callback.onReceiveValue(null)
                return@registerForActivityResult
            }

            val uris = extractUrisFromActivityResult(result.data)
            if (uris.isEmpty()) {
                callback.onReceiveValue(null)
            } else {
                callback.onReceiveValue(uris.toTypedArray())
            }
        }

        shelfPickerLauncher = activity.registerForActivityResult(
            ActivityResultContracts.StartActivityForResult(),
        ) { result ->
            val completion = pendingShelfPickCallback
            pendingShelfPickCallback = null

            if (result.resultCode != Activity.RESULT_OK || result.data == null) {
                val (snapshot, armed) = getSnapshot()
                completion?.invoke(snapshot, armed)
                return@registerForActivityResult
            }

            val uris = extractUrisFromActivityResult(result.data)
            if (uris.isEmpty()) {
                val (snapshot, armed) = getSnapshot()
                completion?.invoke(snapshot, armed)
                return@registerForActivityResult
            }

            ioExecutor.execute {
                for (uri in uris) {
                    copyContentUriToShelf(
                        uri = uri,
                        sourceName = "Android Picker",
                        sourceServiceId = null,
                        autoArm = false,
                    )
                }
                val (snapshot, armed) = getSnapshot()
                emitShelfUpdated(snapshot, armed)
                mainHandler.post {
                    completion?.invoke(snapshot, armed)
                }
            }
        }
    }

    // -------------------------------------------------------------------------
    // Public Shelf Operations
    // -------------------------------------------------------------------------

    fun getSnapshot(): Pair<JSONArray, String?> = synchronized(lock) {
        val arr = JSONArray()
        for (item in items) {
            arr.put(JSONObject(item.toString()))
        }
        Pair(arr, armedItemId)
    }

    fun getArmedItemId(): String? = armedItemId

    fun findItemWithFile(itemId: String): Pair<JSONObject, File>? = synchronized(lock) {
        val match = items.firstOrNull { it.optString("id") == itemId } ?: return null
        val path = match.optString("filePath")
        if (path.isBlank()) return null
        Pair(JSONObject(match.toString()), File(path))
    }

    fun armShelfItem(itemId: String?): Pair<Boolean, String?> {
        val normalized = itemId?.trim()?.takeIf { it.isNotEmpty() && it != "null" }
        synchronized(lock) {
            if (normalized == null) {
                armedItemId = null
                val (snapshot, armed) = getSnapshot()
                emitShelfUpdated(snapshot, armed)
                return Pair(true, null)
            }
            val found = items.firstOrNull { it.optString("id") == normalized }
                ?: return Pair(false, armedItemId)
            val file = File(found.optString("filePath"))
            if (!file.exists()) {
                return Pair(false, armedItemId)
            }
            armedItemId = normalized
        }
        val (snapshot, armed) = getSnapshot()
        emitShelfUpdated(snapshot, armed)
        return Pair(true, armed)
    }

    fun launchPickFilesToShelf(onComplete: (items: JSONArray, armedId: String?) -> Unit) {
        val launcher = shelfPickerLauncher
        if (launcher == null) {
            val (snapshot, armed) = getSnapshot()
            onComplete(snapshot, armed)
            return
        }

        // Resolve any earlier pending callback safely
        pendingShelfPickCallback?.let { prev ->
            val (snapshot, armed) = getSnapshot()
            prev(snapshot, armed)
        }
        pendingShelfPickCallback = onComplete

        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "*/*"
            putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
        }

        mainHandler.post {
            try {
                launcher.launch(intent)
            } catch (_: Exception) {
                pendingShelfPickCallback = null
                val (snapshot, armed) = getSnapshot()
                onComplete(snapshot, armed)
            }
        }
    }

    /**
     * Intercepts `WebChromeClient.onShowFileChooser` from service WebViews.
     * When an item is armed on the Shared Media Shelf, attaches it immediately in 0 dialogs!
     */
    fun handleWebViewShowFileChooser(
        filePathCallback: ValueCallback<Array<Uri>>,
        fileChooserParams: WebChromeClient.FileChooserParams?,
    ): Boolean {
        // Always cancel any stale callback so WebView never locks up
        pendingWebFilePathCallback?.onReceiveValue(null)
        pendingWebFilePathCallback = null

        val currentArmedId = armedItemId
        if (!currentArmedId.isNullOrBlank()) {
            val entry = findItemWithFile(currentArmedId)
            if (entry != null && entry.second.exists()) {
                return try {
                    val uri = FileProvider.getUriForFile(
                        appContext,
                        "${appContext.packageName}.fileprovider",
                        entry.second,
                    )
                    armedItemId = null
                    filePathCallback.onReceiveValue(arrayOf(uri))
                    val (snapshot, armed) = getSnapshot()
                    emitShelfUpdated(snapshot, armed)
                    showToast("Attached from OneChat Shelf")
                    true
                } catch (_: Exception) {
                    armedItemId = null
                    launchSafForWebView(filePathCallback, fileChooserParams)
                }
            } else {
                armedItemId = null
            }
        }

        return launchSafForWebView(filePathCallback, fileChooserParams)
    }

    private fun launchSafForWebView(
        filePathCallback: ValueCallback<Array<Uri>>,
        fileChooserParams: WebChromeClient.FileChooserParams?,
    ): Boolean {
        val launcher = webChooserLauncher
        if (launcher == null) {
            filePathCallback.onReceiveValue(null)
            return true
        }

        val acceptTypes = fileChooserParams?.acceptTypes
            ?.map { it.trim() }
            ?.filter { it.contains("/") }
            ?: emptyList()

        val allowMultiple =
            fileChooserParams?.mode == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE || true

        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = if (acceptTypes.size == 1) acceptTypes[0] else "*/*"
            if (acceptTypes.size > 1) {
                putExtra(Intent.EXTRA_MIME_TYPES, acceptTypes.toTypedArray())
            }
            putExtra(Intent.EXTRA_ALLOW_MULTIPLE, allowMultiple)
        }

        return try {
            pendingWebFilePathCallback = filePathCallback
            launcher.launch(intent)
            true
        } catch (_: Exception) {
            pendingWebFilePathCallback = null
            filePathCallback.onReceiveValue(null)
            true
        }
    }

    fun addBytesToShelf(
        fileName: String,
        mimeType: String,
        bytes: ByteArray,
        sourceName: String,
        sourceServiceId: String? = null,
        autoArm: Boolean = false,
    ): JSONObject {
        shelfDir.mkdirs()
        val resolvedMime = normalizeMimeType(fileName, mimeType)
        val cleanName = sanitizeFileName(fileName, resolvedMime)
        val itemId = "shelf_${UUID.randomUUID()}"
        val destFile = File(shelfDir, "${itemId}_$cleanName")

        FileOutputStream(destFile).use { fos ->
            fos.write(bytes)
            fos.flush()
        }

        val isPhoto = resolvedMime.startsWith("image/", ignoreCase = true)
        val thumbnailDataUrl = if (isPhoto) buildThumbnailDataUrl(destFile) else null

        val itemJson = JSONObject()
            .put("id", itemId)
            .put("kind", if (isPhoto) "photo" else "file")
            .put("fileName", cleanName)
            .put("filePath", destFile.absolutePath)
            .put("mimeType", resolvedMime)
            .put("sizeBytes", destFile.length())
            .put("sourceServiceId", sourceServiceId ?: JSONObject.NULL)
            .put("sourceName", sourceName.trim().take(100).ifEmpty { "Shared Shelf" })
            .put("createdAt", Instant.now().toString())

        if (!thumbnailDataUrl.isNullOrBlank()) {
            itemJson.put("thumbnailDataUrl", thumbnailDataUrl)
        }

        synchronized(lock) {
            items.add(0, itemJson)
            trimExcessItemsLocked()
            if (autoArm) {
                armedItemId = itemId
            }
            persistIndexLocked()
        }

        val (snapshot, armed) = getSnapshot()
        emitShelfUpdated(snapshot, armed)
        return JSONObject(itemJson.toString())
    }

    fun copyShelfItemToClipboard(itemId: String): Result<Unit> {
        val entry = findItemWithFile(itemId)
            ?: return Result.failure(IllegalArgumentException("Shelf item not found."))
        val (itemJson, file) = entry
        if (!file.exists()) {
            return Result.failure(IllegalArgumentException("Shelf file is missing on disk."))
        }

        return try {
            val uri = FileProvider.getUriForFile(
                appContext,
                "${appContext.packageName}.fileprovider",
                file,
            )
            val clipboard =
                appContext.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                    ?: return Result.failure(IllegalStateException("Clipboard service unavailable."))
            val clip = ClipData.newUri(
                appContext.contentResolver,
                itemJson.optString("fileName", file.name),
                uri,
            )
            clipboard.setPrimaryClip(clip)
            Result.success(Unit)
        } catch (e: Exception) {
            Result.failure(IllegalStateException(e.message ?: "Failed to copy shelf item."))
        }
    }

    fun shareShelfItem(activity: Activity?, itemId: String): Result<Unit> {
        val entry = findItemWithFile(itemId)
            ?: return Result.failure(IllegalArgumentException("Shelf item not found."))
        val (itemJson, file) = entry
        if (!file.exists()) {
            return Result.failure(IllegalArgumentException("Shelf file is missing on disk."))
        }

        return try {
            val uri = FileProvider.getUriForFile(
                appContext,
                "${appContext.packageName}.fileprovider",
                file,
            )
            val mime = itemJson.optString("mimeType", "application/octet-stream")
            val title = itemJson.optString("fileName", file.name)
            val sendIntent = Intent(Intent.ACTION_SEND).apply {
                type = mime
                putExtra(Intent.EXTRA_STREAM, uri)
                clipData = ClipData.newRawUri(title, uri)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            val chooser = Intent.createChooser(sendIntent, title)
            if (activity != null) {
                activity.startActivity(chooser)
            } else {
                chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                appContext.startActivity(chooser)
            }
            Result.success(Unit)
        } catch (e: Exception) {
            Result.failure(IllegalStateException(e.message ?: "Failed to open Android Share Sheet."))
        }
    }

    fun removeShelfItem(itemId: String): Pair<JSONArray, String?> {
        synchronized(lock) {
            val iterator = items.iterator()
            while (iterator.hasNext()) {
                val item = iterator.next()
                if (item.optString("id") == itemId) {
                    val filePath = item.optString("filePath")
                    if (filePath.isNotBlank()) {
                        try {
                            File(filePath).delete()
                        } catch (_: Exception) {
                            // Ignore file delete race
                        }
                    }
                    iterator.remove()
                }
            }
            if (armedItemId == itemId) {
                armedItemId = null
            }
            persistIndexLocked()
        }
        val (snapshot, armed) = getSnapshot()
        emitShelfUpdated(snapshot, armed)
        return Pair(snapshot, armed)
    }

    fun clearShelf() {
        synchronized(lock) {
            items.clear()
            armedItemId = null
            try {
                shelfDir.listFiles()?.forEach { it.delete() }
            } catch (_: Exception) {
                // Ignore cleanup failure
            }
            persistIndexLocked()
        }
        emitShelfUpdated(JSONArray(), null)
    }

    // -------------------------------------------------------------------------
    // Incoming Android Share Sheet Ingestion (ACTION_SEND / ACTION_SEND_MULTIPLE)
    // -------------------------------------------------------------------------

    fun ingestSharedIntent(intent: Intent?) {
        if (intent == null) return
        val action = intent.action ?: return
        if (action != Intent.ACTION_SEND && action != Intent.ACTION_SEND_MULTIPLE) return
        if (intent.getBooleanExtra(EXTRA_INGESTED_FLAG, false)) return
        intent.putExtra(EXTRA_INGESTED_FLAG, true)

        val sharedUris = mutableListOf<Uri>()
        if (action == Intent.ACTION_SEND) {
            val single = IntentCompat.getParcelableExtra(intent, Intent.EXTRA_STREAM, Uri::class.java)
            if (single != null) {
                sharedUris.add(single)
            }
        } else if (action == Intent.ACTION_SEND_MULTIPLE) {
            val multiple =
                IntentCompat.getParcelableArrayListExtra(intent, Intent.EXTRA_STREAM, Uri::class.java)
            if (!multiple.isNullOrEmpty()) {
                sharedUris.addAll(multiple)
            }
        }

        if (sharedUris.isEmpty()) {
            val clip = intent.clipData
            if (clip != null) {
                for (i in 0 until clip.itemCount) {
                    clip.getItemAt(i)?.uri?.let { sharedUris.add(it) }
                }
            }
        }

        val sharedText = intent.getStringExtra(Intent.EXTRA_TEXT)?.trim()

        if (sharedUris.isEmpty() && sharedText.isNullOrEmpty()) return

        ioExecutor.execute {
            var newestAddedId: String? = null
            for (uri in sharedUris) {
                val added = copyContentUriToShelf(
                    uri = uri,
                    sourceName = "Android Share",
                    sourceServiceId = null,
                    autoArm = false,
                )
                if (added != null) {
                    newestAddedId = added.optString("id")
                }
            }

            if (sharedUris.isEmpty() && !sharedText.isNullOrEmpty()) {
                val added = addBytesToShelf(
                    fileName = "shared_text_${System.currentTimeMillis()}.txt",
                    mimeType = "text/plain",
                    bytes = sharedText.toByteArray(Charsets.UTF_8),
                    sourceName = "Android Share",
                    sourceServiceId = null,
                    autoArm = true,
                )
                newestAddedId = added.optString("id")
            } else if (!newestAddedId.isNullOrBlank()) {
                synchronized(lock) {
                    armedItemId = newestAddedId
                }
            }

            if (!newestAddedId.isNullOrBlank()) {
                val (snapshot, armed) = getSnapshot()
                emitShelfUpdated(snapshot, armed)
                showToast("Saved to Shared Shelf (Ready for 1-Tap Attach)")
            }
        }
    }

    fun showToast(message: String) {
        mainHandler.post {
            Toast.makeText(appContext, message, Toast.LENGTH_SHORT).show()
        }
    }

    // -------------------------------------------------------------------------
    // Internal Storage & Thumbnail Helpers
    // -------------------------------------------------------------------------

    private fun copyContentUriToShelf(
        uri: Uri,
        sourceName: String,
        sourceServiceId: String?,
        autoArm: Boolean,
    ): JSONObject? {
        return try {
            val resolver = appContext.contentResolver
            val queriedName = queryDisplayName(uri)
            val rawMime = resolver.getType(uri) ?: ""
            val resolvedMime = normalizeMimeType(queriedName ?: "shared_file", rawMime)
            val cleanName = sanitizeFileName(queriedName ?: "shared_file", resolvedMime)

            shelfDir.mkdirs()
            val itemId = "shelf_${UUID.randomUUID()}"
            val destFile = File(shelfDir, "${itemId}_$cleanName")

            resolver.openInputStream(uri)?.use { input ->
                FileOutputStream(destFile).use { output ->
                    val buffer = ByteArray(16 * 1024)
                    var total = 0L
                    while (true) {
                        val read = input.read(buffer)
                        if (read < 0) break
                        total += read
                        if (total > MAX_SHELF_FILE_BYTES) {
                            throw IllegalStateException("File exceeds 50 MB Shared Shelf limit.")
                        }
                        output.write(buffer, 0, read)
                    }
                    output.flush()
                }
            } ?: return null

            val isPhoto = resolvedMime.startsWith("image/", ignoreCase = true)
            val thumbnailDataUrl = if (isPhoto) buildThumbnailDataUrl(destFile) else null

            val itemJson = JSONObject()
                .put("id", itemId)
                .put("kind", if (isPhoto) "photo" else "file")
                .put("fileName", cleanName)
                .put("filePath", destFile.absolutePath)
                .put("mimeType", resolvedMime)
                .put("sizeBytes", destFile.length())
                .put("sourceServiceId", sourceServiceId ?: JSONObject.NULL)
                .put("sourceName", sourceName)
                .put("createdAt", Instant.now().toString())

            if (!thumbnailDataUrl.isNullOrBlank()) {
                itemJson.put("thumbnailDataUrl", thumbnailDataUrl)
            }

            synchronized(lock) {
                items.add(0, itemJson)
                trimExcessItemsLocked()
                if (autoArm) {
                    armedItemId = itemId
                }
                persistIndexLocked()
            }
            itemJson
        } catch (_: Exception) {
            null
        }
    }

    private fun extractUrisFromActivityResult(data: Intent?): List<Uri> {
        if (data == null) return emptyList()
        val result = mutableListOf<Uri>()
        data.data?.let { result.add(it) }
        val clip = data.clipData
        if (clip != null) {
            for (i in 0 until clip.itemCount) {
                val uri = clip.getItemAt(i)?.uri ?: continue
                if (!result.contains(uri)) {
                    result.add(uri)
                }
            }
        }
        return result
    }

    private fun queryDisplayName(uri: Uri): String? {
        return try {
            appContext.contentResolver.query(
                uri,
                arrayOf(OpenableColumns.DISPLAY_NAME),
                null,
                null,
                null,
            )?.use { cursor ->
                if (cursor.moveToFirst()) {
                    val idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                    if (idx >= 0) cursor.getString(idx) else null
                } else {
                    null
                }
            } ?: uri.lastPathSegment
        } catch (_: Exception) {
            uri.lastPathSegment
        }
    }

    private fun normalizeMimeType(fileName: String, candidateMime: String): String {
        val trimmed = candidateMime.substringBefore(";").trim().lowercase()
        if (trimmed.isNotBlank() && trimmed != "application/octet-stream" && trimmed.contains("/")) {
            return trimmed
        }
        val ext = fileName.substringAfterLast('.', "").lowercase()
        if (ext.isNotBlank()) {
            val guessed = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext)
            if (!guessed.isNullOrBlank()) return guessed
        }
        return if (trimmed.contains("/")) trimmed else "application/octet-stream"
    }

    private fun sanitizeFileName(rawName: String, mimeType: String): String {
        val base = File(rawName).name
            .replace(Regex("[^A-Za-z0-9._\\- ()]"), "_")
            .trim()
            .take(180)
            .ifBlank { "shared_${System.currentTimeMillis()}" }

        if (base.contains('.')) return base
        val ext = MimeTypeMap.getSingleton().getExtensionFromMimeType(mimeType)
        return if (!ext.isNullOrBlank()) "$base.$ext" else base
    }

    private fun buildThumbnailDataUrl(imageFile: File): String? {
        return try {
            val boundsOpts = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeFile(imageFile.absolutePath, boundsOpts)
            val srcW = boundsOpts.outWidth
            val srcH = boundsOpts.outHeight
            if (srcW <= 0 || srcH <= 0) return null

            var sampleSize = 1
            val maxDim = maxOf(srcW, srcH)
            while (maxDim / sampleSize > THUMB_MAX_PX * 2) {
                sampleSize *= 2
            }

            val decodeOpts = BitmapFactory.Options().apply { inSampleSize = sampleSize }
            val decoded = BitmapFactory.decodeFile(imageFile.absolutePath, decodeOpts) ?: return null
            val scale = minOf(
                1.0f,
                THUMB_MAX_PX.toFloat() / maxOf(decoded.width, decoded.height).toFloat(),
            )
            val targetW = (decoded.width * scale).toInt().coerceAtLeast(1)
            val targetH = (decoded.height * scale).toInt().coerceAtLeast(1)
            val scaled = if (targetW != decoded.width || targetH != decoded.height) {
                Bitmap.createScaledBitmap(decoded, targetW, targetH, true).also {
                    if (it !== decoded) decoded.recycle()
                }
            } else {
                decoded
            }

            val baos = ByteArrayOutputStream()
            scaled.compress(Bitmap.CompressFormat.JPEG, 72, baos)
            scaled.recycle()
            val b64 = Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP)
            "data:image/jpeg;base64,$b64"
        } catch (_: Exception) {
            null
        }
    }

    private fun trimExcessItemsLocked() {
        while (items.size > MAX_SHELF_ITEMS) {
            val removed = items.removeAt(items.lastIndex)
            val removedId = removed.optString("id")
            if (armedItemId == removedId) {
                armedItemId = null
            }
            val path = removed.optString("filePath")
            if (path.isNotBlank()) {
                try {
                    File(path).delete()
                } catch (_: Exception) {
                    // Ignore cleanup error
                }
            }
        }
    }

    private fun loadIndexFromDisk(): MutableList<JSONObject> {
        if (!indexFile.exists()) return mutableListOf()
        return try {
            val arr = JSONArray(indexFile.readText(Charsets.UTF_8))
            val loaded = mutableListOf<JSONObject>()
            for (i in 0 until arr.length()) {
                val obj = arr.optJSONObject(i) ?: continue
                val file = File(obj.optString("filePath"))
                if (file.exists() && file.isFile) {
                    if (!obj.has("sourceServiceId") || obj.isNull("sourceServiceId")) {
                        obj.put("sourceServiceId", JSONObject.NULL)
                    }
                    loaded.add(obj)
                }
            }
            loaded
        } catch (_: Exception) {
            mutableListOf()
        }
    }

    private fun persistIndexLocked() {
        val arr = JSONArray()
        for (item in items) {
            arr.put(item)
        }
        val tmpFile = File(indexFile.parentFile, "${indexFile.name}.tmp")
        FileOutputStream(tmpFile).use { fos ->
            fos.write(arr.toString(2).toByteArray(Charsets.UTF_8))
            fos.flush()
        }
        if (!tmpFile.renameTo(indexFile)) {
            tmpFile.copyTo(indexFile, overwrite = true)
            tmpFile.delete()
        }
    }

    private fun emitShelfUpdated(snapshot: JSONArray, armedId: String?) {
        mainHandler.post {
            onShelfChanged(snapshot, armedId)
        }
    }

    companion object {
        private const val EXTRA_INGESTED_FLAG = "io.onechatapp.mobile.EXTRA_SHELF_INGESTED"
        private const val MAX_SHELF_ITEMS = 60
        private const val MAX_SHELF_FILE_BYTES = 50L * 1024L * 1024L
        private const val THUMB_MAX_PX = 160
    }
}
