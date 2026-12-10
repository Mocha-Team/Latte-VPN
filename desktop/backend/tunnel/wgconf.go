package tunnel

import (
	"errors"
	"fmt"
	"net/netip"
	"strconv"
	"strings"
)

const defaultMTU = 1420

var (
	defaultDNS  = []string{"1.1.1.1", "1.0.0.1"}
	scriptHooks = map[string]bool{"postup": true, "preup": true, "postdown": true, "predown": true}
)

func ParseConfig(text string) (Config, error) {
	cfg := Config{MTU: defaultMTU}
	var addresses, dns []string
	section, interfaces, peers := "", 0, 0
	for i, raw := range strings.Split(text, "\n") {
		line, _, _ := strings.Cut(raw, "#")
		line = strings.TrimSpace(line)
		if line == "" || strings.HasPrefix(line, ";") {
			continue
		}
		if strings.HasPrefix(line, "[") {
			section = strings.ToLower(strings.Trim(line, "[] \t"))
			switch section {
			case "interface":
				interfaces++
			case "peer":
				peers++
			default:
				return Config{}, fmt.Errorf("line %d: unknown section %s", i+1, line)
			}
			if interfaces > 1 {
				return Config{}, errors.New("only one interface is supported")
			}
			if peers > 1 {
				return Config{}, errors.New("only one peer is supported")
			}
			continue
		}
		key, value, ok := strings.Cut(line, "=")
		if !ok || section == "" {
			return Config{}, fmt.Errorf("line %d: expected Key = Value inside a section", i+1)
		}
		key, value = strings.ToLower(strings.TrimSpace(key)), strings.TrimSpace(value)
		if scriptHooks[key] {
			return Config{}, errors.New("scripts such as PostUp and PreDown are not supported")
		}
		var err error
		switch {
		case section == "interface" && key == "privatekey":
			cfg.PrivateKey = value
		case section == "interface" && key == "address":
			addresses = append(addresses, splitList(value)...)
		case section == "interface" && key == "dns":
			dns = append(dns, splitList(value)...)
		case section == "interface" && key == "mtu":
			cfg.MTU, err = strconv.Atoi(value)
		case section == "peer" && key == "publickey":
			cfg.ServerPublicKey = value
		case section == "peer" && key == "presharedkey":
			cfg.PresharedKey = value
		case section == "peer" && key == "endpoint":
			cfg.Endpoint = value
		case section == "peer" && key == "allowedips":
			for _, entry := range splitList(value) {
				cfg.AllowedIPs = append(cfg.AllowedIPs, withPrefix(entry))
			}
		case section == "peer" && key == "persistentkeepalive":
			if strings.ToLower(value) != "off" {
				cfg.Keepalive, err = strconv.Atoi(value)
			}
		}
		if err != nil {
			return Config{}, fmt.Errorf("line %d: invalid number for %s", i+1, key)
		}
	}
	if peers == 0 {
		return Config{}, errors.New("a [Peer] section is required")
	}
	cfg.Address = pickAddress(addresses)
	for _, d := range dns {
		if _, err := netip.ParseAddr(d); err == nil {
			cfg.DNS = append(cfg.DNS, d)
		}
	}
	if len(cfg.DNS) == 0 {
		cfg.DNS = append([]string(nil), defaultDNS...)
	}
	if err := cfg.Validate(); err != nil {
		return Config{}, err
	}
	return cfg, nil
}

func splitList(value string) []string {
	var out []string
	for _, item := range strings.Split(value, ",") {
		if item = strings.TrimSpace(item); item != "" {
			out = append(out, item)
		}
	}
	return out
}

func withPrefix(entry string) string {
	if strings.Contains(entry, "/") {
		return entry
	}
	addr, err := netip.ParseAddr(entry)
	if err != nil {
		return entry
	}
	return netip.PrefixFrom(addr, addr.BitLen()).String()
}

func pickAddress(addresses []string) string {
	first6 := ""
	for _, a := range addresses {
		a = withPrefix(a)
		prefix, err := netip.ParsePrefix(a)
		if err != nil {
			continue
		}
		if prefix.Addr().Is4() {
			return a
		}
		if first6 == "" {
			first6 = a
		}
	}
	return first6
}
