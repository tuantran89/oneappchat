package io.onechatapp.mobile.engine

import android.net.Uri
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.security.MessageDigest
import java.security.SecureRandom
import java.security.cert.CertificateException
import java.security.cert.X509Certificate
import java.time.Instant
import javax.net.ssl.HostnameVerifier
import javax.net.ssl.HttpsURLConnection
import javax.net.ssl.SSLContext
import javax.net.ssl.X509TrustManager

/**
 * Certificate-fingerprint-pinned HTTPS client connecting Android OneChatApp directly to the
 * Desktop LAN Sync server (`https://<host>:<port>/api/lan/...`) without cloud relays or cleartext HTTP.
 */
class LanSyncClient {

    data class PairingInfo(
        val host: String,
        val hosts: List<String>,
        val port: Int,
        val token: String,
        val certFingerprintSha256: String,
        val deviceName: String,
        val expiresAt: String,
    )

    data class HttpResponse(
        val statusCode: Int,
        val contentType: String,
        val contentDisposition: String,
        val bodyBytes: ByteArray,
        val activeHost: String,
    ) {
        val bodyText: String
            get() = String(bodyBytes, Charsets.UTF_8)
    }

    fun parseAndValidatePairing(raw: JSONObject?): Result<PairingInfo> {
        if (raw == null) {
            return Result.failure(IllegalArgumentException("Missing LAN pairing payload."))
        }
        if (raw.optString("format") != "onechat-lan-pair" || raw.optInt("version", -1) != 1) {
            return Result.failure(IllegalArgumentException("Unsupported LAN pairing format."))
        }

        val primaryHost = raw.optString("host").trim()
        if (!isPrivateLanHost(primaryHost)) {
            return Result.failure(
                IllegalArgumentException("LAN pairing host must be a private LAN or Tailscale IPv4 address."),
            )
        }

        val candidateHosts = mutableListOf(primaryHost)
        val hostsArr = raw.optJSONArray("hosts")
        if (hostsArr != null) {
            for (i in 0 until hostsArr.length()) {
                val h = hostsArr.optString(i).trim()
                if (isPrivateLanHost(h) && !candidateHosts.contains(h)) {
                    candidateHosts.add(h)
                }
            }
        }

        val port = raw.optInt("port", -1)
        if (port !in 1..65535) {
            return Result.failure(IllegalArgumentException("Invalid LAN port number."))
        }

        val token = raw.optString("token").trim()
        if (!TOKEN_REGEX.matches(token)) {
            return Result.failure(IllegalArgumentException("Invalid LAN pairing token."))
        }

        val fingerprint = raw.optString("certFingerprintSha256")
            .replace(":", "")
            .trim()
            .lowercase()
        if (!SHA256_HEX_REGEX.matches(fingerprint)) {
            return Result.failure(
                IllegalArgumentException("Certificate fingerprint must be 64 hex characters."),
            )
        }

        val expiresAt = raw.optString("expiresAt").trim()
        try {
            val expiresMs = Instant.parse(expiresAt).toEpochMilli()
            if (expiresMs <= System.currentTimeMillis()) {
                return Result.failure(
                    IllegalArgumentException("Pairing QR code has expired. Generate a fresh QR code on Desktop."),
                )
            }
        } catch (_: Exception) {
            return Result.failure(IllegalArgumentException("Invalid pairing expiration timestamp."))
        }

        val deviceName = raw.optString("deviceName", "Desktop PC").trim().ifEmpty { "Desktop PC" }

        return Result.success(
            PairingInfo(
                host = primaryHost,
                hosts = candidateHosts,
                port = port,
                token = token,
                certFingerprintSha256 = fingerprint,
                deviceName = deviceName,
                expiresAt = expiresAt,
            ),
        )
    }

