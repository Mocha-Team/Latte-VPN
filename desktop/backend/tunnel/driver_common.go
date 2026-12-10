package tunnel

import (
	"bytes"
	"context"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"net/netip"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"sync/atomic"
	"time"

	"golang.zx2c4.com/wireguard/wgctrl/wgtypes"
)

const (
	windowsAdapterName   = "LatteVPN"
	commandTimeout       = 15 * time.Second
	endpointLookupWindow = 10 * time.Second
)

type driverState struct {
	Interface  string `json:"interface"`
	EndpointIP string `json:"endpointIp,omitempty"`
	Gateway    string `json:"gateway,omitempty"`
	Uplink     uint64 `json:"uplink,omitempty"`
	DNSRuleKey string `json:"dnsRuleKey,omitempty"`
}

var ipv6BlockAddress = netip.MustParsePrefix("fd00:6c61:7474:65::1/128")

var (
	errDriverClosed = errors.New("tunnel helper is shutting down")
	errStuckDNSRule = errors.New("previous dns rule could not be removed")
)

type lifecycle struct {
	closed atomic.Bool
}

type upPlan struct {
	Endpoint netip.AddrPort
	Address  netip.Prefix
	Prefixes []netip.Prefix
	UAPI     string
}

func prepareUp(cfg Config) (upPlan, error) {
	endpoint, err := resolveEndpoint(cfg.Endpoint)
	if err != nil {
		return upPlan{}, err
	}
	address, err := netip.ParsePrefix(cfg.Address)
	if err != nil {
		return upPlan{}, err
	}
	prefixes, err := routePrefixes(cfg.AllowedIPs)
	if err != nil {
		return upPlan{}, err
	}
	uapi, err := uapiConfig(cfg, endpoint)
	if err != nil {
		return upPlan{}, err
	}
	return upPlan{Endpoint: endpoint, Address: address, Prefixes: prefixes, UAPI: uapi}, nil
}

func (l *lifecycle) bringUp(cfg Config, teardown func() error, apply func(upPlan) error) error {
	if l.closed.Load() {
		return errDriverClosed
	}
	if err := teardown(); errors.Is(err, errStuckDNSRule) {
		return err
	}
	plan, err := prepareUp(cfg)
	if err != nil {
		return err
	}
	if err := apply(plan); err != nil {
		teardown()
		return err
	}
	return nil
}

type stateStore struct {
	path string
}

func (s stateStore) exists() bool {
	_, err := os.Stat(s.path)
	return err == nil
}

func (s stateStore) save(st driverState) error {
	data, err := json.Marshal(st)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(s.path), 0o700); err != nil {
		return err
	}
	tmp := s.path + ".tmp"
	if err := os.WriteFile(tmp, data, 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, s.path)
}

func (s stateStore) load() (driverState, bool, error) {
	data, err := os.ReadFile(s.path)
	if errors.Is(err, os.ErrNotExist) {
		return driverState{}, false, nil
	}
	if err != nil {
		return driverState{}, false, err
	}
	var st driverState
	if err := json.Unmarshal(data, &st); err != nil {
		os.WriteFile(s.path+".corrupt", data, 0o600)
		return driverState{}, false, fmt.Errorf("state file is corrupt: %w", err)
	}
	return st, true, nil
}

func (s stateStore) clear() error {
	err := os.Remove(s.path)
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	return err
}

