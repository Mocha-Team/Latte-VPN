//go:build windows

package tunnel

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"math/bits"
	"net"
	"net/netip"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"syscall"

	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/registry"
	"golang.zx2c4.com/wireguard/device"
	"golang.zx2c4.com/wireguard/tun"
	"golang.zx2c4.com/wireguard/windows/tunnel/firewall"
	"golang.zx2c4.com/wireguard/windows/tunnel/winipcfg"
)

const ipUnicastIf = 31

type windowsDriver struct {
	lifecycle
	store stateStore
	dev   *device.Device
}

func newDriver() (Manager, error) {
	path, err := windowsStatePath()
	if err != nil {
		return nil, err
	}
	if err := ensureStateDir(filepath.Dir(path)); err != nil {
		return nil, err
	}
	return &windowsDriver{store: stateStore{path: path}}, nil
}

func familyOf(addr netip.Addr) winipcfg.AddressFamily {
	if addr.Is4() {
		return winipcfg.AddressFamily(windows.AF_INET)
	}
	return winipcfg.AddressFamily(windows.AF_INET6)
}

func unspecifiedOf(addr netip.Addr) netip.Addr {
	if addr.Is4() {
		return netip.IPv4Unspecified()
	}
	return netip.IPv6Unspecified()
}

func bestDefaultRoute(endpoint netip.Addr) (winipcfg.LUID, netip.Addr, error) {
	family := familyOf(endpoint)
	rows, err := winipcfg.GetIPForwardTable2(family)
	if err != nil {
		return 0, netip.Addr{}, err
	}
	var bestLUID winipcfg.LUID
	var bestHop netip.Addr
	bestCost := ^uint32(0)
	for _, row := range rows {
		if row.DestinationPrefix.PrefixLength != 0 {
			continue
		}
		iface, err := row.InterfaceLUID.IPInterface(family)
		if err != nil {
			continue
		}
		if cost := row.Metric + iface.Metric; cost < bestCost {
			bestCost = cost
			bestLUID = row.InterfaceLUID
			bestHop = row.NextHop.Addr()
		}
	}
	if bestCost == ^uint32(0) {
		return 0, netip.Addr{}, errors.New("no default route to the vpn endpoint")
	}
	return bestLUID, bestHop, nil
}

func (d *windowsDriver) Up(cfg Config) error {
	if err := requireWintun(); err != nil {
		return err
	}
	cfg = holdKillSwitch(cfg)
	err := d.bringUp(cfg, d.release, func(plan upPlan) error { return d.apply(cfg, plan) })
	if err != nil {
		firewall.DisableFirewall()
	}
	return err
}

func holdKillSwitch(cfg Config) Config {
	if cfg.KillSwitch {
		endpoint, err := resolveEndpoint(cfg.Endpoint)
		if err != nil {
			endpoint, err = resolveOutsideTunnel(cfg.Endpoint)
		}
		if err == nil {
			cfg.Endpoint = endpoint.String()
			return cfg
		}
	}
	firewall.DisableFirewall()
	return cfg
}

func resolveOutsideTunnel(endpoint string) (netip.AddrPort, error) {
	host, portText, err := net.SplitHostPort(endpoint)
	if err != nil {
		return netip.AddrPort{}, err
	}
	port, err := strconv.ParseUint(portText, 10, 16)
	if err != nil {
		return netip.AddrPort{}, err
	}
	uplink, _, err := bestDefaultRoute(netip.IPv4Unspecified())
	if err != nil {
		return netip.AddrPort{}, err
	}
	iface, err := uplink.IPInterface(winipcfg.AddressFamily(windows.AF_INET))
	if err != nil {
		return netip.AddrPort{}, err
	}
	servers, err := uplink.DNS()
	if err != nil {
		return netip.AddrPort{}, err
	}
	index := slices.IndexFunc(servers, netip.Addr.Is4)
	if index < 0 {
		return netip.AddrPort{}, errors.New("no dns server on the uplink")
	}
	dialer := net.Dialer{Control: bindToInterface(iface.InterfaceIndex)}
	resolver := net.Resolver{PreferGo: true, Dial: func(ctx context.Context, network, _ string) (net.Conn, error) {
		return dialer.DialContext(ctx, network, netip.AddrPortFrom(servers[index], 53).String())
	}}
	ctx, cancel := context.WithTimeout(context.Background(), endpointLookupWindow)
	defer cancel()
	addrs, err := resolver.LookupNetIP(ctx, "ip4", host)
	if err != nil {
		return netip.AddrPort{}, err
	}
	if len(addrs) == 0 {
		return netip.AddrPort{}, errors.New("endpoint did not resolve")
	}
	return netip.AddrPortFrom(addrs[0].Unmap(), uint16(port)), nil
}

