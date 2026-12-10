package vpn

import (
	"net/netip"
	"slices"
	"strings"
	"unicode"
)

type Preferences struct {
	DNS         string `json:"dns"`
	AutoConnect bool   `json:"autoConnect"`
	KillSwitch  bool   `json:"killSwitch"`
}

func parseDNS(text string) ([]string, error) {
	var servers []string
	for _, field := range strings.FieldsFunc(text, func(r rune) bool { return r == ',' || unicode.IsSpace(r) }) {
		addr, err := netip.ParseAddr(field)
		if err != nil || addr.Zone() != "" {
			return nil, newError(CodeInvalidConfig, "Not a DNS server address: "+field)
		}
		servers = append(servers, addr.String())
	}
	return servers, nil
}

func routedDNS(servers []string, address string, allowedIPs []string) []string {
	local, err := netip.ParsePrefix(address)
	if err != nil {
		return nil
	}
	return slices.DeleteFunc(slices.Clone(servers), func(server string) bool {
		addr, err := netip.ParseAddr(server)
		return err != nil || addr.Is4() != local.Addr().Is4() || !slices.ContainsFunc(allowedIPs, func(allowed string) bool {
			prefix, err := netip.ParsePrefix(allowed)
			return err == nil && prefix.Contains(addr)
		})
	})
}

func (c *Controller) Preferences() (Preferences, error) {
	cfg, err := c.deps.Settings.Load()
	if err != nil {
		return Preferences{}, newError(CodeStorage, err.Error())
	}
	return Preferences{DNS: strings.Join(cfg.CustomDNS, ", "), AutoConnect: cfg.AutoConnect, KillSwitch: cfg.KillSwitch}, nil
}

func (c *Controller) SavePreferences(prefs Preferences) error {
	servers, err := parseDNS(prefs.DNS)
	if err != nil {
		return err
	}
	c.op.Lock()
	defer c.op.Unlock()
	cfg, err := c.deps.Settings.Load()
	if err != nil {
		return newError(CodeStorage, err.Error())
	}
	cfg.CustomDNS, cfg.AutoConnect, cfg.KillSwitch = servers, prefs.AutoConnect, prefs.KillSwitch
	if err := c.deps.Settings.Save(cfg); err != nil {
		return newError(CodeStorage, err.Error())
	}
	return nil
}
