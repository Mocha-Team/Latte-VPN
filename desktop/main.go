package main

import (
	"embed"
	"fmt"
	"os"
	"runtime/debug"
	"slices"

	"latte-vpn/backend/autostart"
	"latte-vpn/backend/tunnel"

	"github.com/wailsapp/wails/v2"
	"github.com/wailsapp/wails/v2/pkg/options"
	"github.com/wailsapp/wails/v2/pkg/options/assetserver"
)

//go:embed all:frontend/dist
var assets embed.FS

func exitCode(err error) int {
	if err != nil {
		return 1
	}
	return 0
}

func main() {
	if len(os.Args) > 1 {
		switch os.Args[1] {
		case "--helper":
			os.Exit(exitCode(tunnel.RunHelper()))
		case "--install-helper":
			os.Exit(exitCode(tunnel.InstallHelper()))
		}
	}

	app := NewApp()
	defer func() {
		if r := recover(); r != nil {
			app.ReportCrash(fmt.Sprint(r), string(debug.Stack()))
			panic(r)
		}
	}()

	err := wails.Run(&options.App{
		Title:             "Latte VPN",
		Width:             420,
		Height:            640,
		DisableResize:     true,
		Frameless:         true,
		AssetServer:       &assetserver.Options{Assets: assets},
		BackgroundColour:  &options.RGBA{R: 12, G: 10, B: 9, A: 255},
		HideWindowOnClose: true,
		StartHidden:       slices.Contains(os.Args, autostart.Flag),
		SingleInstanceLock: &options.SingleInstanceLock{
			UniqueId: "latte-vpn",
			OnSecondInstanceLaunch: func(options.SecondInstanceData) {
				app.ShowMain()
			},
		},
		OnStartup:  app.startup,
		OnShutdown: app.shutdown,
		Bind:       []interface{}{app},
	})
	if err != nil {
		println("Error:", err.Error())
	}
}
