package com.cinelibtemp

import android.app.PictureInPictureParams
import android.content.res.Configuration
import android.os.Build
import android.util.Rational
import android.view.KeyEvent
import androidx.annotation.RequiresApi
import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint.fabricEnabled
import com.facebook.react.defaults.DefaultReactActivityDelegate

class MainActivity : ReactActivity() {

  companion object {
    // Set from JavaScript while a video is playing
    @JvmStatic var pipEnabled: Boolean = false
    @JvmStatic var videoWidth: Int = 16
    @JvmStatic var videoHeight: Int = 9
    // While true, TV remote / keyboard keys are sent to the player instead of the system
    @JvmStatic var keyCapture: Boolean = false
  }

  /**
   * Returns the name of the main component registered from JavaScript. This is used to schedule
   * rendering of the component.
   */
  override fun getMainComponentName(): String = "CINELibTemp"

  /**
   * Returns the instance of the [ReactActivityDelegate]. We use [DefaultReactActivityDelegate]
   * which allows you to enable New Architecture with a single boolean flags [fabricEnabled]
   */
  override fun createReactActivityDelegate(): ReactActivityDelegate =
      DefaultReactActivityDelegate(this, mainComponentName, fabricEnabled)

  @RequiresApi(Build.VERSION_CODES.O)
  private fun buildPipParams(): PictureInPictureParams {
    val ratio = (videoWidth.toFloat() / videoHeight.toFloat()).coerceIn(0.42f, 2.38f)
    return PictureInPictureParams.Builder()
        .setAspectRatio(Rational((ratio * 1000).toInt(), 1000))
        .build()
  }

  /** Shrinks the app into a small floating window. Returns true if Android accepted it. */
  fun enterPip(): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
      return false
    }
    return try {
      enterPictureInPictureMode(buildPipParams())
    } catch (e: Exception) {
      false
    }
  }

  override fun dispatchKeyEvent(event: KeyEvent): Boolean {
    if (keyCapture) {
      val name = when (event.keyCode) {
        KeyEvent.KEYCODE_DPAD_LEFT -> "left"
        KeyEvent.KEYCODE_DPAD_RIGHT -> "right"
        KeyEvent.KEYCODE_DPAD_UP -> "up"
        KeyEvent.KEYCODE_DPAD_DOWN -> "down"
        KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER -> "select"
        KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE -> "playPause"
        KeyEvent.KEYCODE_MEDIA_PLAY -> "play"
        KeyEvent.KEYCODE_MEDIA_PAUSE -> "pause"
        KeyEvent.KEYCODE_MEDIA_FAST_FORWARD -> "fastForward"
        KeyEvent.KEYCODE_MEDIA_REWIND -> "rewind"
        else -> null
      }
      if (name != null) {
        if (event.action == KeyEvent.ACTION_DOWN && event.repeatCount == 0) {
          MediaScannerModule.emitRemoteKey(name)
        }
        return true
      }
    }
    return super.dispatchKeyEvent(event)
  }

  // Called when the user presses Home or swipes up while a video is playing
  override fun onUserLeaveHint() {
    super.onUserLeaveHint()
    if (pipEnabled) {
      enterPip()
    }
  }

  override fun onPictureInPictureModeChanged(isInPictureInPictureMode: Boolean, newConfig: Configuration) {
    super.onPictureInPictureModeChanged(isInPictureInPictureMode, newConfig)
    MediaScannerModule.emitPipChanged(isInPictureInPictureMode)
  }
}