    fun ping(pairing: PairingInfo): Result<JSONObject> {
        val resp = requestWithHostFallback(pairing, "GET", "/api/lan/ping", null)
            .getOrElse { return Result.failure(it) }

        if (resp.statusCode !in 200..299) {
            return Result.failure(IllegalStateException(extractErrorMessage(resp, "LAN ping failed")))
        }

        val parsed = try {
            JSONObject(resp.bodyText)
        } catch (_: Exception) {
            JSONObject()
        }

        val out = JSONObject()
            .put("ok", true)
            .put("deviceName", parsed.optString("deviceName").ifBlank { pairing.deviceName })
            .put("shelfCount", parsed.optInt("shelfCount", 0))
            .put("workspacesCount", parsed.optInt("workspacesCount", 0))
            .put("activeHost", resp.activeHost)
        return Result.success(out)
    }

    fun pullConfig(pairing: PairingInfo): Result<JSONObject> {
        val resp = requestWithHostFallback(pairing, "GET", "/api/lan/config", null)
            .getOrElse { return Result.failure(it) }

        if (resp.statusCode !in 200..299) {
            return Result.failure(
                IllegalStateException(extractErrorMessage(resp, "Failed to pull Desktop config")),
            )
        }

        return try {
            val parsed = JSONObject(resp.bodyText)
            val configObj = parsed.optJSONObject("config") ?: parsed
            Result.success(configObj)
        } catch (e: Exception) {
            Result.failure(IllegalStateException("Invalid config JSON returned by Desktop: ${e.message}"))
        }
    }

    fun listRemoteShelf(pairing: PairingInfo): Result<JSONArray> {
        val resp = requestWithHostFallback(pairing, "GET", "/api/lan/shelf", null)
            .getOrElse { return Result.failure(it) }

        if (resp.statusCode !in 200..299) {
            return Result.failure(
                IllegalStateException(extractErrorMessage(resp, "Failed to list Desktop Shared Shelf")),
            )
        }

        return try {
            val trimmed = resp.bodyText.trim()
            val items = if (trimmed.startsWith("[")) {
                JSONArray(trimmed)
            } else {
                JSONObject(trimmed).optJSONArray("items") ?: JSONArray()
            }
            Result.success(items)
        } catch (e: Exception) {
            Result.failure(IllegalStateException("Invalid shelf list JSON from Desktop: ${e.message}"))
        }
    }

    fun pullShelfItem(
        pairing: PairingInfo,
        remoteItemId: String,
        shelfManager: ShelfAndChooserManager,
    ): Result<JSONObject> {
        val encodedId = URLEncoder.encode(remoteItemId, "UTF-8")
        var resp = requestWithHostFallback(pairing, "GET", "/api/lan/shelf/$encodedId", null)
            .getOrElse { return Result.failure(it) }

        if (resp.statusCode == HttpURLConnection.HTTP_NOT_FOUND) {
            val alt = requestWithHostFallback(pairing, "GET", "/api/lan/download/$encodedId", null)
            if (alt.isSuccess) {
                resp = alt.getOrThrow()
            }
        }

        if (resp.statusCode !in 200..299) {
            return Result.failure(
                IllegalStateException(extractErrorMessage(resp, "Remote shelf item not found on Desktop")),
            )
        }

        return try {
            val isJson = resp.contentType.lowercase().contains("application/json") ||
                resp.bodyText.trimStart().startsWith("{")

            val fileName: String
            val mimeType: String
            val fileBytes: ByteArray

            if (isJson) {
                val json = JSONObject(resp.bodyText)
                val meta = json.optJSONObject("item") ?: json
                val rawBase64 = json.optString("dataBase64").ifBlank { meta.optString("dataBase64") }
                if (rawBase64.isBlank()) {
                    return Result.failure(
                        IllegalStateException("Desktop shelf item response did not include dataBase64."),
                    )
                }
                val cleanBase64 = rawBase64.substringAfter("base64,", rawBase64)
                fileBytes = Base64.decode(cleanBase64, Base64.DEFAULT)
                fileName = meta.optString("fileName").ifBlank { "desktop_item_$remoteItemId" }
                mimeType = meta.optString("mimeType").ifBlank { "application/octet-stream" }
            } else {
                fileBytes = resp.bodyBytes
                fileName = parseDispositionFileName(resp.contentDisposition) ?: "desktop_item_$remoteItemId"
                mimeType = resp.contentType.substringBefore(";").trim().ifBlank { "application/octet-stream" }
            }

            val added = shelfManager.addBytesToShelf(
                fileName = fileName,
                mimeType = mimeType,
                bytes = fileBytes,
                sourceName = "${pairing.deviceName} (LAN)",
            )
            Result.success(added)
        } catch (e: Exception) {
            Result.failure(IllegalStateException("Failed to decode Desktop shelf item: ${e.message}"))
        }
    }

