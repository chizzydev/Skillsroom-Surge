package com.skillsroom.surge

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.*
import com.facebook.react.uimanager.ViewManager
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import org.json.JSONObject

class SurgeWidgetPackage : ReactPackage {
  override fun createNativeModules(context: ReactApplicationContext): List<NativeModule> = listOf(SurgeWidgetModule(context))
  override fun createViewManagers(context: ReactApplicationContext): List<ViewManager<*, *>> = emptyList()
}
class SurgeWidgetModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  override fun getName() = "SurgeWidget"
  @ReactMethod fun setOwner(owner: String?, promise: Promise) {
    try {
      val prefs = context.getSharedPreferences("surge_widget", 0)
      if (prefs.getString("owner", null) != owner) prefs.edit().clear().putString("owner", owner).commit()
      SurgeWidgetProvider.refresh(context)
      promise.resolve(null)
    } catch (e: Exception) { promise.reject("WIDGET_OWNER", e) }
  }
  @ReactMethod fun update(raw: String, promise: Promise) {
    try {
      require(raw.length <= 3000)
      val value = JSONObject(raw)
      val prefs = context.getSharedPreferences("surge_widget", 0)
      require(value.getString("owner") == prefs.getString("owner", null)) { "Widget account changed" }
      require(value.getInt("shortages") >= 0)
      prefs.edit().putString("snapshot", raw).commit()
      SurgeWidgetProvider.refresh(context)
      promise.resolve(null)
    } catch (e: Exception) { promise.reject("WIDGET_SNAPSHOT", e) }
  }
  @ReactMethod fun requestPin(promise: Promise) {
    val manager = AppWidgetManager.getInstance(context)
    if (android.os.Build.VERSION.SDK_INT < 26 || !manager.isRequestPinAppWidgetSupported) { promise.resolve(false); return }
    promise.resolve(manager.requestPinAppWidget(ComponentName(context, SurgeWidgetProvider::class.java), null, null))
  }
}