func resolveEndpoint(endpoint string) (netip.AddrPort, error) {
	host, portText, err := net.SplitHostPort(endpoint)
	if err != nil {
		return netip.AddrPort{}, err
	}
	port, err := strconv.ParseUint(portText, 10, 16)
	if err != nil {
		return netip.AddrPort{}, err
	}
	if addr, err := netip.ParseAddr(host); err == nil {
		return netip.AddrPortFrom(addr.Unmap(), uint16(port)), nil
	}
	ctx, cancel := context.WithTimeout(context.Background(), endpointLookupWindow)
	defer cancel()
	addrs, err := net.DefaultResolver.LookupNetIP(ctx, "ip", host)
	if err != nil {
		return netip.AddrPort{}, err
	}
	if len(addrs) == 0 {
		return netip.AddrPort{}, errors.New("endpoint did not resolve")
	}
	chosen := addrs[0]
	for _, a := range addrs {
		if a.Is4() {
			chosen = a
			break
		}
	}
	return netip.AddrPortFrom(chosen.Unmap(), uint16(port)), nil
}

func routePrefixes(allowedIPs []string) ([]netip.Prefix, error) {
	var out []netip.Prefix
	for _, a := range allowedIPs {
		p, err := netip.ParsePrefix(a)
		if err != nil {
			return nil, err
		}
		p = p.Masked()
		if p.Bits() != 0 {
			out = append(out, p)
			continue
		}
		if p.Addr().Is4() {
			out = append(out, netip.MustParsePrefix("0.0.0.0/1"), netip.MustParsePrefix("128.0.0.0/1"))
		} else {
			out = append(out, netip.MustParsePrefix("::/1"), netip.MustParsePrefix("8000::/1"))
		}
	}
	return out, nil
}

func routesEverything(prefixes []netip.Prefix) bool {
	has := func(p string) bool { return slices.Contains(prefixes, netip.MustParsePrefix(p)) }
	return has("0.0.0.0/1") && has("128.0.0.0/1") || has("::/1") && has("8000::/1")
}

func blockIPv6(plan upPlan) (addresses, routes []netip.Prefix) {
	addresses, routes = []netip.Prefix{plan.Address}, slices.Clone(plan.Prefixes)
	if !plan.Address.Addr().Is4() || !routesEverything(routes) {
		return addresses, routes
	}
	for _, half := range []string{"::/1", "8000::/1"} {
		if prefix := netip.MustParsePrefix(half); !slices.Contains(routes, prefix) {
			routes = append(routes, prefix)
		}
	}
	return append(addresses, ipv6BlockAddress), routes
}

func uapiConfig(cfg Config, endpoint netip.AddrPort) (string, error) {
	priv, err := wgtypes.ParseKey(cfg.PrivateKey)
	if err != nil {
		return "", err
	}
	pub, err := wgtypes.ParseKey(cfg.ServerPublicKey)
	if err != nil {
		return "", err
	}
	var b strings.Builder
	fmt.Fprintf(&b, "private_key=%s\n", hex.EncodeToString(priv[:]))
	b.WriteString("replace_peers=true\n")
	fmt.Fprintf(&b, "public_key=%s\n", hex.EncodeToString(pub[:]))
	if cfg.PresharedKey != "" {
		psk, err := wgtypes.ParseKey(cfg.PresharedKey)
		if err != nil {
			return "", err
		}
		fmt.Fprintf(&b, "preshared_key=%s\n", hex.EncodeToString(psk[:]))
	}
	fmt.Fprintf(&b, "endpoint=%s\n", endpoint)
	fmt.Fprintf(&b, "persistent_keepalive_interval=%d\n", cfg.Keepalive)
	b.WriteString("replace_allowed_ips=true\n")
	for _, a := range cfg.AllowedIPs {
		fmt.Fprintf(&b, "allowed_ip=%s\n", a)
	}
	return b.String(), nil
}

func runCommand(name string, args ...string) (string, error) {
	ctx, cancel := context.WithTimeout(context.Background(), commandTimeout)
	defer cancel()
	var out bytes.Buffer
	cmd := exec.CommandContext(ctx, name, args...)
	cmd.Stdout = &out
	cmd.Stderr = &out
	if err := cmd.Run(); err != nil {
		return out.String(), fmt.Errorf("%s: %w: %s", filepath.Base(name), err, strings.TrimSpace(out.String()))
	}
	return out.String(), nil
}