    fun pushShelfItem(
        pairing: PairingInfo,
        localItemId: String,
        shelfManager: ShelfAndChooserManager,
    ): Result<Unit> {
        val entry = shelfManager.findItemWithFile(localItemId)
            ?: return Result.failure(IllegalArgumentException("Local shelf item not found."))
        val (itemJson, file) = entry
        if (!file.exists() || !file.isFile) {
            return Result.failure(IllegalArgumentException("Local shelf file is missing on disk."))
        }
        if (file.length() > MAX_UPLOAD_BYTES) {
            return Result.failure(
                IllegalArgumentException("File exceeds 25 MB LAN transfer limit."),
            )
        }

        val bytes = file.readBytes()
        val dataBase64 = Base64.encodeToString(bytes, Base64.NO_WRAP)
        val safeFileName = File(itemJson.optString("fileName", file.name)).name
            .replace("..", "_")
            .ifBlank { "shared_file" }

        val payload = JSONObject()
            .put("fileName", safeFileName)
            .put("mimeType", itemJson.optString("mimeType", "application/octet-stream"))
            .put("dataBase64", dataBase64)
            .put("sourceName", "Android OneChatApp")
            .toString()
            .toByteArray(Charsets.UTF_8)

        val resp = requestWithHostFallback(pairing, "POST", "/api/lan/upload", payload)
            .getOrElse { return Result.failure(it) }

        if (resp.statusCode !in 200..299) {
            return Result.failure(
                IllegalStateException(extractErrorMessage(resp, "Desktop rejected shelf upload")),
            )
        }
        return Result.success(Unit)
    }

    fun fetchLoginQr(pairingJson: JSONObject, serviceId: String): JSONObject {
        val cleanServiceId = serviceId.trim()
        if (cleanServiceId.isEmpty()) {
            return buildLoginQrError(cleanServiceId, "serviceId is required.")
        }

        val pairing = parseAndValidatePairing(pairingJson).getOrElse { err ->
            return buildLoginQrError(cleanServiceId, err.message ?: "Invalid LAN pairing payload.")
        }

        val encodedServiceId = Uri.encode(cleanServiceId)
        val resp = requestWithHostFallback(
            pairing = pairing,
            method = "GET",
            path = "/api/lan/login-qr/$encodedServiceId",
            requestBody = null,
        ).getOrElse { err ->
            return buildLoginQrError(
                cleanServiceId,
                err.message ?: "Could not reach Desktop LAN Sync server.",
            )
        }

        if (resp.statusCode !in 200..299) {
            return buildLoginQrError(
                cleanServiceId,
                extractErrorMessage(resp, "Desktop failed to capture login QR"),
            )
        }

        return try {
            val parsed = JSONObject(resp.bodyText)
            if (!parsed.has("ok")) {
                parsed.put("ok", true)
            }
            if (!parsed.has("serviceId") || parsed.optString("serviceId").isBlank()) {
                parsed.put("serviceId", cleanServiceId)
            }
            if (!parsed.has("capturedAt") || parsed.optString("capturedAt").isBlank()) {
                parsed.put("capturedAt", Instant.now().toString())
            }
            parsed
        } catch (e: Exception) {
            buildLoginQrError(
                cleanServiceId,
                "Invalid login QR JSON returned by Desktop: ${e.message}",
            )
        }
    }

