package main

import (
	"latte-vpn/backend/autostart"
	"latte-vpn/backend/updater"
	"latte-vpn/backend/vpn"
)

type Settings struct {
	vpn.Preferences
	AutoStart bool   `json:"autoStart"`
	Version   string `json:"version"`
}

func (a *App) Settings() (Settings, error) {
	prefs, err := a.core.Preferences()
	if err != nil {
		return Settings{}, err
	}
	return Settings{Preferences: prefs, AutoStart: autostart.Enabled(), Version: updater.Version}, nil
}

func (a *App) SaveSettings(settings Settings) error {
	if err := a.core.SavePreferences(settings.Preferences); err != nil {
		return err
	}
	return autostart.Set(settings.AutoStart)
}
