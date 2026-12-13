package com.skillsroom.surge

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.util.Log
import java.util.UUID

/** Protects a bounded user-initiated wallet or evidence-picker handoff, never idle background work. */
class SurgeWalletSessionService : Service() {
    companion object {
        private const val CHANNEL = "skillsroom_wallet_session"
        private const val NOTIFICATION = 5105
        private const val MAX_SESSION_MS = 120_000L
        private var running = false
        private var ready: ((Throwable?) -> Unit)? = null
        private var nativeLease: String? = null

        // All lifecycle and bridge calls run on the main thread.
        fun begin(context: Context, evidenceRoom: String? = null, callback: (Throwable?) -> Unit) {
            if (running || ready != null) {
                callback(IllegalStateException("A wallet session is already in progress"))
                return
            }
            ready = callback
            nativeLease = null
            try {
                val intent = Intent(context, SurgeWalletSessionService::class.java)
                if (evidenceRoom != null) intent.putExtra("evidence_room", evidenceRoom)
                if (Build.VERSION.SDK_INT >= 26) context.startForegroundService(intent)
                else context.startService(intent)
            } catch (error: Exception) {
                ready = null
                callback(error)
            }
        }

        fun end(context: Context) {
            context.stopService(Intent(context, SurgeWalletSessionService::class.java))
        }

        // Reuse explicit JS protection without taking ownership of its lifetime.
        // Legacy/direct MWA calls receive their own bounded lease at the real native launch boundary.
        fun beginNativeAssociation(context: Context, callback: (String?, Throwable?) -> Unit) {
            if (running) {
                callback(nativeLease, null)
                return
            }
            val lease = UUID.randomUUID().toString()
            begin(context) { error ->
                if (error == null) nativeLease = lease
                callback(if (error == null) lease else null, error)
            }
        }

        fun endNativeAssociation(context: Context, lease: String) {
            if (nativeLease != lease) return
            nativeLease = null
            end(context)
        }
    }

    private val handler = Handler(Looper.getMainLooper())

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        try {
            val manager = getSystemService(NotificationManager::class.java)
            if (Build.VERSION.SDK_INT >= 26) {
                manager.createNotificationChannel(NotificationChannel(CHANNEL, "Wallet connections", NotificationManager.IMPORTANCE_LOW))
            }
            val evidenceRoom = intent?.getStringExtra("evidence_room")
            val evidence = evidenceRoom != null && evidenceRoom.matches(Regex("[0-9a-fA-F-]{36}"))
            val scheme = getString(R.string.surge_app_scheme)
            val returnUri = if (evidence) "$scheme://match-results?room=$evidenceRoom" else "$scheme://surge"
            val returnIntent = Intent(Intent.ACTION_VIEW, Uri.parse(returnUri))
                .setPackage(packageName).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            val pending = PendingIntent.getActivity(this, 0, returnIntent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
            val builder = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(this, CHANNEL) else Notification.Builder(this)
            val notification = builder.setSmallIcon(android.R.drawable.ic_lock_lock)
                .setContentTitle(if (evidence) "Choosing result evidence" else "Skillsroom wallet connection")
                .setContentText(if (evidence) "Choose your image, then return to your match." else "Finish in your wallet, then return to Skillsroom.")
                .setContentIntent(pending).setOngoing(true).setOnlyAlertOnce(true)
                .setCategory(Notification.CATEGORY_SERVICE).build()
            if (Build.VERSION.SDK_INT >= 34) startForeground(NOTIFICATION, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SHORT_SERVICE)
            else startForeground(NOTIFICATION, notification)
            running = true
            Log.i("SurgeWalletSession", "Wallet handoff protection started")
            val callback = ready
            ready = null
            callback?.invoke(null)
            handler.postDelayed({ stopSelf() }, MAX_SESSION_MS)
        } catch (error: Exception) {
            val callback = ready
            ready = null
            callback?.invoke(error)
            stopSelf()
        }
        return START_NOT_STICKY
    }

    override fun onTimeout(startId: Int) { stopSelf() }
    override fun onTimeout(startId: Int, fgsType: Int) { stopSelf() }

    override fun onDestroy() {
        handler.removeCallbacksAndMessages(null)
        stopForeground(STOP_FOREGROUND_REMOVE)
        running = false
        nativeLease = null
        val callback = ready
        ready = null
        callback?.invoke(IllegalStateException("Wallet protection stopped before it was ready"))
        Log.i("SurgeWalletSession", "Wallet handoff protection stopped")
        super.onDestroy()
    }
}
