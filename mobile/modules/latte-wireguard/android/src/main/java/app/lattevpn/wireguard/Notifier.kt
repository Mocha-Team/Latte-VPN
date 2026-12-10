package app.lattevpn.wireguard

import android.annotation.SuppressLint
import android.app.Notification
import android.app.PendingIntent
import android.content.Context
import androidx.core.app.NotificationChannelCompat
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import java.util.Locale

internal object Notifier {
    const val STATUS_NOTIFICATION_ID = 1
    private const val ALERT_NOTIFICATION_ID = 2
    private const val STATUS_CHANNEL = "vpn_status"
    private const val ALERT_CHANNEL = "vpn_alerts"

    fun ensureChannels(context: Context) {
        val manager = NotificationManagerCompat.from(context)
        manager.createNotificationChannel(
            NotificationChannelCompat.Builder(STATUS_CHANNEL, NotificationManagerCompat.IMPORTANCE_LOW)
                .setName("VPN status")
                .build()
        )
        manager.createNotificationChannel(
            NotificationChannelCompat.Builder(ALERT_CHANNEL, NotificationManagerCompat.IMPORTANCE_HIGH)
                .setName("VPN alerts")
                .build()
        )
    }

    fun connected(context: Context): Notification = status(context, null)

    fun signInStatus(context: Context) {
        post(context, STATUS_NOTIFICATION_ID, status(context, "Sign in again to keep the weekly limit enforced"))
    }

    private fun status(context: Context, text: String?): Notification =
        builder(context, STATUS_CHANNEL)
            .setContentTitle("Latte VPN connected")
            .setContentText(text)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .build()

    fun limitReached(context: Context, resetsAt: String) {
        val reset = formatReset(resetsAt)
        val text = if (reset != null) "The VPN was turned off. Your data resets $reset." else "The VPN was turned off."
        alert(context, "Weekly data limit reached", text)
    }

    fun stopFailed(context: Context) {
        alert(context, "Latte VPN limit reached", "The VPN could not be stopped automatically. Open the app to disconnect.")
    }

    fun signInRequired(context: Context) {
        alert(context, "Latte VPN usage check stopped", "Sign in again to keep your data limit enforced.")
    }

    private fun alert(context: Context, title: String, text: String) {
        val notification = builder(context, ALERT_CHANNEL)
            .setContentTitle(title)
            .setContentText(text)
            .setStyle(NotificationCompat.BigTextStyle().bigText(text))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_STATUS)
            .setAutoCancel(true)
            .build()
        post(context, ALERT_NOTIFICATION_ID, notification)
    }

    @SuppressLint("MissingPermission")
    private fun post(context: Context, id: Int, notification: Notification) {
        try {
            NotificationManagerCompat.from(context).notify(id, notification)
        } catch (e: SecurityException) {
            return
        }
    }

    private fun builder(context: Context, channel: String): NotificationCompat.Builder =
        NotificationCompat.Builder(context, channel)
            .setSmallIcon(R.drawable.ic_latte_vpn)
            .setContentIntent(openApp(context))

    private fun openApp(context: Context): PendingIntent? {
        val launch = context.packageManager.getLaunchIntentForPackage(context.packageName) ?: return null
        return PendingIntent.getActivity(context, 0, launch, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }

    private fun formatReset(resetsAt: String): String? = try {
        DateTimeFormatter.ofLocalizedDateTime(FormatStyle.MEDIUM, FormatStyle.SHORT)
            .withLocale(Locale.getDefault())
            .withZone(ZoneId.systemDefault())
            .format(Instant.parse(resetsAt))
    } catch (e: Exception) {
        null
    }
}
