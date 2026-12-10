package config

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
)

type Store struct {
	BaseURL     string   `json:"baseUrl,omitempty"`
	LocationID  string   `json:"locationId,omitempty"`
	ProfileID   string   `json:"profileId,omitempty"`
	DeviceID    string   `json:"deviceId,omitempty"`
	DeviceName  string   `json:"deviceName,omitempty"`
	CustomDNS   []string `json:"customDns,omitempty"`
	AutoConnect bool     `json:"autoConnect,omitempty"`
	KillSwitch  bool     `json:"killSwitch,omitempty"`
}

var Dir = defaultDir

func defaultDir() (string, error) {
	base, err := os.UserConfigDir()
	if err != nil {
		return "", err
	}
	d := filepath.Join(base, "latte-vpn")
	if err := os.MkdirAll(d, 0o700); err != nil {
		return "", err
	}
	return d, nil
}

func path() (string, error) {
	d, err := Dir()
	if err != nil {
		return "", err
	}
	return filepath.Join(d, "config.json"), nil
}

func Load() (Store, error) {
	p, err := path()
	if err != nil {
		return Store{}, err
	}
	raw, err := os.ReadFile(p)
	if os.IsNotExist(err) {
		return Store{}, nil
	}
	if err != nil {
		return Store{}, err
	}
	var s Store
	if err := json.Unmarshal(raw, &s); err != nil {
		return Store{}, err
	}
	return s, nil
}

func Save(s Store) error {
	p, err := path()
	if err != nil {
		return err
	}
	raw, err := json.MarshalIndent(s, "", "  ")
	if err != nil {
		return err
	}
	tmp, err := os.CreateTemp(filepath.Dir(p), "config-*.tmp")
	if err != nil {
		return err
	}
	_, writeErr := tmp.Write(raw)
	closeErr := tmp.Close()
	if err := errors.Join(writeErr, closeErr); err != nil {
		os.Remove(tmp.Name())
		return err
	}
	if err := os.Rename(tmp.Name(), p); err != nil {
		os.Remove(tmp.Name())
		return err
	}
	return nil
}
