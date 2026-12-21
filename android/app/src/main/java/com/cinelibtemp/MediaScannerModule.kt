package com.cinelibtemp

import android.app.Activity
import android.app.RecoverableSecurityException
import android.content.ContentUris
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.pm.ActivityInfo
import android.graphics.Bitmap
import android.media.AudioManager
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.provider.OpenableColumns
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
        private const val REQUEST_PICK = 7422
        private var appContext: ReactApplicationContext? = null

        // Called from MainActivity when a TV remote / keyboard key is pressed in the player
        fun emitRemoteKey(key: String) {
            val ctx = appContext ?: return
            if (ctx.hasActiveReactInstance()) {
                ctx.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                    .emit("RemoteKey", key)
            }
        }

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
    private var pendingPick: Promise? = null
    private var pendingPickMode = "text"
    private var pendingPickName = "file"

    private val activityListener = object : BaseActivityEventListener() {
        override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
            if (requestCode == REQUEST_PICK) {
                handlePickResult(resultCode, data)
                return
            }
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
    // File picker (subtitles, backups), saving files, cast, remote keys
    // ------------------------------------------------------------------
    private fun startPick(mode: String, name: String, promise: Promise) {
        val activity = reactApplicationContext.currentActivity
        if (activity == null) {
            promise.reject("NO_ACTIVITY", "No active screen to show the file picker")
            return
        }
        pendingPick?.resolve(null)
        pendingPick = promise
        pendingPickMode = mode
        pendingPickName = name
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "*/*"
        }
        activity.runOnUiThread {
            try {
                activity.startActivityForResult(intent, REQUEST_PICK)
            } catch (e: Exception) {
                pendingPick = null
                promise.reject("PICK_ERROR", e)
            }
        }
    }

    private fun handlePickResult(resultCode: Int, data: Intent?) {
        val promise = pendingPick ?: return
        pendingPick = null
        val uri = data?.data
        if (resultCode != Activity.RESULT_OK || uri == null) {
            promise.resolve(null) // cancelled
            return
        }
        try {
            val resolver = reactApplicationContext.contentResolver
            var displayName = "file"
            resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
                if (c.moveToFirst()) {
                    val index = c.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                    if (index >= 0) {
                        displayName = c.getString(index) ?: displayName
                    }
                }
            }
            val bytes = resolver.openInputStream(uri)?.use { it.readBytes() }
                ?: throw IllegalStateException("Could not read the file")

            if (pendingPickMode == "text") {
                promise.resolve(String(bytes, Charsets.UTF_8))
                return
            }

            // Subtitle: keep a copy inside the app so it always stays available
            val ext = displayName.substringAfterLast('.', "srt").lowercase()
            val dir = File(reactApplicationContext.filesDir, "subs")
            dir.mkdirs()
            val out = File(dir, "$pendingPickName.$ext")
            out.writeBytes(bytes)
            val mime = when (ext) {
                "vtt" -> "text/vtt"
                "ass", "ssa" -> "text/x-ssa"
                "ttml", "xml", "dfxp" -> "application/ttml+xml"
                else -> "application/x-subrip"
            }
            val map = Arguments.createMap()
            map.putString("path", out.absolutePath)
            map.putString("name", displayName)
            map.putString("mime", mime)
            promise.resolve(map)
        } catch (e: Exception) {
            promise.reject("PICK_ERROR", e)
        }
    }

    @ReactMethod
    fun pickSubtitle(name: String, promise: Promise) {
        startPick("subtitle", name, promise)
    }

    @ReactMethod
    fun pickTextFile(promise: Promise) {
        startPick("text", "", promise)
    }

    @ReactMethod
    fun saveTextFile(fileName: String, content: String, promise: Promise) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                val values = ContentValues().apply {
                    put(MediaStore.Downloads.DISPLAY_NAME, fileName)
                    put(MediaStore.Downloads.MIME_TYPE, "application/json")
                    put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS)
                }
                val resolver = reactApplicationContext.contentResolver
                val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                    ?: throw IllegalStateException("Could not create the file")
                resolver.openOutputStream(uri)?.use { it.write(content.toByteArray(Charsets.UTF_8)) }
                promise.resolve("Downloads/$fileName")
            } else {
                val dir = reactApplicationContext.getExternalFilesDir(null) ?: reactApplicationContext.filesDir
                val file = File(dir, fileName)
                file.writeText(content)
                promise.resolve(file.absolutePath)
            }
        } catch (e: Exception) {
            promise.reject("SAVE_ERROR", e)
        }
    }

    // Opens Android's own "Cast / Smart View" screen. Resolves false if the phone has none.
    @ReactMethod
    fun openCastSettings(promise: Promise) {
        try {
            val intent = Intent("android.settings.CAST_SETTINGS").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            reactApplicationContext.startActivity(intent)
            promise.resolve(true)
        } catch (e: Exception) {
            promise.resolve(false)
        }
    }

    @ReactMethod
    fun setKeyCapture(enabled: Boolean) {
        MainActivity.keyCapture = enabled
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
