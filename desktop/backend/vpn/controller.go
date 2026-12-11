package vpn

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"slices"
	"strings"
	"sync"
	"time"

	"latte-vpn/backend/api"
	"latte-vpn/backend/config"
	"latte-vpn/backend/keys"
	"latte-vpn/backend/tunnel"
	"latte-vpn/backend/usage"

	"golang.zx2c4.com/wireguard/wgctrl/wgtypes"
)

const (
	connectedPollInterval = 30 * time.Second
	idlePollInterval      = 5 * time.Minute
	callTimeout           = 60 * time.Second
	cleanupTimeout        = 5 * time.Second
	maxDeviceNameLength   = 64
	nameSuffixLength      = 5
	downAttempts          = 3
	autoConnectAttempts   = 12
	maxAutoConnectBackoff = 30
)

var permanentCodes = []string{CodeNotSignedIn, CodeUnauthorized, CodeHelperMissing, CodeHelperOutdated, CodeBlocked, CodeInvalidConfig, CodeProfileNotFound}

type Deps struct {
	NewAPI          func(baseURL string, key func() string) (API, error)
	Tunnel          tunnel.Manager
	Secrets         Secrets
	Settings        Settings
	Profiles        ProfileStore
	Emitter         Emitter
	HelperInstalled func() bool
	HelperCurrent   func() (bool, error)
	InstallHelper   func() error
	Notify          func(title, body string)
	Hostname        func() (string, error)
	Platform        string
}

type identity struct {
	private string
	public  string
	fresh   bool
}

type Controller struct {
	deps       Deps
	watcher    *usage.Watcher
	tasks      sync.WaitGroup
	retryDelay time.Duration
	ctx        context.Context
	cancel     context.CancelFunc

	op sync.Mutex

	mu          sync.Mutex
	closing     bool
	key         string
	client      API
	connected   bool
	connecting  bool
	installing  bool
	locationID  string
	source      string
	profileID   string
	helperError string
	userActed   bool
}

func New(deps Deps) *Controller {
	c := &Controller{deps: deps, retryDelay: time.Second}
	c.ctx, c.cancel = context.WithCancel(context.Background())
	if key, err := deps.Secrets.LoadKey(); err == nil {
		c.key = strings.TrimSpace(key)
	}
	if cfg, err := deps.Settings.Load(); err == nil {
		c.locationID = cfg.LocationID
	}
	c.watcher = usage.NewWatcher(c.fetchUsage, c.handleBlocked, c.handleUpdate)
	return c
}

func (c *Controller) goTracked(task func()) {
	c.mu.Lock()
	if c.closing {
		c.mu.Unlock()
		return
	}
	c.tasks.Add(1)
	c.mu.Unlock()
	go func() {
		defer c.tasks.Done()
		task()
	}()
}

func (c *Controller) Startup() {
	if c.signedIn() {
		c.watcher.Start(c.pollInterval)
	}
	c.goTracked(func() {
		c.dropStaleTunnel()
		c.autoConnect()
	})
}

func (c *Controller) dropStaleTunnel() {
	c.op.Lock()
	defer c.op.Unlock()
	if state, err := c.deps.Tunnel.Status(); err == nil && state.Connected {
		_ = c.deps.Tunnel.Down()
	}
	c.emitStatus()
}

func (c *Controller) autoConnect() {
	delay := 3 * c.retryDelay
	for attempt := 1; ; attempt++ {
		err := c.tryAutoConnect()
		if err == nil {
			return
		}
		if attempt == autoConnectAttempts || permanent(err) {
			c.ReportError(err)
			c.deps.Notify("Latte VPN", "Could not connect on startup. Your traffic is not protected.")
			return
		}
		select {
		case <-c.ctx.Done():
			return
		case <-time.After(delay):
		}
		delay = min(2*delay, maxAutoConnectBackoff*c.retryDelay)
	}
}

func permanent(err error) bool {
	var own *Error
	return errors.As(err, &own) && slices.Contains(permanentCodes, own.Code)
}

func (c *Controller) tryAutoConnect() error {
	c.op.Lock()
	defer c.op.Unlock()
	c.mu.Lock()
	cancelled := c.closing || c.userActed
	c.mu.Unlock()
	cfg, err := c.deps.Settings.Load()
	if cancelled || err != nil || !cfg.AutoConnect {
		return nil
	}
	var connect func(string) error
	target := cfg.ProfileID
	switch {
	case target != "":
		connect = c.connectProfileLocked
	case cfg.LocationID != "" && c.signedIn():
		connect, target = c.connectLocked, cfg.LocationID
	default:
		return nil
	}
	c.update(func() { c.connecting = true })
	defer c.update(func() { c.connecting = false })
	return connect(target)
}

