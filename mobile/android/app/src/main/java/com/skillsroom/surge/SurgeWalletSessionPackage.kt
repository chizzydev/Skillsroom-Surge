package com.skillsroom.surge

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.uimanager.ViewManager

class SurgeWalletSessionModule(context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
    override fun getName() = "SurgeWalletSession"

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
    fun end(promise: Promise) {
        reactApplicationContext.runOnUiQueueThread {
            try {
                SurgeWalletSessionService.end(reactApplicationContext)
                promise.resolve(true)
            } catch (error: Exception) {
                promise.reject("WALLET_SESSION_STOP_FAILED", error)
            }
        }
    }
}

class SurgeWalletSessionPackage : ReactPackage {
    override fun createNativeModules(context: ReactApplicationContext): List<NativeModule> =
        listOf(SurgeWalletSessionModule(context))

    override fun createViewManagers(context: ReactApplicationContext): List<ViewManager<*, *>> = emptyList()
}
