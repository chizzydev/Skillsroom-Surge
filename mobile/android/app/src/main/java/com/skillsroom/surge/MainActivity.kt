package com.skillsroom.surge
import expo.modules.splashscreen.SplashScreenManager

import android.os.Build
import android.os.Bundle
import android.content.Intent
import android.os.Handler
import android.os.Looper
import android.util.Log

import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint.fabricEnabled
import com.facebook.react.defaults.DefaultReactActivityDelegate

import expo.modules.ReactActivityDelegateWrapper

class MainActivity : ReactActivity() {
  private val walletHandler = Handler(Looper.getMainLooper())
  private var nativeWalletLease: String? = null
  private val releaseNativeWallet = Runnable {
    nativeWalletLease?.let { SurgeWalletSessionService.endNativeAssociation(this, it) }
    nativeWalletLease = null
  }

  private fun isLocalWalletAssociation(intent: Intent): Boolean {
    val uri = intent.data ?: return false
    if (intent.action != Intent.ACTION_VIEW || !uri.isHierarchical ||
      uri.scheme !in listOf("solana-wallet", "https") ||
      uri.path?.endsWith("/v1/associate/local") != true) return false
    val port = uri.getQueryParameter("port")?.toIntOrNull() ?: return false
    return port in 1..65535 &&
      !uri.getQueryParameter("association").isNullOrEmpty()
  }

  override fun startActivityForResult(intent: Intent, requestCode: Int) {
    startActivityForResult(intent, requestCode, null)
  }

  override fun startActivityForResult(intent: Intent, requestCode: Int, options: Bundle?) {
    if (!isLocalWalletAssociation(intent)) {
      super.startActivityForResult(intent, requestCode, options)
      return
    }
    runOnUiThread {
      walletHandler.removeCallbacks(releaseNativeWallet)
      SurgeWalletSessionService.beginNativeAssociation(this) { lease, error ->
        if (error != null) {
          Log.w("SurgeWalletSession", "Native wallet handoff protection unavailable")
          super.onActivityResult(requestCode, RESULT_CANCELED, null)
        } else {
          if (lease != null) nativeWalletLease = lease
          try {
            super.startActivityForResult(intent, requestCode, options)
          } catch (failure: Exception) {
            nativeWalletLease?.let { SurgeWalletSessionService.endNativeAssociation(this, it) }
            nativeWalletLease = null
            super.onActivityResult(requestCode, RESULT_CANCELED, null)
          }
        }
      }
    }
  }

  override fun onResume() {
    super.onResume()
    if (nativeWalletLease != null) walletHandler.postDelayed(releaseNativeWallet, 3000L)
  }

  override fun onPause() {
    walletHandler.removeCallbacks(releaseNativeWallet)
    super.onPause()
  }

  override fun onDestroy() {
    walletHandler.removeCallbacks(releaseNativeWallet)
    nativeWalletLease?.let { SurgeWalletSessionService.endNativeAssociation(this, it) }
    nativeWalletLease = null
    super.onDestroy()
  }

  override fun onNewIntent(intent: Intent) {
    // A restored single-task Activity may receive the new link before JS listeners exist.
    // Linking.getInitialURL() must see that latest intent, not the Activity's old route.
    setIntent(intent)
    super.onNewIntent(intent)
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    // Set the theme to AppTheme BEFORE onCreate to support
    // coloring the background, status bar, and navigation bar.
    // This is required for expo-splash-screen.
    // setTheme(R.style.AppTheme);
    // @generated begin expo-splashscreen - expo prebuild (DO NOT MODIFY) sync-f3ff59a738c56c9a6119210cb55f0b613eb8b6af
    SplashScreenManager.registerOnActivity(this)
    // @generated end expo-splashscreen
    super.onCreate(null)
  }

  /**
   * Returns the name of the main component registered from JavaScript. This is used to schedule
   * rendering of the component.
   */
  override fun getMainComponentName(): String = "main"

  /**
   * Returns the instance of the [ReactActivityDelegate]. We use [DefaultReactActivityDelegate]
   * which allows you to enable New Architecture with a single boolean flags [fabricEnabled]
   */
  override fun createReactActivityDelegate(): ReactActivityDelegate {
    return ReactActivityDelegateWrapper(
          this,
          BuildConfig.IS_NEW_ARCHITECTURE_ENABLED,
          object : DefaultReactActivityDelegate(
              this,
              mainComponentName,
              fabricEnabled
          ){})
  }

  /**
    * Align the back button behavior with Android S
    * where moving root activities to background instead of finishing activities.
    * @see <a href="https://developer.android.com/reference/android/app/Activity#onBackPressed()">onBackPressed</a>
    */
  override fun invokeDefaultOnBackPressed() {
      if (Build.VERSION.SDK_INT <= Build.VERSION_CODES.R) {
          if (!moveTaskToBack(false)) {
              // For non-root activities, use the default implementation to finish them.
              super.invokeDefaultOnBackPressed()
          }
          return
      }

      // Use the default back button implementation on Android S
      // because it's doing more than [Activity.moveTaskToBack] in fact.
      super.invokeDefaultOnBackPressed()
  }
}
