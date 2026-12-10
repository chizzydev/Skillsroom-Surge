package com.skillsroom.surge

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.uimanager.ViewManager
import java.util.UUID

// Static for the lifetime of the Android process, including React context recreation.
class SurgeProcessSessionModule(context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
    companion object {
        private val processId: String = UUID.randomUUID().toString()
    }

    override fun getName(): String = "SurgeProcessSession"
    override fun getConstants(): Map<String, Any> = mapOf("processId" to processId)
}

class SurgeProcessSessionPackage : ReactPackage {
    override fun createNativeModules(context: ReactApplicationContext): List<NativeModule> =
        listOf(SurgeProcessSessionModule(context))

    override fun createViewManagers(context: ReactApplicationContext): List<ViewManager<*, *>> = emptyList()
}
