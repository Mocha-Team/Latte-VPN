package app.lattevpn.wireguard

import com.wireguard.config.BadConfigException
import com.wireguard.config.Config
import com.wireguard.config.InetAddresses
import com.wireguard.config.InetEndpoint
import com.wireguard.config.InetNetwork
import com.wireguard.config.Interface
import com.wireguard.config.ParseException
import com.wireguard.config.Peer
import com.wireguard.crypto.Key
import com.wireguard.crypto.KeyFormatException
import com.wireguard.crypto.KeyPair
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import java.net.Inet4Address
import java.net.InetAddress
import java.net.URI
import java.net.URISyntaxException
import java.net.URL

internal object ErrorCodes {
    const val INVALID_CONFIG = "invalid_config"
    const val VPN_PERMISSION_DENIED = "vpn_permission_denied"
    const val TUNNEL_FAILED = "tunnel_failed"
    const val NO_ACTIVITY = "no_activity"
}

internal class LatteException(code: String, message: String, cause: Throwable? = null) :
    CodedException(code, message, cause)

class TunnelConfigRecord : Record {
    @Field val privateKey: String = ""
    @Field val address: String = ""
    @Field val dns: List<String> = emptyList()
    @Field val mtu: Int = 0
    @Field val serverPublicKey: String = ""
    @Field val endpoint: String = ""
    @Field val allowedIps: List<String> = emptyList()
    @Field val keepalive: Int = 0
    @Field val presharedKey: String? = null
}

class MonitorConfigRecord : Record {
    @Field val baseUrl: String = ""
    @Field val apiKey: String = ""
    @Field val connectedIntervalSeconds: Int = 0
}

internal class MonitorSettings(val usageUrl: URL, val ipUrl: URL, val apiKey: String, val intervalSeconds: Long)

internal object ConfigValidation {
    private val controlCharacters = Regex("[\\u0000-\\u001f\\u007f]")
    private val base64Key = Regex("[A-Za-z0-9+/]{43}=")
    private val addressCharacters = Regex("[0-9a-fA-F:.]+")
    private val prefix = Regex("\\d{1,3}")
    private val endpointPattern = Regex("(?:\\[([0-9a-fA-F:]+)\\]|([A-Za-z0-9.-]+)):(\\d{1,5})")
    private val numericHost = Regex("[0-9.]+")
    private val apiKeyPattern = Regex("[\\u0021-\\u007e]{1,512}")
    private val loopbackHosts = setOf("localhost", "127.0.0.1", "[::1]")
    private const val MAX_LIST_SIZE = 64

    fun tunnel(record: TunnelConfigRecord): Config {
        try {
            val privateKey = key("privateKey", record.privateKey)
            val serverPublicKey = key("serverPublicKey", record.serverPublicKey)
            val presharedKey = record.presharedKey?.let { key("presharedKey", it) }
            val address = network("address", record.address)
            val endpoint = endpoint(record.endpoint)
            val dns = list("dns", record.dns).map { ip("dns", it) }
            val allowedIps = list("allowedIps", record.allowedIps).map { network("allowedIps", it) }
            if (record.mtu !in 576..9000) fail("mtu must be between 576 and 9000")
            if (record.keepalive !in 0..65535) fail("keepalive must be between 0 and 65535")
            val iface = Interface.Builder()
                .setKeyPair(KeyPair(privateKey))
                .addAddress(address)
                .addDnsServers(dns)
                .setMtu(record.mtu)
                .build()
            val peerBuilder = Peer.Builder()
                .setPublicKey(serverPublicKey)
                .setEndpoint(endpoint)
                .addAllowedIps(allowedIps)
                .setPersistentKeepalive(record.keepalive)
            presharedKey?.let { peerBuilder.setPreSharedKey(it) }
            val peer = peerBuilder.build()
            return Config.Builder().setInterface(iface).addPeer(peer).build()
        } catch (e: LatteException) {
            throw e
        } catch (e: BadConfigException) {
            fail("config rejected")
        } catch (e: RuntimeException) {
            fail("config rejected")
        }
    }

