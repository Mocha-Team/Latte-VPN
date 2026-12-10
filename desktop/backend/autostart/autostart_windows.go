package autostart

import (
	"errors"
	"os"

	"golang.org/x/sys/windows/registry"
)

const (
	Flag      = "--autostart"
	runKey    = `Software\Microsoft\Windows\CurrentVersion\Run`
	valueName = "Latte VPN"
)

func Enabled() bool {
	key, err := registry.OpenKey(registry.CURRENT_USER, runKey, registry.QUERY_VALUE)
	if err != nil {
		return false
	}
	defer key.Close()
	_, _, err = key.GetStringValue(valueName)
	return err == nil
}

func Set(enabled bool) error {
	key, _, err := registry.CreateKey(registry.CURRENT_USER, runKey, registry.SET_VALUE)
	if err != nil {
		return err
	}
	defer key.Close()
	if !enabled {
		if err := key.DeleteValue(valueName); !errors.Is(err, registry.ErrNotExist) {
			return err
		}
		return nil
	}
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	return key.SetStringValue(valueName, `"`+exe+`" `+Flag)
}
