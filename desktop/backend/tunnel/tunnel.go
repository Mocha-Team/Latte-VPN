package tunnel

import (
	"errors"
	"net"
	"net/netip"
	"strconv"
	"strings"

	"golang.zx2c4.com/wireguard/wgctrl/wgtypes"
)

type Config struct {
	PrivateKey      string
	Address         string
	DNS             []string
	MTU             int
	ServerPublicKey string
	PresharedKey    string
	Endpoint        string
	AllowedIPs      []string
	Keepalive       int
	KillSwitch      bool
}

type State struct {
	Connected bool
}

type Manager interface {
	Up(Config) error
	Down() error
	Status() (State, error)
}

func hasUnsafeChars(values ...string) bool {
	for _, v := range values {
		if strings.ContainsAny(v, "\r\n\x00") {
			return true
		}
	}
	return false
}

func validHostname(host string) bool {
	if len(host) == 0 || len(host) > 253 {
		return false
	}
	for _, label := range strings.Split(host, ".") {
		if len(label) == 0 || len(label) > 63 {
			return false
		}
		for _, r := range label {
			isAlnum := r >= 'a' && r <= 'z' || r >= 'A' && r <= 'Z' || r >= '0' && r <= '9'
			if !isAlnum && r != '-' {
				return false
			}
		}
	}
	return true
}

func validEndpoint(endpoint string) bool {
	host, port, err := net.SplitHostPort(endpoint)
	if err != nil || port == "" {
		return false
	}
	for _, r := range port {
		if r < '0' || r > '9' {
			return false
		}
	}
	n, err := strconv.Atoi(port)
	if err != nil || n < 1 || n > 65535 {
		return false
	}
	if addr, err := netip.ParseAddr(host); err == nil {
		return addr.Zone() == ""
	}
	return validHostname(host)
}

func (c Config) Validate() error {
	fields := append([]string{c.PrivateKey, c.ServerPublicKey, c.PresharedKey, c.Address, c.Endpoint}, c.DNS...)
	fields = append(fields, c.AllowedIPs...)
	if hasUnsafeChars(fields...) {
		return errors.New("invalid tunnel config: control characters")
	}
	if _, err := wgtypes.ParseKey(c.PrivateKey); err != nil {
		return errors.New("invalid tunnel config: private key")
	}
	if _, err := wgtypes.ParseKey(c.ServerPublicKey); err != nil {
		return errors.New("invalid tunnel config: server public key")
	}
	if c.PresharedKey != "" {
		if _, err := wgtypes.ParseKey(c.PresharedKey); err != nil {
			return errors.New("invalid tunnel config: preshared key")
		}
	}
	if _, err := netip.ParsePrefix(c.Address); err != nil {
		return errors.New("invalid tunnel config: address")
	}
	if len(c.DNS) == 0 || len(c.AllowedIPs) == 0 {
		return errors.New("invalid tunnel config: empty dns or allowed ips")
	}
	for _, d := range c.DNS {
		if addr, err := netip.ParseAddr(d); err != nil || addr.Zone() != "" {
			return errors.New("invalid tunnel config: dns")
		}
	}
	for _, a := range c.AllowedIPs {
		if _, err := netip.ParsePrefix(a); err != nil {
			return errors.New("invalid tunnel config: allowed ips")
		}
	}
	if !validEndpoint(c.Endpoint) {
		return errors.New("invalid tunnel config: endpoint")
	}
	if c.MTU < 576 || c.MTU > 9000 {
		return errors.New("invalid tunnel config: mtu")
	}
	if c.Keepalive < 0 || c.Keepalive > 65535 {
		return errors.New("invalid tunnel config: keepalive")
	}
	return nil
}
