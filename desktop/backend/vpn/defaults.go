package vpn

import (
	"os"
	"runtime"

	"latte-vpn/backend/api"
	"latte-vpn/backend/auth"
	"latte-vpn/backend/config"
	"latte-vpn/backend/notify"
	"latte-vpn/backend/profiles"
	"latte-vpn/backend/tunnel"
)

type diskSecrets struct{}

func (diskSecrets) SaveKey(k string) error          { return auth.SaveKey(k) }
func (diskSecrets) LoadKey() (string, error)        { return auth.LoadKey() }
func (diskSecrets) ClearKey() error                 { return auth.ClearKey() }
func (diskSecrets) SavePrivateKey(k string) error   { return auth.SavePrivateKey(k) }
func (diskSecrets) LoadPrivateKey() (string, error) { return auth.LoadPrivateKey() }
func (diskSecrets) ClearPrivateKey() error          { return auth.ClearPrivateKey() }

type diskSettings struct{}

func (diskSettings) Load() (config.Store, error) { return config.Load() }
func (diskSettings) Save(s config.Store) error   { return config.Save(s) }

func NewDefault(emitter Emitter) *Controller {
	return New(Deps{
		NewAPI: func(baseURL string, key func() string) (API, error) {
			client, err := api.New(baseURL, key, nil)
			if err != nil {
				return nil, err
			}
			return client, nil
		},
		Tunnel:          tunnel.DefaultClient(),
		Secrets:         diskSecrets{},
		Settings:        diskSettings{},
		Profiles:        &profiles.Store{},
		Emitter:         emitter,
		HelperInstalled: tunnel.HelperInstalled,
		HelperCurrent:   tunnel.HelperCurrent,
		InstallHelper:   tunnel.InstallHelper,
		Notify:          notify.Send,
		Hostname:        os.Hostname,
		Platform:        runtime.GOOS,
	})
}
