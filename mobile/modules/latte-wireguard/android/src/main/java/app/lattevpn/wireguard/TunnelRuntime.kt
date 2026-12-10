package app.lattevpn.wireguard

import android.content.Context
import com.wireguard.android.backend.BackendException
import com.wireguard.android.backend.GoBackend
import com.wireguard.android.backend.Tunnel
import com.wireguard.config.Config
import java.util.concurrent.Callable
import java.util.concurrent.CopyOnWriteArraySet
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.asCoroutineDispatcher

internal class BlockedUsage(val usedBytes: Long, val limitBytes: Long?, val resetsAt: String)

internal object MonitorStore {
    @Volatile
    var settings: MonitorSettings? = null
}

internal object TunnelRuntime {
    private const val TUNNEL_NAME = "latte"
    private const val STOP_TIMEOUT_SECONDS = 20L
    private const val DOWN_WAIT_SECONDS = 5L
    private const val POLL_MILLIS = 50L
    private const val SETTLE_MILLIS = 400L
    private const val VERIFY_MILLIS = 1000L
    private const val UP_ATTEMPTS = 2

    private val executor: ExecutorService = Executors.newSingleThreadExecutor { runnable ->
        Thread(runnable, "latte-tunnel").apply { isDaemon = true }
    }
    private val tunnel = LatteTunnel()
    private var goBackend: GoBackend? = null

    @Volatile
    private var applicationContext: Context? = null

    val dispatcher: CoroutineDispatcher = executor.asCoroutineDispatcher()
    val statusListeners = CopyOnWriteArraySet<(Boolean) -> Unit>()
    val blockedListeners = CopyOnWriteArraySet<(BlockedUsage) -> Unit>()

    @Synchronized
    private fun backend(context: Context): GoBackend {
        val app = context.applicationContext
        applicationContext = app
        goBackend?.let { return it }
        try {
            return GoBackend(app).also { goBackend = it }
        } catch (e: Throwable) {
            throw LatteException(ErrorCodes.TUNNEL_FAILED, "native wireguard library failed to load", e)
        }
    }

    private fun awaitDown(backend: GoBackend) {
        val deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(DOWN_WAIT_SECONDS)
        while (backend.getState(tunnel) != Tunnel.State.DOWN && System.nanoTime() < deadline) {
            Thread.sleep(POLL_MILLIS)
        }
    }

    private fun cycleUp(backend: GoBackend, config: Config): Boolean {
        backend.setState(tunnel, Tunnel.State.DOWN, null)
        awaitDown(backend)
        Thread.sleep(SETTLE_MILLIS)
        backend.setState(tunnel, Tunnel.State.UP, config)
        Thread.sleep(VERIFY_MILLIS)
        return backend.getState(tunnel) == Tunnel.State.UP
    }

    private fun bringUp(backend: GoBackend, config: Config) {
        var failure: Exception? = null
        repeat(UP_ATTEMPTS) {
            try {
                if (cycleUp(backend, config)) return
            } catch (e: BackendException) {
                if (e.reason == BackendException.Reason.VPN_NOT_AUTHORIZED) {
                    throw LatteException(ErrorCodes.VPN_PERMISSION_DENIED, "vpn permission was not granted", e)
                }
                failure = e
            } catch (e: InterruptedException) {
                throw e
            } catch (e: Exception) {
                failure = e
            }
        }
        throw LatteException(ErrorCodes.TUNNEL_FAILED, "tunnel failed to come up", failure)
    }

    fun isUp(context: Context): Boolean = backend(context).getState(tunnel) == Tunnel.State.UP

    fun up(context: Context, config: Config, monitor: MonitorSettings?) {
        val backend = backend(context)
        LatteMonitorService.stop(context)
        bringUp(backend, config)
        if (monitor == null) return
        MonitorStore.settings = monitor
        try {
            LatteMonitorService.start(context)
        } catch (e: RuntimeException) {
            runCatching { backend.setState(tunnel, Tunnel.State.DOWN, null) }
            MonitorStore.settings = null
            throw LatteException(ErrorCodes.TUNNEL_FAILED, "monitor service could not start", e)
        }
    }

    fun down(context: Context) {
        val backend = backend(context)
        try {
            backend.setState(tunnel, Tunnel.State.DOWN, null)
        } catch (e: Exception) {
            throw LatteException(ErrorCodes.TUNNEL_FAILED, "tunnel could not be stopped", e)
        }
        LatteMonitorService.stop(context)
    }

    fun downFromMonitor(context: Context): Boolean = try {
        executor.submit(Callable { down(context) }).get(STOP_TIMEOUT_SECONDS, TimeUnit.SECONDS)
        true
    } catch (e: Exception) {
        false
    }

    private class LatteTunnel : Tunnel {
        override fun getName(): String = TUNNEL_NAME

        override fun onStateChange(newState: Tunnel.State) {
            val connected = newState == Tunnel.State.UP
            if (!connected) applicationContext?.let { LatteMonitorService.stop(it) }
            statusListeners.forEach { runCatching { it(connected) } }
        }
    }
}
