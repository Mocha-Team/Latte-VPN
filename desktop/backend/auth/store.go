package auth

import (
	"errors"
	"os"
	"path/filepath"
	"strings"

	"latte-vpn/backend/config"

	"github.com/zalando/go-keyring"
)

const service = "latte-vpn"

var (
	keyringSet    = keyring.Set
	keyringGet    = keyring.Get
	keyringDelete = keyring.Delete
)

type secret struct {
	account string
	file    string
}

var (
	apiKey           = secret{account: "api-key", file: "api-key"}
	devicePrivateKey = secret{account: "device-private-key", file: "device-private-key"}
)

func (s secret) path() string {
	dir, err := config.Dir()
	if err != nil {
		return ""
	}
	return filepath.Join(dir, s.file)
}

func (s secret) save(value string) error {
	value = strings.TrimSpace(value)
	if value == "" {
		return errors.New("empty value")
	}
	if err := keyringSet(service, s.account, value); err == nil {
		_ = os.Remove(s.path())
		return nil
	}
	p := s.path()
	if p == "" {
		return errors.New("keyring unavailable")
	}
	sealed, err := sealSecret(value)
	if err != nil {
		return err
	}
	if err := os.WriteFile(p, sealed, 0o600); err != nil {
		return err
	}
	_ = keyringDelete(service, s.account)
	return nil
}

func (s secret) load() (string, error) {
	value, err := keyringGet(service, s.account)
	if err == nil && strings.TrimSpace(value) != "" {
		return value, nil
	}
	if p := s.path(); p != "" {
		if raw, ferr := os.ReadFile(p); ferr == nil {
			if v, oerr := openSecret(raw); oerr == nil && v != "" {
				return v, nil
			}
		}
	}
	if err != nil && !errors.Is(err, keyring.ErrNotFound) {
		return "", err
	}
	return "", errors.New("not stored")
}

func (s secret) clear() error {
	if p := s.path(); p != "" {
		if err := os.Remove(p); err != nil && !os.IsNotExist(err) {
			return err
		}
	}
	err := keyringDelete(service, s.account)
	if err == nil || errors.Is(err, keyring.ErrNotFound) {
		return nil
	}
	return err
}

func SaveKey(key string) error {
	return apiKey.save(key)
}

func LoadKey() (string, error) {
	return apiKey.load()
}

func ClearKey() error {
	return apiKey.clear()
}

func SavePrivateKey(key string) error {
	return devicePrivateKey.save(key)
}

func LoadPrivateKey() (string, error) {
	return devicePrivateKey.load()
}

func ClearPrivateKey() error {
	return devicePrivateKey.clear()
}
