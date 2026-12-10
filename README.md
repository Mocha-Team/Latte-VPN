# Latte VPN

A WireGuard client for Windows and Android. Use Latte servers with a Mocha account, or import any standard WireGuard config and use it without an account.

Latte servers: sign in with a Mocha API key, pick a location, connect. Free accounts get 250GB per week, paid plans are unmetered. When the limit is hit the tunnel is cut and the app tells you.

My configs: import a `.conf` file from any provider or your own server. Those tunnels are never metered and never talk to Mocha.

## How it works

For Latte servers the app creates a WireGuard key pair on your device and registers only the public key with Mocha. The private key never leaves the device. Mocha assigns an address on the node you picked and returns the server details, and the app brings the tunnel up.

Imported configs are stored on the device only. Scripts in a config (`PostUp` and friends) are refused, and a config with more than one peer is not supported.

On desktop a small helper service does the network changes, so the app itself runs without admin rights. You approve the helper once. On Android the WireGuard tunnel library runs through the system VPN service, and a background service watches your usage so the limit is enforced even when the app is closed.

Nodes keep no logs of browsing, DNS or destinations. Only byte counts are stored.

## Releasing

In **Actions**, run **release app** on `master`, then pick `windows` or `android` and the version bump. It tags the next version, builds it and publishes the release. Windows stays marked as latest.

If a build fails after the tag was made, re-run the failed jobs of that build instead of running **release app** again.
