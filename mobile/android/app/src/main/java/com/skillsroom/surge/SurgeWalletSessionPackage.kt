package com.skillsroom.surge

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.LifecycleEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.common.LifecycleState
import com.facebook.react.uimanager.ViewManager
import android.content.Intent
import android.os.Handler
import android.os.Looper
import android.util.Log

class SurgeWalletSessionModule(context: ReactApplicationContext) : ReactContextBaseJavaModule(context), LifecycleEventListener {
    private val handler = Handler(Looper.getMainLooper())
    private var pendingEnd: Promise? = null
    private val releaseAfterReturn = Runnable {
        if (reactApplicationContext.lifecycleState == LifecycleState.RESUMED) {
            SurgeWalletSessionService.end(reactApplicationContext)
            pendingEnd?.resolve(true)
            pendingEnd = null
        }
    }

    init { context.addLifecycleEventListener(this) }

    override fun getName() = "SurgeWalletSession"

    private fun scheduleRelease() {
        handler.removeCallbacks(releaseAfterReturn)
        if (pendingEnd != null && reactApplicationContext.lifecycleState == LifecycleState.RESUMED) {
            // Keep the process protected while the wallet closes and the React surface resumes.
            handler.postDelayed(releaseAfterReturn, 3000L)
        }
    }

    @ReactMethod
    fun begin(promise: Promise) {
        reactApplicationContext.runOnUiQueueThread {
            SurgeWalletSessionService.begin(reactApplicationContext) { error ->
                if (error == null) promise.resolve(true)
                else promise.reject("WALLET_SESSION_UNAVAILABLE", "Could not protect the wallet connection. Return to Skillsroom and try again.", error)
            }
        }
    }

    @ReactMethod
    fun beginEvidence(roomId: String, promise: Promise) {
        if (!roomId.matches(Regex("[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}"))) {
            promise.reject("EVIDENCE_ROOM_INVALID", "Open a valid match before choosing evidence.")
            return
        }
        reactApplicationContext.runOnUiQueueThread {
            SurgeWalletSessionService.begin(reactApplicationContext, roomId) { error ->
                if (error == null) promise.resolve(true)
                else promise.reject("EVIDENCE_SESSION_UNAVAILABLE", "Could not protect image selection. Return to Skillsroom and try again.", error)
            }
        }
    }

    @ReactMethod
    fun end(promise: Promise) {
        reactApplicationContext.runOnUiQueueThread {
            try {
                pendingEnd = promise
                if (reactApplicationContext.lifecycleState != LifecycleState.RESUMED) {
                    val intent = Intent(reactApplicationContext, MainActivity::class.java)
                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_REORDER_TO_FRONT or Intent.FLAG_ACTIVITY_SINGLE_TOP)
                    // This is the return leg of the user's wallet action, never an unsolicited launch.
                    try { reactApplicationContext.startActivity(intent) }
                    catch (error: Exception) { Log.w("SurgeWalletSession", "Return via the wallet notification if Android blocks task foregrounding", error) }
                }
                scheduleRelease()
            } catch (error: Exception) {
                promise.reject("WALLET_SESSION_STOP_FAILED", error)
            }
        }
    }

    override fun onHostResume() { scheduleRelease() }
    override fun onHostPause() { handler.removeCallbacks(releaseAfterReturn) }
    override fun onHostDestroy() { handler.removeCallbacks(releaseAfterReturn) }

    override fun invalidate() {
        handler.removeCallbacks(releaseAfterReturn)
        reactApplicationContext.removeLifecycleEventListener(this)
        super.invalidate()
    }
}

class SurgeWalletSessionPackage : ReactPackage {
    override fun createNativeModules(context: ReactApplicationContext): List<NativeModule> =
        listOf(SurgeWalletSessionModule(context))

    override fun createViewManagers(context: ReactApplicationContext): List<ViewManager<*, *>> = emptyList()
}
