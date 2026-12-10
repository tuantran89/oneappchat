package io.onechatapp.mobile.engine

import android.content.Context
import android.content.Intent
import androidx.core.content.ContextCompat

/**
 * Sideload-flavor background sync controller backed by [KeepAliveSyncService].
 */
object BackgroundSyncController {
    private const val PREFS_NAME = "security-prefs"
    private const val KEY_BG_SYNC = "bg_sync_enabled"

    val isForegroundSupported: Boolean = true
    val modeName: String = "foreground-service"

    fun isEnabled(context: Context): Boolean {
        return context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .getBoolean(KEY_BG_SYNC, false)
    }

    fun setEnabled(context: Context, enabled: Boolean): Boolean {
        val appContext = context.applicationContext
        val prefs = appContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        return try {
            val intent = Intent(appContext, KeepAliveSyncService::class.java)
            if (enabled) {
                ContextCompat.startForegroundService(appContext, intent)
            } else {
                appContext.stopService(intent)
            }
            prefs.edit().putBoolean(KEY_BG_SYNC, enabled).apply()
            true
        } catch (_: Exception) {
            prefs.edit().putBoolean(KEY_BG_SYNC, false).apply()
            false
        }
    }
}