    private fun buildLoginQrError(serviceId: String, errorMessage: String): JSONObject {
        return JSONObject()
            .put("ok", false)
            .put("serviceId", serviceId)
            .put("recipeId", "custom")
            .put("serviceName", "")
            .put("capturedAt", Instant.now().toString())
            .put("error", errorMessage)
    }

    // -------------------------------------------------------------------------
    // Pinned TLS Transport & Multi-Host Failover
    // -------------------------------------------------------------------------

    private fun requestWithHostFallback(
        pairing: PairingInfo,
        method: String,
        path: String,
        requestBody: ByteArray?,
    ): Result<HttpResponse> {
        val sslContext = createPinnedSslContext(pairing.certFingerprintSha256)
        var lastError: Throwable? = null

        for (candidateHost in pairing.hosts) {
            try {
                val response = executeSingleRequest(
                    sslContext = sslContext,
                    host = candidateHost,
                    port = pairing.port,
                    token = pairing.token,
                    expectedFingerprintHex = pairing.certFingerprintSha256,
                    method = method,
                    path = path,
                    requestBody = requestBody,
                )
                return Result.success(response)
            } catch (e: CertificateException) {
                // Certificate pin failure is a security error — do NOT silently ignore
                return Result.failure(
                    SecurityException("TLS certificate SHA-256 pin verification failed: ${e.message}"),
                )
            } catch (e: javax.net.ssl.SSLHandshakeException) {
                if (e.cause is CertificateException || e.message?.contains("fingerprint", true) == true) {
                    return Result.failure(
                        SecurityException("TLS certificate SHA-256 pin verification failed."),
                    )
                }
                lastError = e
            } catch (e: Exception) {
                lastError = e
            }
        }

        return Result.failure(
            IllegalStateException(
                lastError?.message ?: "Could not reach Desktop LAN Sync server on ${pairing.host}:${pairing.port}.",
            ),
        )
    }

    private fun executeSingleRequest(
        sslContext: SSLContext,
        host: String,
        port: Int,
        token: String,
        expectedFingerprintHex: String,
        method: String,
        path: String,
        requestBody: ByteArray?,
    ): HttpResponse {
        val normalizedPath = if (path.startsWith("/")) path else "/$path"
        val url = URL("https://$host:$port$normalizedPath")
        val conn = (url.openConnection() as HttpsURLConnection).apply {
            sslSocketFactory = sslContext.socketFactory
            hostnameVerifier = HostnameVerifier { hostname, session ->
                if (!hostname.equals(host, ignoreCase = true)) return@HostnameVerifier false
                val peerCert = session.peerCertificates.firstOrNull() as? X509Certificate
                    ?: return@HostnameVerifier false
                val actualHex = sha256Hex(peerCert.encoded)
                MessageDigest.isEqual(
                    actualHex.toByteArray(Charsets.US_ASCII),
                    expectedFingerprintHex.toByteArray(Charsets.US_ASCII),
                )
            }
            requestMethod = method
            connectTimeout = CONNECT_TIMEOUT_MS
            readTimeout = READ_TIMEOUT_MS
            useCaches = false
            instanceFollowRedirects = false
            setRequestProperty("Authorization", "Bearer $token")
            setRequestProperty("Accept", "application/json")
        }

        try {
            if (requestBody != null) {
                conn.doOutput = true
                conn.setFixedLengthStreamingMode(requestBody.size)
                conn.setRequestProperty("Content-Type", "application/json; charset=utf-8")
                conn.outputStream.use { out ->
                    out.write(requestBody)
                    out.flush()
                }
            }

            val code = conn.responseCode
            val contentType = conn.contentType ?: ""
            val disposition = conn.getHeaderField("Content-Disposition") ?: ""
            val stream: InputStream? = if (code in 200..299) conn.inputStream else conn.errorStream
            val bodyBytes = stream?.use { readBoundedStream(it, MAX_DOWNLOAD_BYTES) } ?: ByteArray(0)

            return HttpResponse(
                statusCode = code,
                contentType = contentType,
                contentDisposition = disposition,
                bodyBytes = bodyBytes,
                activeHost = host,
            )
        } finally {
            conn.disconnect()
        }
    }