func (c *Controller) markUserActed() {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.userActed = true
}

func (c *Controller) Shutdown() {
	c.mu.Lock()
	c.closing = true
	c.mu.Unlock()
	c.cancel()
	c.watcher.Stop()
	c.tasks.Wait()
	c.op.Lock()
	defer c.op.Unlock()
	_ = c.deps.Tunnel.Down()
}

func (c *Controller) ReportError(err error) {
	var own *Error
	if !errors.As(err, &own) {
		own = newError("error", err.Error())
	}
	c.deps.Emitter.Emit("vpn:error", ErrorEvent{Code: own.Code, Message: own.Message})
}

func (c *Controller) ReportCrash(report api.CrashReport) {
	if !c.signedIn() {
		return
	}
	client, err := c.api()
	if err != nil {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_ = client.ReportCrash(ctx, report)
}

func (c *Controller) signedIn() bool {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.key != ""
}

func (c *Controller) currentKey() string {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.key
}

func (c *Controller) isConnected() bool {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.connected
}

func (c *Controller) isAccountConnected() bool {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.connected && c.source == sourceAccount
}

func (c *Controller) pollInterval() time.Duration {
	if c.isConnected() {
		return connectedPollInterval
	}
	return idlePollInterval
}

func (c *Controller) api() (API, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.key == "" {
		return nil, newError(CodeNotSignedIn, "Sign in with your API key first.")
	}
	if c.client != nil {
		return c.client, nil
	}
	cfg, _ := c.deps.Settings.Load()
	client, err := c.deps.NewAPI(cfg.BaseURL, c.currentKey)
	if err != nil {
		return nil, newError(CodeNetwork, err.Error())
	}
	c.client = client
	return client, nil
}

func (c *Controller) Status() Status {
	c.mu.Lock()
	status := Status{
		Connected:   c.connected,
		Connecting:  c.connecting,
		LocationID:  c.locationID,
		SignedIn:    c.key != "",
		HelperError: c.helperError,
	}
	if c.connected {
		status.Kind = c.source
		status.ProfileID = c.profileID
		if c.source == sourceProfile {
			status.LocationID = ""
		}
	}
	c.mu.Unlock()
	status.HelperInstalled = c.deps.HelperInstalled()
	if status.HelperInstalled {
		outdated, err := c.helperOutdated()
		status.HelperOutdated = outdated
		if err != nil && status.HelperError == "" {
			status.HelperError = err.Error()
		}
	}
	return status
}

func (c *Controller) helperOutdated() (bool, error) {
	current, err := c.deps.HelperCurrent()
	return err == nil && !current, err
}

func (c *Controller) emitStatus() {
	c.deps.Emitter.Emit("vpn:status", c.Status())
}

func (c *Controller) update(change func()) {
	c.mu.Lock()
	change()
	c.mu.Unlock()
	c.emitStatus()
}

func (c *Controller) callContext(timeout time.Duration) (context.Context, context.CancelFunc) {
	return context.WithTimeout(c.ctx, timeout)
}

func (c *Controller) fetchUsage(ctx context.Context) (api.Usage, error) {
	client, err := c.api()
	if err != nil {
		return api.Usage{}, err
	}
	failedKey := c.currentKey()
	u, err := client.Usage(ctx)
	var apiErr *api.Error
	if errors.As(err, &apiErr) && apiErr.Status == 401 {
		c.goTracked(func() { c.expireSession(failedKey) })
	}
	return u, err
}

func (c *Controller) handleUpdate(u api.Usage) {
	c.deps.Emitter.Emit("vpn:usage", usageInfo(u))
}

func (c *Controller) handleBlocked(u api.Usage) {
	if !c.isAccountConnected() {
		return
	}
	c.goTracked(func() {
		c.op.Lock()
		if !c.isAccountConnected() {
			c.op.Unlock()
			return
		}
		err := c.downWithRetry()
		c.op.Unlock()
		disconnected := err == nil
		if !disconnected {
			c.watcher.Rearm()
			c.ReportError(newError(CodeDisconnect, "The VPN could not be stopped after reaching the weekly limit. Disconnect it manually."))
		}
		c.deps.Emitter.Emit("vpn:blocked", BlockedEvent{UsageInfo: usageInfo(u), Disconnected: disconnected})
		if disconnected {
			body := "Weekly data limit reached. The VPN was disconnected. Resets " + u.ResetsAt.Local().Format("Jan 2, 15:04") + "."
			go c.deps.Notify("Latte VPN", body)
		}
	})
}

func (c *Controller) downWithRetry() error {
	var err error
	for attempt := range downAttempts {
		if attempt > 0 {
			time.Sleep(c.retryDelay)
		}
		if err = c.downLocked(); err == nil {
			return nil
		}
	}
	return err
}

func (c *Controller) expireSession(failedKey string) {
	c.op.Lock()
	defer c.op.Unlock()
	if failedKey == "" || c.currentKey() != failedKey {
		return
	}
	if err := c.downAccountLocked(); err != nil {
		c.ReportError(err)
		return
	}
	c.watcher.Stop()
	_ = c.deps.Secrets.ClearKey()
	c.clearDeviceState()
	c.update(func() {
		c.key = ""
		c.client = nil
	})
}

func (c *Controller) downLocked() error {
	err := c.deps.Tunnel.Down()
	if err != nil {
		if c.isConnected() {
			return newError(CodeDisconnect, "Could not disconnect: "+err.Error())
		}
		return nil
	}
	if c.isConnected() {
		c.update(c.markDisconnected)
	}
	return nil
}

func (c *Controller) markDisconnected() {
	c.connected = false
	c.source = ""
	c.profileID = ""
}

func (c *Controller) downAccountLocked() error {
	c.mu.Lock()
	profileUp := c.connected && c.source == sourceProfile
	c.mu.Unlock()
	if profileUp {
		return nil
	}
	return c.downLocked()
}

func (c *Controller) clearDeviceState() {
	_ = c.deps.Secrets.ClearPrivateKey()
	cfg, err := c.deps.Settings.Load()
	if err != nil {
		return
	}
	cfg.DeviceID, cfg.DeviceName, cfg.LocationID = "", "", ""
	_ = c.deps.Settings.Save(cfg)
	c.mu.Lock()
	c.locationID = ""
	c.mu.Unlock()
}

func (c *Controller) deleteStoredDevice() {
	cfg, err := c.deps.Settings.Load()
	if err != nil || cfg.DeviceID == "" {
		return
	}
	client, err := c.api()
	if err != nil {
		return
	}
	ctx, cancel := c.callContext(cleanupTimeout)
	defer cancel()
	_ = client.DeleteDevice(ctx, cfg.DeviceID)
}

func (c *Controller) restartWatcher() {
	c.watcher.Stop()
	if c.signedIn() {
		c.watcher.Start(c.pollInterval)
	}
}

func (c *Controller) SignIn(apiKey string) error {
	apiKey = strings.TrimSpace(apiKey)
	if apiKey == "" {
		return newError(CodeUnauthorized, "Enter your API key.")
	}
	c.op.Lock()
	defer c.op.Unlock()
	cfg, _ := c.deps.Settings.Load()
	candidate, err := c.deps.NewAPI(cfg.BaseURL, func() string { return apiKey })
	if err != nil {
		return newError(CodeNetwork, err.Error())
	}
	ctx, cancel := c.callContext(callTimeout)
	defer cancel()
	if _, err := candidate.Usage(ctx); err != nil {
		return mapError(err)
	}
	if previous := c.currentKey(); previous != "" && previous != apiKey {
		if err := c.downAccountLocked(); err != nil {
			return err
		}
		c.deleteStoredDevice()
		c.clearDeviceState()
	}
	if err := c.deps.Secrets.SaveKey(apiKey); err != nil {
		return newError(CodeStorage, err.Error())
	}
	c.update(func() {
		c.key = apiKey
		c.client = nil
	})
	c.restartWatcher()
	return nil
}

func (c *Controller) SignOut() error {
	c.markUserActed()
	c.op.Lock()
	defer c.op.Unlock()
	if err := c.downAccountLocked(); err != nil {
		return err
	}
	c.watcher.Stop()
	c.deleteStoredDevice()
	_ = c.deps.Secrets.ClearKey()
	c.clearDeviceState()
	c.update(func() {
		c.key = ""
		c.client = nil
		c.locationID = ""
	})
	return nil
}

func (c *Controller) Locations() ([]api.Location, error) {
	client, err := c.api()
	if err != nil {
		return nil, err
	}
	ctx, cancel := c.callContext(callTimeout)
	defer cancel()
	locations, err := client.Locations(ctx)
	if err != nil {
		return nil, mapError(err)
	}
	return locations, nil
}

func (c *Controller) Ping() (int, error) {
	client, err := c.api()
	if err != nil {
		return 0, err
	}
	ctx, cancel := c.callContext(callTimeout)
	defer cancel()
	rtt, err := client.Ping(ctx)
	if err != nil {
		return 0, mapError(err)
	}
	return max(1, int(rtt.Milliseconds())), nil
}

func (c *Controller) PublicIP() (string, error) {
	client, err := c.api()
	if err != nil {
		return "", err
	}
	ctx, cancel := c.callContext(callTimeout)
	defer cancel()
	ip, err := client.PublicIP(ctx)
	if err != nil {
		return "", mapError(err)
	}
	return ip, nil
}

func (c *Controller) Usage() (UsageInfo, error) {
	client, err := c.api()
	if err != nil {
		return UsageInfo{}, err
	}
	ctx, cancel := c.callContext(callTimeout)
	defer cancel()
	u, err := client.Usage(ctx)
	if err != nil {
		return UsageInfo{}, mapError(err)
	}
	return usageInfo(u), nil
}

func (c *Controller) Disconnect() error {
	c.markUserActed()
	c.op.Lock()
	defer c.op.Unlock()
	return c.downLocked()
}

func (c *Controller) Connect(nodeID string) error {
	c.markUserActed()
	c.op.Lock()
	defer c.op.Unlock()
	c.update(func() { c.connecting = true })
	err := c.connectLocked(nodeID)
	c.update(func() { c.connecting = false })
	return err
}

func (c *Controller) connectLocked(nodeID string) error {
	if nodeID == "" {
		return newError(CodeInvalidNode, "Choose a location.")
	}
	client, err := c.api()
	if err != nil {
		return err
	}
	if err := c.checkHelper(); err != nil {
		return err
	}
	ctx, cancel := c.callContext(callTimeout)
	defer cancel()
	current, err := client.Usage(ctx)
	if err != nil {
		return mapError(err)
	}
	if current.Blocked {
		return blockedError(current)
	}
	cfg, err := c.deps.Settings.Load()
	if err != nil {
		return newError(CodeStorage, err.Error())
	}
	if err := c.establish(ctx, client, cfg, nodeID); err != nil {
		c.failConnect()
		return err
	}
	c.update(func() {
		c.connected = true
		c.source = sourceAccount
		c.profileID = ""
		c.locationID = nodeID
	})
	c.restartWatcher()
	return nil
}

func (c *Controller) checkHelper() error {
	if !c.deps.HelperInstalled() {
		return newError(CodeHelperMissing, "The Latte VPN helper is not installed.")
	}
	if outdated, _ := c.helperOutdated(); outdated {
		return newError(CodeHelperOutdated, "Update the VPN service to continue.")
	}
	return nil
}

func (c *Controller) failConnect() {
	_ = c.deps.Tunnel.Down()
	c.update(c.markDisconnected)
}

func (c *Controller) establish(ctx context.Context, client API, cfg config.Store, nodeID string) error {
	id, err := c.deviceKeys()
	if err != nil {
		return err
	}
	if id.fresh && cfg.DeviceID != "" {
		_ = client.DeleteDevice(ctx, cfg.DeviceID)
		cfg.DeviceID = ""
	}
	device, deviceConfig, name, err := c.attach(ctx, client, cfg.DeviceID, nodeID, c.deviceName(), &id)
	if err != nil {
		return err
	}
	cfg.DeviceID, cfg.DeviceName = device.ID, name
	if err := c.deps.Settings.Save(cfg); err != nil {
		return newError(CodeStorage, err.Error())
	}
	if err := c.bringUp(tunnel.Config{
		PrivateKey:      id.private,
		Address:         deviceConfig.Address,
		DNS:             deviceConfig.DNS,
		MTU:             deviceConfig.MTU,
		ServerPublicKey: deviceConfig.ServerPublicKey,
		Endpoint:        deviceConfig.Endpoint,
		AllowedIPs:      deviceConfig.AllowedIPs,
		Keepalive:       deviceConfig.Keepalive,
	}); err != nil {
		return err
	}
	cfg.LocationID, cfg.ProfileID = nodeID, ""
	_ = c.deps.Settings.Save(cfg)
	return nil
}

func (c *Controller) bringUp(cfg tunnel.Config) error {
	prefs, err := c.deps.Settings.Load()
	if err != nil {
		return newError(CodeStorage, err.Error())
	}
	if dns := routedDNS(prefs.CustomDNS, cfg.Address, cfg.AllowedIPs); len(dns) > 0 {
		cfg.DNS = dns
	}
	cfg.KillSwitch = prefs.KillSwitch
	if err := c.deps.Tunnel.Up(cfg); err != nil {
		return newError(CodeTunnelFailed, err.Error())
	}
	return nil
}

func (c *Controller) deviceKeys() (identity, error) {
	if stored, err := c.deps.Secrets.LoadPrivateKey(); err == nil {
		if parsed, err := wgtypes.ParseKey(stored); err == nil {
			return identity{private: stored, public: parsed.PublicKey().String()}, nil
		}
	}
	return c.newIdentity()
}

func (c *Controller) newIdentity() (identity, error) {
	private, public, err := keys.Generate()
	if err != nil {
		return identity{}, newError(CodeStorage, err.Error())
	}
	if err := c.deps.Secrets.SavePrivateKey(private); err != nil {
		return identity{}, newError(CodeStorage, err.Error())
	}
	return identity{private: private, public: public, fresh: true}, nil
}

func (c *Controller) deviceName() string {
	host, err := c.deps.Hostname()
	if err != nil || host == "" {
		return "device"
	}
	return truncate(host, maxDeviceNameLength)
}

func truncate(value string, limit int) string {
	runes := []rune(value)
	if len(runes) > limit {
		runes = runes[:limit]
	}
	return string(runes)
}

func suffixedName(name string) string {
	var raw [2]byte
	_, _ = rand.Read(raw[:])
	return truncate(name, maxDeviceNameLength-nameSuffixLength) + "-" + hex.EncodeToString(raw[:])
}

func (c *Controller) attach(ctx context.Context, client API, deviceID, nodeID, name string, id *identity) (api.Device, api.DeviceConfig, string, error) {
	if deviceID != "" {
		devices, err := client.Devices(ctx)
		if err != nil {
			return api.Device{}, api.DeviceConfig{}, name, mapError(err)
		}
		if slices.ContainsFunc(devices, func(d api.Device) bool { return d.ID == deviceID }) {
			device, deviceConfig, err := client.MoveDevice(ctx, deviceID, nodeID)
			if err == nil {
				return device, deviceConfig, name, nil
			}
			if !hasCode(err, "device_not_found") {
				return api.Device{}, api.DeviceConfig{}, name, mapError(err)
			}
		}
	}
	return c.register(ctx, client, nodeID, name, id)
}

func (c *Controller) register(ctx context.Context, client API, nodeID, name string, id *identity) (api.Device, api.DeviceConfig, string, error) {
	renamed, rekeyed := false, false
	for {
		device, deviceConfig, err := client.RegisterDevice(ctx, name, c.deps.Platform, id.public, nodeID)
		switch {
		case err == nil:
			return device, deviceConfig, name, nil
		case hasCode(err, "duplicate_name") && !renamed:
			renamed = true
			name = suffixedName(name)
		case hasCode(err, "duplicate_key") && !rekeyed:
			rekeyed = true
			fresh, genErr := c.newIdentity()
			if genErr != nil {
				return api.Device{}, api.DeviceConfig{}, name, genErr
			}
			*id = fresh
		default:
			return api.Device{}, api.DeviceConfig{}, name, mapError(err)
		}
	}
}

func (c *Controller) InstallHelper() {
	c.mu.Lock()
	if c.installing {
		c.mu.Unlock()
		return
	}
	c.installing = true
	c.helperError = ""
	c.mu.Unlock()
	c.deps.Emitter.Emit("vpn:helper", HelperEvent{State: "installing"})
	go func() {
		err := c.deps.InstallHelper()
		event := HelperEvent{State: "done"}
		c.mu.Lock()
		c.installing = false
		if err != nil {
			c.helperError = err.Error()
			event = HelperEvent{State: "error", Message: err.Error()}
			if errors.Is(err, tunnel.ErrUntrustedLocation) {
				event.Code = CodeHelperUntrusted
			}
		}
		c.mu.Unlock()
		c.deps.Emitter.Emit("vpn:helper", event)
		c.emitStatus()
	}()
}