func bindToInterface(index uint32) func(string, string, syscall.RawConn) error {
	return func(_, _ string, raw syscall.RawConn) error {
		var bindErr error
		err := raw.Control(func(fd uintptr) {
			bindErr = windows.SetsockoptInt(windows.Handle(fd), windows.IPPROTO_IP, ipUnicastIf, int(bits.ReverseBytes32(index)))
		})
		return errors.Join(err, bindErr)
	}
}

func (d *windowsDriver) apply(cfg Config, plan upPlan) error {
	endpoint := plan.Endpoint
	if err := ensureStateDir(filepath.Dir(d.store.path)); err != nil {
		return err
	}
	uplink, gateway, err := bestDefaultRoute(endpoint.Addr())
	if err != nil {
		return err
	}
	st := driverState{Interface: windowsAdapterName, EndpointIP: endpoint.Addr().String(), Gateway: gateway.String(), Uplink: uint64(uplink)}
	if err := d.store.save(st); err != nil {
		return err
	}
	hostRoute := netip.PrefixFrom(endpoint.Addr(), endpoint.Addr().BitLen())
	if err := uplink.AddRoute(hostRoute, gateway, 0); err != nil {
		return fmt.Errorf("endpoint route: %w", err)
	}

	tunDevice, err := tun.CreateTUN(windowsAdapterName, cfg.MTU)
	if err != nil {
		return fmt.Errorf("create wintun adapter: %w", err)
	}
	native, ok := tunDevice.(*tun.NativeTun)
	if !ok {
		tunDevice.Close()
		return errors.New("unexpected tun device")
	}
	d.dev, err = startWireguardDevice(tunDevice, plan.UAPI)
	if err != nil {
		return err
	}

	luid := winipcfg.LUID(native.LUID())
	addresses, prefixes := []netip.Prefix{plan.Address}, plan.Prefixes
	if _, err := luid.IPInterface(winipcfg.AddressFamily(windows.AF_INET6)); err == nil {
		addresses, prefixes = blockIPv6(plan)
	}
	if err := luid.SetIPAddresses(addresses); err != nil {
		return err
	}
	var routes []*winipcfg.RouteData
	for _, p := range prefixes {
		routes = append(routes, &winipcfg.RouteData{Destination: p, NextHop: unspecifiedOf(p.Addr())})
	}
	if err := luid.AddRoutes(routes); err != nil {
		return err
	}
	for _, family := range []winipcfg.AddressFamily{winipcfg.AddressFamily(windows.AF_INET), winipcfg.AddressFamily(windows.AF_INET6)} {
		iface, err := luid.IPInterface(family)
		if err != nil {
			if family == winipcfg.AddressFamily(windows.AF_INET) {
				return err
			}
			continue
		}
		iface.NLMTU = uint32(cfg.MTU)
		iface.UseAutomaticMetric = false
		iface.Metric = 0
		if err := iface.Set(); err != nil {
			return err
		}
	}
	if err := applyWindowsDNS(luid, cfg.DNS); err != nil {
		return err
	}
	if err := d.addDNSRule(&st, cfg.DNS); err != nil {
		return err
	}
	firewall.DisableFirewall()
	if !cfg.KillSwitch || !routesEverything(plan.Prefixes) {
		return nil
	}
	return enableKillSwitch(luid, cfg.DNS)
}

func enableKillSwitch(luid winipcfg.LUID, servers []string) error {
	var allowed []netip.Addr
	for _, s := range servers {
		addr, err := netip.ParseAddr(s)
		if err != nil {
			return err
		}
		allowed = append(allowed, addr)
	}
	if err := firewall.EnableFirewall(uint64(luid), false, allowed); err != nil {
		return fmt.Errorf("kill switch: %w", err)
	}
	return nil
}

