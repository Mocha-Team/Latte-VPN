package app.lattevpn.wireguard

import java.net.Inet4Address
import java.net.InetAddress
import java.util.concurrent.TimeUnit
import okhttp3.ConnectionPool
import okhttp3.Dns
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject

internal object PublicIpClient {
    private const val TIMEOUT_SECONDS = 15L
    private const val MAX_BODY_BYTES = 64L * 1024

    private val ipv4Only = object : Dns {
        override fun lookup(hostname: String): List<InetAddress> = Dns.SYSTEM.lookup(hostname).filterIsInstance<Inet4Address>()
    }

    private val client by lazy {
        OkHttpClient.Builder()
            .dns(ipv4Only)
            .connectionPool(ConnectionPool(0, 1, TimeUnit.SECONDS))
            .callTimeout(TIMEOUT_SECONDS, TimeUnit.SECONDS)
            .followRedirects(false)
            .build()
    }

    fun fetch(settings: MonitorSettings): String? = try {
        val request = Request.Builder()
            .url(settings.ipUrl)
            .header("Authorization", "Bearer ${settings.apiKey}")
            .header("Accept", "application/json")
            .build()
        client.newCall(request).execute().use { response ->
            if (!response.isSuccessful) return@use null
            val json = JSONObject(response.peekBody(MAX_BODY_BYTES).string())
            if (json.isNull("ip")) null else json.getString("ip")
        }
    } catch (e: Exception) {
        null
    }
}
