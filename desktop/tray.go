package main

import (
	_ "embed"
	"sync"

	"fyne.io/systray"
)

//go:embed build/windows/icon.ico
var trayIconICO []byte

type trayMenu struct {
	connect    *systray.MenuItem
	disconnect *systray.MenuItem
}

var (
	trayMu   sync.Mutex
	trayItem *trayMenu
)

func (a *App) startTray() {
	systray.Run(a.onTrayReady, nil)
}

func (a *App) onTrayReady() {
	systray.SetIcon(trayIconICO)
	systray.SetTooltip("Latte VPN")
	systray.SetOnTapped(a.ShowMain)
	mConnect := systray.AddMenuItem("Connect", "Connect to the last location")
	mDisconnect := systray.AddMenuItem("Disconnect", "Disconnect")
	systray.AddSeparator()
	mOpen := systray.AddMenuItem("Open", "Open Latte VPN")
	mQuit := systray.AddMenuItem("Quit", "Quit Latte VPN")
	trayMu.Lock()
	trayItem = &trayMenu{connect: mConnect, disconnect: mDisconnect}
	trayMu.Unlock()
	a.refreshTray()
	go func() {
		for {
			select {
			case <-mConnect.ClickedCh:
				go a.trayConnect()
			case <-mDisconnect.ClickedCh:
				go a.trayDisconnect()
			case <-mOpen.ClickedCh:
				a.ShowMain()
			case <-mQuit.ClickedCh:
				systray.Quit()
				a.quit()
				return
			}
		}
	}()
}

func (a *App) trayConnect() {
	if err := a.core.Connect(a.core.Status().LocationID); err != nil {
		a.core.ReportError(err)
		a.ShowMain()
	}
}

func (a *App) trayDisconnect() {
	if err := a.core.Disconnect(); err != nil {
		a.core.ReportError(err)
		a.ShowMain()
	}
}

func (a *App) refreshTray() {
	trayMu.Lock()
	menu := trayItem
	trayMu.Unlock()
	if menu == nil {
		return
	}
	status := a.core.Status()
	setEnabled(menu.connect, status.SignedIn && !status.Connected && !status.Connecting && status.LocationID != "")
	setEnabled(menu.disconnect, status.Connected)
}

func setEnabled(item *systray.MenuItem, enabled bool) {
	if enabled {
		item.Enable()
		return
	}
	item.Disable()
}

func stopTray() {
	systray.Quit()
}
