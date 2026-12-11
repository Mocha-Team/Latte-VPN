package app.lattevpn.wireguard

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.VpnService
import com.wireguard.crypto.KeyPair
import expo.modules.kotlin.activityresult.AppContextActivityResultContract
import expo.modules.kotlin.activityresult.AppContextActivityResultLauncher
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.Serializable
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

internal object VpnPermissionRequest : Serializable

internal class VpnPermissionContract : AppContextActivityResultContract<VpnPermissionRequest, Boolean> {
    override fun createIntent(context: Context, input: VpnPermissionRequest): Intent =
        VpnService.prepare(context) ?: throw LatteException(ErrorCodes.TUNNEL_FAILED, "vpn permission is already granted")

    override fun parseResult(input: VpnPermissionRequest, resultCode: Int, intent: Intent?): Boolean =
        resultCode == Activity.RESULT_OK
}

class LatteWireguardModule : Module() {
    private lateinit var permissionLauncher: AppContextActivityResultLauncher<VpnPermissionRequest, Boolean>

    private val statusListener: (Boolean) -> Unit = { connected ->
        runCatching { sendEvent("status", mapOf<String, Any?>("connected" to connected)) }
    }

    private val blockedListener: (BlockedUsage) -> Unit = { usage ->
        runCatching {
            sendEvent(
                "blocked",
                mapOf<String, Any?>(
                    "usedBytes" to usage.usedBytes.toDouble(),
                    "limitBytes" to usage.limitBytes?.toDouble(),
                    "resetsAt" to usage.resetsAt,
                ),
            )
        }
    }

    private fun applicationContext(): Context =
        appContext.reactContext?.applicationContext
            ?: throw LatteException(ErrorCodes.TUNNEL_FAILED, "application context is unavailable")

    override fun definition() = ModuleDefinition {
        Name("LatteWireguard")

        Events("status", "blocked")

        OnCreate {
            TunnelRuntime.statusListeners.add(statusListener)
            TunnelRuntime.blockedListeners.add(blockedListener)
            runCatching { Notifier.ensureChannels(applicationContext()) }
        }

        OnDestroy {
            TunnelRuntime.statusListeners.remove(statusListener)
            TunnelRuntime.blockedListeners.remove(blockedListener)
        }

        RegisterActivityContracts {
            permissionLauncher = registerForActivityResult(VpnPermissionContract())
        }

        AsyncFunction("generateKeyPair") {
            val keyPair = KeyPair()
            mapOf(
                "privateKey" to keyPair.privateKey.toBase64(),
                "publicKey" to keyPair.publicKey.toBase64(),
            )
        }

        AsyncFunction("prepareNotifications") {
            Notifier.ensureChannels(applicationContext())
        }

        AsyncFunction("publicIp") Coroutine { monitor: MonitorConfigRecord ->
            val settings = ConfigValidation.monitor(monitor)
            withContext(Dispatchers.IO) { PublicIpClient.fetch(settings) }
        }

        AsyncFunction("requestPermission") Coroutine { ->
            val context = applicationContext()
            Notifier.ensureChannels(context)
            if (VpnService.prepare(context) == null) return@Coroutine true
            if (appContext.currentActivity == null) {
                throw LatteException(ErrorCodes.NO_ACTIVITY, "no foreground activity to ask for vpn permission")
            }
            permissionLauncher.launch(VpnPermissionRequest)
        }

        AsyncFunction("up") Coroutine { config: TunnelConfigRecord, monitor: MonitorConfigRecord? ->
            val context = applicationContext()
            val wireguardConfig = ConfigValidation.tunnel(config)
            val monitorSettings = monitor?.let { ConfigValidation.monitor(it) }
            withContext(TunnelRuntime.dispatcher) {
                TunnelRuntime.up(context, wireguardConfig, monitorSettings)
            }
        }

        AsyncFunction("down") Coroutine { ->
            val context = applicationContext()
            withContext(TunnelRuntime.dispatcher) {
                TunnelRuntime.down(context)
            }
        }

        AsyncFunction("status") Coroutine { ->
            val context = applicationContext()
            val connected = withContext(TunnelRuntime.dispatcher) { TunnelRuntime.isUp(context) }
            mapOf("connected" to connected)
        }
    }
}
