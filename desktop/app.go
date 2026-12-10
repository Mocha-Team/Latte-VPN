package main

import (
	"context"
	goruntime "runtime"
	"sync"

	"latte-vpn/backend/api"
	"latte-vpn/backend/profiles"
	"latte-vpn/backend/updater"
	"latte-vpn/backend/vpn"

	"github.com/wailsapp/wails/v2/pkg/runtime"
)

type App struct {
	ctx         context.Context
	mu          sync.Mutex
	core        *vpn.Controller
	stopUpdates chan struct{}
	updates     *updateRunner
}

type wailsEmitter struct {
	app *App
}

func (e wailsEmitter) Emit(event string, data any) {
	e.app.mu.Lock()
	ctx := e.app.ctx
	e.app.mu.Unlock()
	if ctx != nil {
		runtime.EventsEmit(ctx, event, data)
	}
	if event == "vpn:status" {
		e.app.refreshTray()
	}
}

func NewApp() *App {
	app := &App{stopUpdates: make(chan struct{})}
	app.core = vpn.NewDefault(wailsEmitter{app})
	app.updates = newUpdateRunner(app.core)
	return app
}

func (a *App) startup(ctx context.Context) {
	a.mu.Lock()
	a.ctx = ctx
	a.mu.Unlock()
	a.core.Startup()
	go a.watchUpdates(a.stopUpdates)
	go a.startTray()
}

func (a *App) shutdown(ctx context.Context) {
	close(a.stopUpdates)
	a.core.Shutdown()
	stopTray()
}

func (a *App) SignIn(apiKey string) error {
	return a.core.SignIn(apiKey)
}

func (a *App) SignOut() error {
	return a.core.SignOut()
}

func (a *App) Locations() ([]api.Location, error) {
	return a.core.Locations()
}

func (a *App) Connect(nodeID string) error {
	return a.core.Connect(nodeID)
}

func (a *App) Disconnect() error {
	return a.core.Disconnect()
}

func (a *App) Status() vpn.Status {
	return a.core.Status()
}

func (a *App) Usage() (vpn.UsageInfo, error) {
	return a.core.Usage()
}

func (a *App) Ping() (int, error) {
	return a.core.Ping()
}

func (a *App) PublicIP() (string, error) {
	return a.core.PublicIP()
}

func (a *App) ReportCrash(message, stack string) {
	a.core.ReportCrash(api.CrashReport{
		Platform:   goruntime.GOOS,
		AppVersion: updater.Version,
		Message:    message,
		Stack:      stack,
	})
}

func (a *App) InstallHelper() {
	a.core.InstallHelper()
}

func (a *App) ShowMain() {
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.ctx == nil {
		return
	}
	runtime.WindowShow(a.ctx)
	runtime.WindowUnminimise(a.ctx)
}

func (a *App) CloseWindow() {
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.ctx == nil {
		return
	}
	runtime.WindowHide(a.ctx)
}

func (a *App) quit() {
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.ctx == nil {
		return
	}
	runtime.Quit(a.ctx)
}

func (a *App) Profiles() ([]profiles.Profile, error) {
	return a.core.Profiles()
}

func (a *App) ImportProfile(name, text string) (profiles.Profile, error) {
	return a.core.ImportProfile(name, text)
}

func (a *App) DeleteProfile(id string) error {
	return a.core.DeleteProfile(id)
}

func (a *App) RenameProfile(id, name string) error {
	return a.core.RenameProfile(id, name)
}

func (a *App) ConnectProfile(id string) error {
	return a.core.ConnectProfile(id)
}
