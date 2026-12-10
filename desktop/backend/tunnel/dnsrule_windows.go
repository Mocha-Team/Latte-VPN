//go:build windows

package tunnel

import (
	"errors"

	"golang.org/x/sys/windows/registry"
)

type dnsRuleAccess struct {
	remove func(keyName string) error
	list   func() ([]string, error)
	read   func(keyName string) (nrptRule, error)
	flush  func() error
}

var dnsRules = dnsRuleAccess{
	remove: removeDNSRuleKey,
	list:   listDNSRuleKeys,
	read:   readDNSRule,
	flush:  flushDNSCache,
}

func removeDNSRuleKey(keyName string) error {
	path, err := nrptRegistryPath(keyName)
	if err != nil {
		return err
	}
	return registry.DeleteKey(registry.LOCAL_MACHINE, path)
}

func listDNSRuleKeys() ([]string, error) {
	parent, err := registry.OpenKey(registry.LOCAL_MACHINE, nrptPolicyPath, registry.ENUMERATE_SUB_KEYS)
	if errors.Is(err, registry.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	defer parent.Close()
	return parent.ReadSubKeyNames(-1)
}

func readDNSRule(keyName string) (nrptRule, error) {
	path, err := nrptRegistryPath(keyName)
	if err != nil {
		return nrptRule{}, err
	}
	key, err := registry.OpenKey(registry.LOCAL_MACHINE, path, registry.QUERY_VALUE)
	if err != nil {
		return nrptRule{}, err
	}
	defer key.Close()
	var rule nrptRule
	if rule.Names, _, err = key.GetStringsValue("Name"); err != nil {
		return nrptRule{}, err
	}
	version, _, err := key.GetIntegerValue("Version")
	if err != nil {
		return nrptRule{}, err
	}
	options, _, err := key.GetIntegerValue("ConfigOptions")
	if err != nil {
		return nrptRule{}, err
	}
	if rule.Servers, _, err = key.GetStringValue("GenericDNSServers"); err != nil {
		return nrptRule{}, err
	}
	if rule.Comment, _, err = key.GetStringValue("Comment"); err != nil && !errors.Is(err, registry.ErrNotExist) {
		return nrptRule{}, err
	}
	rule.Version = uint32(version)
	rule.ConfigOptions = uint32(options)
	return rule, nil
}

func (a dnsRuleAccess) release(keyName string) (removeErr, flushErr error) {
	removeErr = a.remove(keyName)
	if errors.Is(removeErr, registry.ErrNotExist) {
		removeErr = nil
	}
	if removeErr == nil {
		flushErr = a.flush()
	}
	return removeErr, flushErr
}

func (a dnsRuleAccess) sweep() error {
	names, err := a.list()
	if err != nil {
		return err
	}
	var errs []error
	removed := false
	for _, name := range names {
		rule, err := a.read(name)
		if err != nil || !isOurRule(name, rule) {
			continue
		}
		if err := a.remove(name); err != nil && !errors.Is(err, registry.ErrNotExist) {
			errs = append(errs, err)
			continue
		}
		removed = true
	}
	if removed {
		errs = append(errs, a.flush())
	}
	return errors.Join(errs...)
}
