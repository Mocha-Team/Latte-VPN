package app.lattevpn.wireguard

import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.InputStream
import java.net.HttpURLConnection
import org.json.JSONObject

internal sealed interface UsageResult {
    object Unavailable : UsageResult
    object Unauthorized : UsageResult
    class Reading(val usedBytes: Long, val limitBytes: Long?, val resetsAt: String, val blocked: Boolean) : UsageResult
}

internal object UsageClient {
    private const val TIMEOUT_MILLIS = 15_000
    private const val MAX_BODY_BYTES = 1024 * 1024

    fun fetch(settings: MonitorSettings): UsageResult {
        var connection: HttpURLConnection? = null
        return try {
            connection = (settings.usageUrl.openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = TIMEOUT_MILLIS
                readTimeout = TIMEOUT_MILLIS
                instanceFollowRedirects = false
                useCaches = false
                setRequestProperty("Authorization", "Bearer ${settings.apiKey}")
                setRequestProperty("Accept", "application/json")
            }
            when (connection.responseCode) {
                HttpURLConnection.HTTP_OK -> parse(readBounded(connection.inputStream))
                HttpURLConnection.HTTP_UNAUTHORIZED -> UsageResult.Unauthorized
                else -> UsageResult.Unavailable
            }
        } catch (e: Exception) {
            UsageResult.Unavailable
        } finally {
            connection?.disconnect()
        }
    }

    private fun readBounded(stream: InputStream): String {
        val output = ByteArrayOutputStream()
        val chunk = ByteArray(8192)
        stream.use { input ->
            while (true) {
                val read = input.read(chunk)
                if (read < 0) break
                if (output.size() + read > MAX_BODY_BYTES) throw IOException("response too large")
                output.write(chunk, 0, read)
            }
        }
        return output.toString("UTF-8")
    }

    private fun parse(body: String): UsageResult {
        val json = JSONObject(body)
        return UsageResult.Reading(
            usedBytes = json.getLong("usedBytes"),
            limitBytes = if (json.isNull("limitBytes")) null else json.getLong("limitBytes"),
            resetsAt = json.getString("resetsAt"),
            blocked = json.getBoolean("blocked"),
        )
    }
}
