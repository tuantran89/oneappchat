package io.onechatapp.mobile.engine

import android.content.Context

/**
 * Play Store-flavor background sync stub ensuring zero foreground service permissions or APIs
 * are included in Play Store builds.
 */
object BackgroundSyncController {
    val isForegroundSupported: Boolean = false
    val modeName: String = "playstore-lifecycle"

    @Suppress("UNUSED_PARAMETER")
    fun isEnabled(context: Context): Boolean = false

    @Suppress("UNUSED_PARAMETER")
    fun setEnabled(context: Context, enabled: Boolean): Boolean = false
}