func applyWindowsDNS(luid winipcfg.LUID, servers []string) error {
	var v4, v6 []netip.Addr
	for _, s := range servers {
		addr, err := netip.ParseAddr(s)
		if err != nil {
			return err
		}
		if addr.Is4() {
			v4 = append(v4, addr)
		} else {
			v6 = append(v6, addr)
		}
	}
	if err := luid.SetDNS(windows.AF_INET, v4, nil); err != nil {
		return err
	}
	return luid.SetDNS(windows.AF_INET6, v6, nil)
}

func (d *windowsDriver) addDNSRule(st *driverState, servers []string) error {
	guid, err := windows.GenerateGUID()
	if err != nil {
		return err
	}
	keyName := guid.String()
	path, err := nrptRegistryPath(keyName)
	if err != nil {
		return err
	}
	st.DNSRuleKey = keyName
	if err := d.store.save(*st); err != nil {
		return err
	}
	rule := buildNRPTRule(servers)
	key, _, err := registry.CreateKey(registry.LOCAL_MACHINE, path, registry.SET_VALUE)
	if err != nil {
		return err
	}
	defer key.Close()
	if err := key.SetStringsValue("Name", rule.Names); err != nil {
		return err
	}
	if err := key.SetDWordValue("Version", rule.Version); err != nil {
		return err
	}
	if err := key.SetDWordValue("ConfigOptions", rule.ConfigOptions); err != nil {
		return err
	}
	if err := key.SetStringValue("Comment", rule.Comment); err != nil {
		return err
	}
	if err := key.SetStringValue("GenericDNSServers", rule.Servers); err != nil {
		return err
	}
	return flushDNSCache()
}

func flushDNSCache() error {
	system, err := windows.GetSystemDirectory()
	if err != nil {
		return err
	}
	_, err = runCommand(filepath.Join(system, "ipconfig.exe"), "/flushdns")
	return err
}

func (d *windowsDriver) Down() error {
	return d.teardown()
}

func (d *windowsDriver) Close() error {
	d.closed.Store(true)
	return d.teardown()
}

func (d *windowsDriver) teardown() error {
	firewall.DisableFirewall()
	return d.release()
}

func (d *windowsDriver) release() error {
	if d.dev != nil {
		d.dev.Close()
		d.dev = nil
	}
	if err := verifyStateDir(filepath.Dir(d.store.path)); err != nil && !errors.Is(err, fs.ErrNotExist) {
		return errors.Join(fmt.Errorf("refusing state directory: %w", err), sweepOwnRules())
	}
	st, _, loadErr := d.store.load()
	return d.releaseState(st, loadErr)
}

func sweepOwnRules() error {
	if err := dnsRules.sweep(); err != nil {
		return fmt.Errorf("%w: %w", errStuckDNSRule, err)
	}
	return nil
}

func (d *windowsDriver) releaseState(st driverState, loadErr error) error {
	var errs []error
	if loadErr != nil {
		errs = append(errs, loadErr, sweepOwnRules())
	}
	ruleStuck := false
	if st.DNSRuleKey != "" {
		removeErr, flushErr := dnsRules.release(st.DNSRuleKey)
		ruleStuck = removeErr != nil
		if ruleStuck {
			removeErr = fmt.Errorf("%w: %w", errStuckDNSRule, removeErr)
		}
		errs = append(errs, removeErr, flushErr)
	}
	if ip, err := netip.ParseAddr(st.EndpointIP); err == nil && st.Uplink != 0 {
		gateway, _ := netip.ParseAddr(st.Gateway)
		if !gateway.IsValid() {
			gateway = unspecifiedOf(ip)
		}
		hostRoute := netip.PrefixFrom(ip, ip.BitLen())
		if err := winipcfg.LUID(st.Uplink).DeleteRoute(hostRoute, gateway); err != nil && !errors.Is(err, windows.ERROR_NOT_FOUND) {
			errs = append(errs, err)
		}
	}
	return errors.Join(append(errs, settleState(d.store, st.DNSRuleKey, ruleStuck, loadErr == nil))...)
}

func settleState(store stateStore, ruleKey string, ruleStuck, loaded bool) error {
	switch {
	case ruleStuck:
		return store.save(driverState{DNSRuleKey: ruleKey})
	case loaded:
		return store.clear()
	}
	return nil
}

func (d *windowsDriver) Status() (State, error) {
	return State{Connected: d.dev != nil}, nil
}

func requireWintun() error {
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	if _, err := os.Stat(filepath.Join(filepath.Dir(exe), "wintun.dll")); err != nil {
		return errors.New("wintun.dll is missing next to the application")
	}
	return nil
}
