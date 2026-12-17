package com.cinelibtemp

import android.app.Activity
import android.app.RecoverableSecurityException
import android.content.ContentUris
import android.content.Context
import android.content.Intent
import android.content.pm.ActivityInfo
import android.graphics.Bitmap
import android.media.AudioManager
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import android.provider.Settings
import android.view.WindowManager
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.BaseActivityEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.modules.core.DeviceEventManagerModule
import java.io.File
import java.io.FileOutputStream
import kotlin.math.roundToInt

class MediaScannerModule(reactContext: ReactApplicationContext) : ReactContextBaseJavaModule(reactContext) {

    companion object {
        private const val REQUEST_DELETE = 7421
        private var appContext: ReactApplicationContext? = null

        // Called from MainActivity when picture-in-picture starts or stops
        fun emitPipChanged(isInPip: Boolean) {
            val ctx = appContext ?: return
            if (ctx.hasActiveReactInstance()) {
                ctx.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                    .emit("PipModeChanged", isInPip)
            }
        }
    }

    private var pendingDelete: Promise? = null
    private var pendingDeleteUri: Uri? = null
    private var pendingRetry = false

    private val activityListener = object : BaseActivityEventListener() {
        override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
            if (requestCode != REQUEST_DELETE) {
                return
            }
            val promise = pendingDelete ?: return
            val retryUri = pendingDeleteUri
            val retry = pendingRetry
            pendingDelete = null
            pendingDeleteUri = null
            pendingRetry = false

            if (resultCode != Activity.RESULT_OK) {
                promise.resolve(false)
                return
            }

            if (retry && retryUri != null) {
                // Android 10: the user granted access, now delete for real
                try {
                    val rows = reactApplicationContext.contentResolver.delete(retryUri, null, null)
                    promise.resolve(rows > 0)
                } catch (e: Exception) {
                    promise.reject("DELETE_ERROR", e)
                }
            } else {
                // Android 11+: the system already deleted the file
                promise.resolve(true)
            }
        }
    }

    init {
        appContext = reactContext
        reactContext.addActivityEventListener(activityListener)
    }

    override fun getName(): String {
        return "MediaScanner"
    }

    // ------------------------------------------------------------------
    // Scan
    // ------------------------------------------------------------------
    @ReactMethod
    fun scanVideos(promise: Promise) {
        try {
            val videoList = Arguments.createArray()

            val projection = arrayOf(
                MediaStore.Video.Media._ID,
                MediaStore.Video.Media.DISPLAY_NAME,
                MediaStore.Video.Media.SIZE,
                MediaStore.Video.Media.DURATION,
                MediaStore.Video.Media.DATA, // Full file path
                MediaStore.Video.Media.BUCKET_DISPLAY_NAME // Folder name
            )

            val collection = MediaStore.Video.Media.EXTERNAL_CONTENT_URI
            val sortOrder = "${MediaStore.Video.Media.DATE_ADDED} DESC"

            val cursor = reactApplicationContext.contentResolver.query(
                collection,
                projection,
                null,
                null,
                sortOrder
            )

            cursor?.use {
                val idColumn = it.getColumnIndexOrThrow(MediaStore.Video.Media._ID)
                val nameColumn = it.getColumnIndexOrThrow(MediaStore.Video.Media.DISPLAY_NAME)
                val sizeColumn = it.getColumnIndexOrThrow(MediaStore.Video.Media.SIZE)
                val durationColumn = it.getColumnIndexOrThrow(MediaStore.Video.Media.DURATION)
                val pathColumn = it.getColumnIndexOrThrow(MediaStore.Video.Media.DATA)
                val folderColumn = it.getColumnIndexOrThrow(MediaStore.Video.Media.BUCKET_DISPLAY_NAME)

                while (it.moveToNext()) {
                    val id = it.getLong(idColumn)
                    val name = it.getString(nameColumn) ?: ""
                    val size = it.getLong(sizeColumn)
                    val duration = it.getLong(durationColumn)
                    val path = it.getString(pathColumn) ?: ""
                    val folder = it.getString(folderColumn) ?: ""

                    val videoMap = Arguments.createMap().apply {
                        putInt("id", id.toInt())
                        putString("filename", name)
                        putDouble("sizeBytes", size.toDouble())
                        putDouble("durationMs", duration.toDouble())
                        putString("path", path)
                        putString("folder", folder)
                    }
                    videoList.pushMap(videoMap)
                }
            }

            promise.resolve(videoList)
        } catch (e: Exception) {
            promise.reject("SCAN_ERROR", e)
        }
    }

    private fun findVideoId(path: String): Long? {
        val cursor = reactApplicationContext.contentResolver.query(
            MediaStore.Video.Media.EXTERNAL_CONTENT_URI,
            arrayOf(MediaStore.Video.Media._ID),
            "${MediaStore.Video.Media.DATA} = ?",
            arrayOf(path),
            null
        )
        cursor?.use {
            if (it.moveToFirst()) {
                return it.getLong(0)
            }
        }
        return null
    }

    // ------------------------------------------------------------------
    // Screen: rotation and fullscreen
    // ------------------------------------------------------------------
    @ReactMethod
    fun setOrientation(mode: String) {
        val activity = reactApplicationContext.currentActivity ?: return
        val value = when (mode) {
            "landscape" -> ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
            "portrait" -> ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
            else -> ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED // follow the phone's auto-rotate setting
        }
        activity.runOnUiThread { activity.requestedOrientation = value }
    }

    @ReactMethod
    fun setImmersive(enabled: Boolean) {
        val activity = reactApplicationContext.currentActivity ?: return
        activity.runOnUiThread {
            val window = activity.window
            val controller = WindowCompat.getInsetsController(window, window.decorView)
            if (enabled) {
                controller.systemBarsBehavior =
                    WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                controller.hide(WindowInsetsCompat.Type.systemBars())
            } else {
                controller.show(WindowInsetsCompat.Type.systemBars())
            }
        }
    }

    // ------------------------------------------------------------------
    // Brightness (this app's window only) and volume (phone media volume)
    // ------------------------------------------------------------------
    @ReactMethod
    fun getBrightness(promise: Promise) {
        try {
            val activity = reactApplicationContext.currentActivity
            var value = activity?.window?.attributes?.screenBrightness ?: -1f
            if (value < 0f) {
                // The window follows the system setting, so read that
                val system = Settings.System.getInt(
                    reactApplicationContext.contentResolver,
                    Settings.System.SCREEN_BRIGHTNESS,
                    128
                )
                value = system / 255f
            }
            promise.resolve(value.toDouble())
        } catch (e: Exception) {
            promise.resolve(0.5)
        }
    }

    @ReactMethod
    fun setBrightness(value: Double) {
        val activity = reactApplicationContext.currentActivity ?: return
        activity.runOnUiThread {
            val params = activity.window.attributes
            params.screenBrightness = value.toFloat().coerceIn(0.01f, 1f)
            activity.window.attributes = params
        }
    }

    // Give brightness control back to the system when leaving the player
    @ReactMethod
    fun resetBrightness() {
        val activity = reactApplicationContext.currentActivity ?: return
        activity.runOnUiThread {
            val params = activity.window.attributes
            params.screenBrightness = WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE
            activity.window.attributes = params
        }
    }

    private fun audioManager(): AudioManager {
        return reactApplicationContext.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    }

    @ReactMethod
    fun getVolume(promise: Promise) {
        try {
            val am = audioManager()
            val max = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
            val current = am.getStreamVolume(AudioManager.STREAM_MUSIC)
            promise.resolve(if (max > 0) current.toDouble() / max else 0.0)
        } catch (e: Exception) {
            promise.resolve(0.5)
        }
    }

    @ReactMethod
    fun setVolume(fraction: Double) {
        try {
            val am = audioManager()
            val max = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
            val index = (fraction.coerceIn(0.0, 1.0) * max).roundToInt()
            am.setStreamVolume(AudioManager.STREAM_MUSIC, index, 0) // 0 = no system volume popup
        } catch (e: Exception) {
        }
    }

    // ------------------------------------------------------------------
    // Picture in picture
    // ------------------------------------------------------------------
    @ReactMethod
    fun setPipEnabled(enabled: Boolean) {
        MainActivity.pipEnabled = enabled
    }

    @ReactMethod
    fun setPipAspect(width: Double, height: Double) {
        if (width > 0 && height > 0) {
            MainActivity.videoWidth = width.toInt()
            MainActivity.videoHeight = height.toInt()
        }
    }

    @ReactMethod
    fun enterPip(promise: Promise) {
        val activity = reactApplicationContext.currentActivity as? MainActivity
        if (activity == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            promise.resolve(false)
            return
        }
        activity.runOnUiThread { promise.resolve(activity.enterPip()) }
    }

    // ------------------------------------------------------------------
    // Delete a video from the phone
    // ------------------------------------------------------------------
    @ReactMethod
    fun deleteVideo(path: String, promise: Promise) {
        try {
            val resolver = reactApplicationContext.contentResolver
            val id = findVideoId(path)

            if (id == null) {
                // Not known to the media library: try a plain file delete
                val file = File(path)
                promise.resolve(!file.exists() || file.delete())
                return
            }

            val uri = ContentUris.withAppendedId(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, id)
            val activity = reactApplicationContext.currentActivity

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                // Android 11+: the system shows its own "Allow CINELIB to delete this video?" dialog
                if (activity == null) {
                    promise.reject("NO_ACTIVITY", "No active screen to show the delete confirmation")
                    return
                }
                val pendingIntent = MediaStore.createDeleteRequest(resolver, listOf(uri))
                pendingDelete = promise
                pendingRetry = false
                pendingDeleteUri = null
                activity.runOnUiThread {
                    try {
                        activity.startIntentSenderForResult(
                            pendingIntent.intentSender, REQUEST_DELETE, null, 0, 0, 0
                        )
                    } catch (e: Exception) {
                        pendingDelete = null
                        promise.reject("DELETE_ERROR", e)
                    }
                }
                return
            }

            try {
                val rows = resolver.delete(uri, null, null)
                promise.resolve(rows > 0)
            } catch (securityException: SecurityException) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q &&
                    securityException is RecoverableSecurityException &&
                    activity != null
                ) {
                    val intentSender = securityException.userAction.actionIntent.intentSender
                    pendingDelete = promise
                    pendingRetry = true
                    pendingDeleteUri = uri
                    activity.runOnUiThread {
                        try {
                            activity.startIntentSenderForResult(intentSender, REQUEST_DELETE, null, 0, 0, 0)
                        } catch (e: Exception) {
                            pendingDelete = null
                            promise.reject("DELETE_ERROR", e)
                        }
                    }
                } else {
                    promise.resolve(File(path).delete())
                }
            }
        } catch (e: Exception) {
            promise.reject("DELETE_ERROR", e)
        }
    }

    // Delete one of our own files (like a thumbnail)
    @ReactMethod
    fun deleteLocalFile(path: String, promise: Promise) {
        try {
            promise.resolve(File(path).delete())
        } catch (e: Exception) {
            promise.resolve(false)
        }
    }

    // ------------------------------------------------------------------
    // Screenshot of a video (used as episode picture)
    // ------------------------------------------------------------------
    @ReactMethod
    fun generateThumbnail(path: String, name: String, timeMs: Double, promise: Promise) {
        val retriever = MediaMetadataRetriever()
        try {
            try {
                retriever.setDataSource(path)
            } catch (e: Exception) {
                val id = findVideoId(path) ?: throw e
                val uri = ContentUris.withAppendedId(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, id)
                retriever.setDataSource(reactApplicationContext, uri)
            }

            val frame = retriever.getFrameAtTime(
                (timeMs * 1000).toLong(),
                MediaMetadataRetriever.OPTION_CLOSEST_SYNC
            ) ?: retriever.getFrameAtTime(-1)
                ?: throw IllegalStateException("No frame available")

            val targetWidth = 480
            val scaled = if (frame.width > targetWidth) {
                Bitmap.createScaledBitmap(frame, targetWidth, frame.height * targetWidth / frame.width, true)
            } else {
                frame
            }

            val dir = File(reactApplicationContext.filesDir, "thumbs")
            dir.mkdirs()
            val out = File(dir, "$name.jpg")
            FileOutputStream(out).use { stream ->
                scaled.compress(Bitmap.CompressFormat.JPEG, 80, stream)
            }

            if (scaled !== frame) {
                scaled.recycle()
            }
            frame.recycle()

            promise.resolve(out.absolutePath)
        } catch (e: Exception) {
            promise.reject("THUMB_ERROR", e)
        } finally {
            try {
                retriever.release()
            } catch (ignored: Exception) {
            }
        }
    }
}