    private fun createPinnedSslContext(expectedFingerprintHex: String): SSLContext {
        val trustManager = object : X509TrustManager {
            override fun checkClientTrusted(chain: Array<out X509Certificate>?, authType: String?) {
                throw CertificateException("Client certificates are not supported.")
            }

            override fun checkServerTrusted(chain: Array<out X509Certificate>?, authType: String?) {
                if (chain.isNullOrEmpty()) {
                    throw CertificateException("Empty server certificate chain.")
                }
                val leaf = chain[0]
                val actualHex = sha256Hex(leaf.encoded)
                val matches = MessageDigest.isEqual(
                    actualHex.toByteArray(Charsets.US_ASCII),
                    expectedFingerprintHex.toByteArray(Charsets.US_ASCII),
                )
                if (!matches) {
                    throw CertificateException(
                        "Server certificate SHA-256 fingerprint does not match QR pairing code.",
                    )
                }
            }

            override fun getAcceptedIssuers(): Array<X509Certificate> = emptyArray()
        }

        return SSLContext.getInstance("TLS").apply {
            init(null, arrayOf(trustManager), SecureRandom())
        }
    }

    private fun readBoundedStream(stream: InputStream, maxBytes: Int): ByteArray {
        val out = ByteArrayOutputStream()
        val buf = ByteArray(16 * 1024)
        var total = 0
        while (true) {
            val read = stream.read(buf)
            if (read < 0) break
            total += read
            if (total > maxBytes) {
                throw IllegalStateException("LAN response exceeded maximum allowed size ($maxBytes bytes).")
            }
            out.write(buf, 0, read)
        }
        return out.toByteArray()
    }

    private fun extractErrorMessage(resp: HttpResponse, fallback: String): String {
        return try {
            val json = JSONObject(resp.bodyText)
            json.optString("error").ifBlank { "$fallback (HTTP ${resp.statusCode})" }
        } catch (_: Exception) {
            "$fallback (HTTP ${resp.statusCode})"
        }
    }

    private fun parseDispositionFileName(disposition: String): String? {
        if (disposition.isBlank()) return null
        val match = Regex("filename=\"?([^\";]+)\"?").find(disposition) ?: return null
        return File(match.groupValues[1]).name.takeIf { it.isNotBlank() }
    }

    private fun sha256Hex(bytes: ByteArray): String {
        val digest = MessageDigest.getInstance("SHA-256").digest(bytes)
        return digest.joinToString("") { "%02x".format(it) }
    }

    companion object {
        private const val CONNECT_TIMEOUT_MS = 3_500
        private const val READ_TIMEOUT_MS = 20_000
        private const val MAX_UPLOAD_BYTES = 25L * 1024L * 1024L
        private const val MAX_DOWNLOAD_BYTES = 30 * 1024 * 1024

        private val TOKEN_REGEX = Regex("^[a-fA-F0-9]{32,128}$")
        private val SHA256_HEX_REGEX = Regex("^[a-f0-9]{64}$")
        private val IPV4_REGEX = Regex("^(\\d{1,3})\\.(\\d{1,3})\\.(\\d{1,3})\\.(\\d{1,3})$")

        fun isPrivateLanHost(host: String): Boolean {
            val match = IPV4_REGEX.matchEntire(host.trim()) ?: return false
            val octets = (1..4).map { idx -> match.groupValues[idx].toIntOrNull() ?: return false }
            if (octets.any { it !in 0..255 }) return false
            val a = octets[0]
            val b = octets[1]
            return when {
                a == 10 || a == 127 -> true
                a == 192 && b == 168 -> true
                a == 172 && b in 16..31 -> true
                a == 100 && b in 64..127 -> true
                else -> false
            }
        }
    }
}
