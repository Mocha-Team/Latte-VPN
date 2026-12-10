package vpn

import (
	"context"
	"time"

	"latte-vpn/backend/api"
	"latte-vpn/backend/config"
	"latte-vpn/backend/profiles"
	"latte-vpn/backend/tunnel"
)

type Status struct {
	Connected       bool   `json:"connected"`
	Connecting      bool   `json:"connecting"`
	LocationID      string `json:"locationId"`
	SignedIn        bool   `json:"signedIn"`
	HelperInstalled bool   `json:"helperInstalled"`
	HelperOutdated  bool   `json:"helperOutdated"`
	HelperError     string `json:"helperError"`
	Kind            string `json:"kind"`
	ProfileID       string `json:"profileId"`
}

type UsageInfo struct {
	UsedBytes  int64  `json:"usedBytes"`
	LimitBytes *int64 `json:"limitBytes"`
	ResetsAt   string `json:"resetsAt"`
	Blocked    bool   `json:"blocked"`
}

type HelperEvent struct {
	State   string `json:"state"`
	Message string `json:"message"`
	Code    string `json:"code,omitempty"`
}

func usageInfo(u api.Usage) UsageInfo {
	return UsageInfo{
		UsedBytes:  u.UsedBytes,
		LimitBytes: u.LimitBytes,
		ResetsAt:   u.ResetsAt.UTC().Format(time.RFC3339),
		Blocked:    u.Blocked,
	}
}

type API interface {
	Locations(ctx context.Context) ([]api.Location, error)
	Usage(ctx context.Context) (api.Usage, error)
	PublicIP(ctx context.Context) (string, error)
	Ping(ctx context.Context) (time.Duration, error)
	Devices(ctx context.Context) ([]api.Device, error)
	RegisterDevice(ctx context.Context, name, platform, publicKey, nodeID string) (api.Device, api.DeviceConfig, error)
	MoveDevice(ctx context.Context, id, nodeID string) (api.Device, api.DeviceConfig, error)
	DeleteDevice(ctx context.Context, id string) error
	ReportCrash(ctx context.Context, report api.CrashReport) error
}

type Secrets interface {
	SaveKey(string) error
	LoadKey() (string, error)
	ClearKey() error
	SavePrivateKey(string) error
	LoadPrivateKey() (string, error)
	ClearPrivateKey() error
}

type Settings interface {
	Load() (config.Store, error)
	Save(config.Store) error
}

type ProfileStore interface {
	List() ([]profiles.Profile, error)
	Add(name, text string) (profiles.Profile, error)
	Config(id string) (tunnel.Config, error)
	Delete(id string) error
	Rename(id, name string) error
}

type Emitter interface {
	Emit(event string, data any)
}
