package tunnel

import (
	"errors"
	"net/netip"
	"regexp"
	"strings"
)

const (
	nrptPolicyPath    = `SYSTEM\CurrentControlSet\Services\Dnscache\Parameters\DnsPolicyConfig`
	nrptVersion       = 2
	nrptConfigOptions = 0x8
	nrptMarker        = "LatteVPN"
)

var nrptKeyPattern = regexp.MustCompile(`^\{[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}\}$`)

type nrptRule struct {
	Names         []string
	Version       uint32
	ConfigOptions uint32
	Servers       string
	Comment       string
}

func buildNRPTRule(servers []string) nrptRule {
	return nrptRule{
		Names:         []string{"."},
		Version:       nrptVersion,
		ConfigOptions: nrptConfigOptions,
		Servers:       strings.Join(servers, ";"),
		Comment:       nrptMarker,
	}
}

func nrptRegistryPath(keyName string) (string, error) {
	if !nrptKeyPattern.MatchString(keyName) {
		return "", errors.New("invalid dns rule key name")
	}
	return nrptPolicyPath + `\` + keyName, nil
}

func isOurRule(keyName string, rule nrptRule) bool {
	if !nrptKeyPattern.MatchString(keyName) {
		return false
	}
	if len(rule.Names) != 1 || rule.Names[0] != "." {
		return false
	}
	if rule.Comment != nrptMarker || rule.Version != nrptVersion || rule.ConfigOptions != nrptConfigOptions || rule.Servers == "" {
		return false
	}
	for _, server := range strings.Split(rule.Servers, ";") {
		if _, err := netip.ParseAddr(server); err != nil {
			return false
		}
	}
	return true
}
