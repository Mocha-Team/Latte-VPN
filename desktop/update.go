package main

import (
	"errors"
	"net/http"
	"sync"
	"time"

	"latte-vpn/backend/updater"
	"latte-vpn/backend/vpn"

	"github.com/wailsapp/wails/v2/pkg/runtime"
)

const (
	updateCheckDelay    = 5 * time.Second
	updateCheckInterval = 6 * time.Hour
	quitAfterLaunch     = 500 * time.Millisecond
)

type UpdateInfo struct {
	Version string `json:"version"`
	Notes   string `json:"notes"`
}

type updateRunner struct {
	mu         sync.Mutex
	running    bool
	status     func() vpn.Status
	disconnect func() error
	check      func() (updater.CheckResult, error)
	install    func(updater.CheckResult) error
}

func newUpdateRunner(core *vpn.Controller) *updateRunner {
	client := updater.NewHTTPClient()
	return &updateRunner{
		status:     core.Status,
		disconnect: core.Disconnect,
		check:      func() (updater.CheckResult, error) { return checkForUpdate(client) },
		install: func(result updater.CheckResult) error {
			return updater.Install(client, result, updater.MaxAssetBytes)
		},
	}
}

func checkForUpdate(client *http.Client) (updater.CheckResult, error) {
	name, ok := updater.PlatformAsset()
	if !ok || updater.PublicKey == "" {
		return updater.CheckResult{}, nil
	}
	return updater.Check(client, updater.FeedURL(), updater.Version, name)
}

func (r *updateRunner) run() error {
	r.mu.Lock()
	if r.running {
		r.mu.Unlock()
		return errors.New("an update is already in progress")
	}
	r.running = true
	r.mu.Unlock()
	defer func() {
		r.mu.Lock()
		r.running = false
		r.mu.Unlock()
	}()
	status := r.status()
	if status.Connecting {
		return errors.New("wait for the VPN to finish connecting")
	}
	result, err := r.check()
	if err != nil {
		return err
	}
	if !result.Available {
		return errors.New("no update available")
	}
	if status.Connected {
		if err := r.disconnect(); err != nil {
			return err
		}
	}
	return r.install(result)
}

func (a *App) ApplyUpdate() error {
	if err := a.updates.run(); err != nil {
		return err
	}
	go func() {
		time.Sleep(quitAfterLaunch)
		a.quit()
	}()
	return nil
}

func (a *App) watchUpdates(stop <-chan struct{}) {
	timer := time.NewTimer(updateCheckDelay)
	defer timer.Stop()
	for {
		select {
		case <-stop:
			return
		case <-timer.C:
		}
		a.announceUpdate()
		timer.Reset(updateCheckInterval)
	}
}

func (a *App) announceUpdate() {
	result, err := a.updates.check()
	if err != nil || !result.Available {
		return
	}
	a.mu.Lock()
	ctx := a.ctx
	a.mu.Unlock()
	if ctx != nil {
		runtime.EventsEmit(ctx, "vpn:update", UpdateInfo{Version: result.Version, Notes: result.Notes})
	}
}
