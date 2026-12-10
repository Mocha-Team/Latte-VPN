package app.lattevpn.wireguard

import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.content.ContextCompat
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit

class LatteMonitorService : Service() {
    private val worker = Executors.newSingleThreadScheduledExecutor { runnable ->
        Thread(runnable, "latte-monitor").apply { isDaemon = true }
    }
    @Volatile
    private var polling: ScheduledFuture<*>? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        Notifier.ensureChannels(this)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        enterForeground()
        val settings = MonitorStore.settings
        if (settings == null) {
            stopSelf()
            return START_NOT_STICKY
        }
        polling?.cancel(false)
        polling = worker.scheduleWithFixedDelay({ poll() }, INITIAL_DELAY_SECONDS, settings.intervalSeconds, TimeUnit.SECONDS)
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        polling?.cancel(false)
        worker.shutdown()
        super.onDestroy()
    }

    private fun enterForeground() {
        val notification = Notifier.connected(this)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startForeground(Notifier.STATUS_NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
        } else {
            startForeground(Notifier.STATUS_NOTIFICATION_ID, notification)
        }
    }

    private fun poll() {
        try {
            val settings = MonitorStore.settings
            if (settings == null) {
                stopSelf()
                return
            }
            when (val result = UsageClient.fetch(settings)) {
                UsageResult.Unavailable -> Unit
                UsageResult.Unauthorized -> {
                    MonitorStore.settings = null
                    polling?.cancel(false)
                    Notifier.signInStatus(this)
                    Notifier.signInRequired(this)
                }
                is UsageResult.Reading -> if (result.blocked) enforce(result)
            }
        } catch (e: Exception) {
            return
        }
    }

    private fun enforce(reading: UsageResult.Reading) {
        for (attempt in 1..MAX_STOP_ATTEMPTS) {
            if (TunnelRuntime.downFromMonitor(this)) {
                val blocked = BlockedUsage(reading.usedBytes, reading.limitBytes, reading.resetsAt)
                runCatching { Notifier.limitReached(this, reading.resetsAt) }
                TunnelRuntime.blockedListeners.forEach { runCatching { it(blocked) } }
                stopSelf()
                return
            }
            if (attempt < MAX_STOP_ATTEMPTS) Thread.sleep(STOP_RETRY_DELAY_MILLIS)
        }
        Notifier.stopFailed(this)
    }

    companion object {
        private const val INITIAL_DELAY_SECONDS = 5L
        private const val MAX_STOP_ATTEMPTS = 3
        private const val STOP_RETRY_DELAY_MILLIS = 1000L

        fun start(context: Context) {
            ContextCompat.startForegroundService(context, Intent(context, LatteMonitorService::class.java))
        }

        fun stop(context: Context) {
            MonitorStore.settings = null
            context.stopService(Intent(context, LatteMonitorService::class.java))
        }
    }
}
