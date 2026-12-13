package com.skillsroom.surge

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.widget.RemoteViews
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone
import java.util.Date
import android.app.AlarmManager
import android.os.SystemClock

class SurgeWidgetProvider : AppWidgetProvider() {
  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) { render(context, manager, ids) }
  override fun onReceive(context: Context, intent: Intent) {
    super.onReceive(context, intent)
    if (intent.action in listOf("com.skillsroom.surge.WIDGET_STALE", Intent.ACTION_BOOT_COMPLETED, Intent.ACTION_MY_PACKAGE_REPLACED)) refresh(context)
  }
  companion object {
    fun refresh(context: Context) {
      val manager = AppWidgetManager.getInstance(context)
      render(context, manager, manager.getAppWidgetIds(ComponentName(context, SurgeWidgetProvider::class.java)))
    }
    private fun epoch(value: String?): Long = try {
      val format = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US)
      format.timeZone = TimeZone.getTimeZone("UTC")
      format.parse(value ?: "")?.time ?: 0L
    } catch (_: Exception) { 0L }
    private fun clock(value: Long): String = SimpleDateFormat("HH:mm", Locale.getDefault()).format(Date(value))
    private fun render(context: Context, manager: AppWidgetManager, ids: IntArray) {
      val prefs = context.getSharedPreferences("surge_widget", 0)
      val owner = prefs.getString("owner", null)
      val snapshot = try { JSONObject(prefs.getString("snapshot", "{}") ?: "{}") } catch (_: Exception) { JSONObject() }
      val matches = owner != null && snapshot.optString("owner") == owner
      val observed = epoch(snapshot.optString("observedAt"))
      val fresh = matches && observed > 0 && System.currentTimeMillis() - observed in -5000..60000
      val ready = fresh && epoch(snapshot.optString("readyUntil")) > System.currentTimeMillis()
      val title = if (owner == null) "Open Skillsroom to sign in" else if (!fresh) "Snapshot is stale | open to refresh" else if (ready) "Saved Ready until ${clock(epoch(snapshot.optString("readyUntil")))}" else "Saved network snapshot"
      val detail = if (fresh) "Last seen: ${snapshot.optInt("shortages")} shortages | up to USD ${snapshot.optString("reward", "0.00")} reference" else "Live availability and rewards need a fresh server check."
      val time = if (observed > 0) "Updated " + clock(observed) else "No recent snapshot"
      val rawTarget = snapshot.optString("target")
      val uri = try { Uri.parse(rawTarget) } catch (_: Exception) { null }
      val scheme = context.getString(R.string.surge_app_scheme)
      val safeTarget = fresh && uri?.scheme == scheme && uri.host == "target" && uri.getQueryParameter("environment") == "devnet" && uri.getQueryParameter("version") == "1" && epoch(uri.getQueryParameter("expires")) > System.currentTimeMillis()
      val intent = context.packageManager.getLaunchIntentForPackage(context.packageName)?.apply {
        action = Intent.ACTION_VIEW
        data = if (safeTarget) uri else Uri.parse("$scheme://radar")
        flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
      }
      val pending = PendingIntent.getActivity(context, 7701, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
      if (fresh && ids.isNotEmpty()) {
        val staleIntent = Intent(context, SurgeWidgetProvider::class.java).setAction("com.skillsroom.surge.WIDGET_STALE")
        val stalePending = PendingIntent.getBroadcast(context, 7702, staleIntent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val delay = (observed + 61000 - System.currentTimeMillis()).coerceAtLeast(1000)
        (context.getSystemService(Context.ALARM_SERVICE) as AlarmManager).setWindow(AlarmManager.ELAPSED_REALTIME, SystemClock.elapsedRealtime() + delay, 10000, stalePending)
      }
      for (id in ids) {
        val views = RemoteViews(context.packageName, R.layout.surge_widget)
        views.setTextViewText(R.id.surge_widget_title, title)
        views.setTextViewText(R.id.surge_widget_detail, detail)
        views.setTextViewText(R.id.surge_widget_time, "$time | devnet reference")
        // The launcher owns this clock, so age keeps advancing if our process dies.
        // Inexact alarms are only a best-effort label refresh, never a freshness guarantee.
        val showAge = matches && observed > 0
        views.setViewVisibility(R.id.surge_widget_age, if (showAge) android.view.View.VISIBLE else android.view.View.GONE)
        if (showAge) {
          val age = (System.currentTimeMillis() - observed).coerceAtLeast(0L)
          views.setChronometer(R.id.surge_widget_age, SystemClock.elapsedRealtime() - age, "Age %s | stale after 1:00", true)
        }

        views.setOnClickPendingIntent(R.id.surge_widget_root, pending)
        manager.updateAppWidget(id, views)
      }
    }
  }
}