    fun monitor(record: MonitorConfigRecord): MonitorSettings {
        clean("baseUrl", record.baseUrl)
        val uri = try {
            URI(record.baseUrl)
        } catch (e: URISyntaxException) {
            fail("baseUrl is invalid")
        }
        val host = uri.host ?: fail("baseUrl is invalid")
        val https = uri.scheme == "https"
        val loopbackHttp = uri.scheme == "http" && host in loopbackHosts
        if (!https && !loopbackHttp) fail("baseUrl must be https")
        if (uri.rawUserInfo != null || uri.rawQuery != null || uri.rawFragment != null) fail("baseUrl is invalid")
        if (!uri.rawPath.isNullOrEmpty() && uri.rawPath != "/") fail("baseUrl must not have a path")
        if (!apiKeyPattern.matches(record.apiKey)) fail("apiKey is invalid")
        if (record.connectedIntervalSeconds !in 5..3600) fail("connectedIntervalSeconds must be between 5 and 3600")
        return MonitorSettings(
            usageUrl = URL("${uri.scheme}://${uri.rawAuthority}/api/vpn/usage"),
            ipUrl = URL("${uri.scheme}://${uri.rawAuthority}/api/vpn/ip"),
            apiKey = record.apiKey,
            intervalSeconds = record.connectedIntervalSeconds.toLong(),
        )
    }

    private fun fail(message: String): Nothing = throw LatteException(ErrorCodes.INVALID_CONFIG, message)

    private fun clean(name: String, value: String) {
        if (controlCharacters.containsMatchIn(value)) fail("$name is invalid")
    }

    private fun key(name: String, value: String): Key {
        clean(name, value)
        if (!base64Key.matches(value)) fail("$name is invalid")
        try {
            return Key.fromBase64(value)
        } catch (e: KeyFormatException) {
            fail("$name is invalid")
        }
    }

    private fun list(name: String, values: List<String>): List<String> {
        if (values.isEmpty() || values.size > MAX_LIST_SIZE) fail("$name must have between 1 and $MAX_LIST_SIZE entries")
        values.forEach { clean(name, it) }
        return values
    }

    private fun ip(name: String, value: String): InetAddress {
        if (!addressCharacters.matches(value)) fail("$name has an invalid entry")
        try {
            return InetAddresses.parse(value)
        } catch (e: ParseException) {
            fail("$name has an invalid entry")
        }
    }

    private fun network(name: String, value: String): InetNetwork {
        clean(name, value)
        val slash = value.lastIndexOf('/')
        if (slash <= 0 || !prefix.matches(value.substring(slash + 1))) fail("$name has an invalid entry")
        if (!addressCharacters.matches(value.substring(0, slash))) fail("$name has an invalid entry")
        try {
            return InetNetwork.parse(value)
        } catch (e: ParseException) {
            fail("$name has an invalid entry")
        }
    }

    private fun endpoint(value: String): InetEndpoint {
        clean("endpoint", value)
        val match = endpointPattern.matchEntire(value) ?: fail("endpoint is invalid")
        val port = match.groupValues[3].toInt()
        if (port !in 1..65535) fail("endpoint port is invalid")
        val bracketed = match.groups[1]?.value
        if (bracketed != null) {
            ip("endpoint", bracketed)
        } else {
            val host = match.groupValues[2]
            if (numericHost.matches(host)) {
                if (ip("endpoint", host) !is Inet4Address) fail("endpoint is invalid")
            } else if (!InetAddresses.isHostname(host) || !host.trimEnd('.').substringAfterLast('.').first().isLetter()) {
                fail("endpoint is invalid")
            }
        }
        try {
            return InetEndpoint.parse(value)
        } catch (e: ParseException) {
            fail("endpoint is invalid")
        }
    }
}
