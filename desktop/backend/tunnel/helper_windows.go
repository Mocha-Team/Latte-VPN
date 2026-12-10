//go:build windows

package tunnel

import (
	"context"
	"errors"
	"fmt"
	"net"
	"os"
	"os/signal"
	"path/filepath"
	"strings"
	"syscall"
	"time"
	"unsafe"

	"github.com/Microsoft/go-winio"
	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/svc"
	"golang.org/x/sys/windows/svc/mgr"
)

const (
	pipeName       = `\\.\pipe\latte-vpn`
	pipeSDDL       = "D:P(D;;GA;;;NU)(A;;GA;;;SY)(A;;GA;;;BA)(A;;GRGW;;;IU)"
	serviceName    = "LatteVPNHelper"
	stateDirName   = "LatteVPN"
	installFlag    = "--install-helper"
)

const seeMaskNoCloseProcess = 0x00000040

var procShellExecuteEx = windows.NewLazySystemDLL("shell32.dll").NewProc("ShellExecuteExW")

type shellExecuteInfo struct {
	Size       uint32
	Mask       uint32
	Hwnd       uintptr
	Verb       *uint16
	File       *uint16
	Parameters *uint16
	Directory  *uint16
	Show       int32
	InstApp    uintptr
	IDList     uintptr
	Class      *uint16
	KeyClass   uintptr
	HotKey     uint32
	Icon       uintptr
	Process    uintptr
}

func DefaultClient() Manager {
	return NewClient(func() (net.Conn, error) {
		return authenticatedDial(func() (net.Conn, error) {
			timeout := 5 * time.Second
			return winio.DialPipe(pipeName, &timeout)
		})
	})
}

func listenHelper() (net.Listener, error) {
	return winio.ListenPipe(pipeName, &winio.PipeConfig{SecurityDescriptor: pipeSDDL})
}

func HelperInstalled() bool {
	_, err := installedHelperPath()
	return err == nil
}

type helperService struct{}

func (helperService) Execute(_ []string, requests <-chan svc.ChangeRequest, status chan<- svc.Status) (bool, uint32) {
	status <- svc.Status{State: svc.StartPending}
	driver, err := newDriver()
	if err != nil {
		return false, 1
	}
	ln, err := listenHelper()
	if err != nil {
		return false, 1
	}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	done := make(chan error, 1)
	go func() { done <- runHelperLoop(ctx, ln, driver, helperHasStaleState()) }()
	status <- svc.Status{State: svc.Running, Accepts: svc.AcceptStop | svc.AcceptShutdown}
	for {
		select {
		case request := <-requests:
			switch request.Cmd {
			case svc.Interrogate:
				status <- request.CurrentStatus
			case svc.Stop, svc.Shutdown:
				status <- svc.Status{State: svc.StopPending}
				cancel()
				<-done
				return false, 0
			}
		case <-done:
			return false, 1
		}
	}
}

func RunHelper() error {
	isService, err := svc.IsWindowsService()
	if err != nil {
		return err
	}
	if isService {
		return svc.Run(serviceName, helperService{})
	}
	driver, err := newDriver()
	if err != nil {
		return err
	}
	ln, err := listenHelper()
	if err != nil {
		return err
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	return runHelperLoop(ctx, ln, driver, helperHasStaleState())
}

func isElevated() bool {
	return windows.GetCurrentProcessToken().IsElevated()
}

func InstallHelper() error {
	if err := requireTrustedLocation(); err != nil {
		return err
	}
	if !isElevated() {
		return relaunchElevated()
	}
	return installService()
}

func relaunchElevated() error {
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	if err := validExePath(exe); err != nil {
		return err
	}
	verb, err := windows.UTF16PtrFromString("runas")
	if err != nil {
		return err
	}
	file, err := windows.UTF16PtrFromString(exe)
	if err != nil {
		return err
	}
	args, err := windows.UTF16PtrFromString(installFlag)
	if err != nil {
		return err
	}
	info := shellExecuteInfo{
		Mask:       seeMaskNoCloseProcess,
		Verb:       verb,
		File:       file,
		Parameters: args,
		Show:       windows.SW_SHOWNORMAL,
	}
	info.Size = uint32(unsafe.Sizeof(info))
	if result, _, callErr := procShellExecuteEx.Call(uintptr(unsafe.Pointer(&info))); result == 0 {
		return fmt.Errorf("elevation was not granted: %w", callErr)
	}
	process := windows.Handle(info.Process)
	defer windows.CloseHandle(process)
	if event, err := windows.WaitForSingleObject(process, 120000); err != nil || event != windows.WAIT_OBJECT_0 {
		return errors.New("helper install did not finish")
	}
	var code uint32
	if err := windows.GetExitCodeProcess(process, &code); err != nil {
		return err
	}
	if code != 0 {
		return errors.New("helper install failed")
	}
	return nil
}

func installService() error {
	if err := requireTrustedLocation(); err != nil {
		return err
	}
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	if _, err := os.Stat(filepath.Join(filepath.Dir(exe), "wintun.dll")); err != nil {
		return errors.New("wintun.dll is missing next to the application")
	}
	manager, err := mgr.Connect()
	if err != nil {
		return err
	}
	defer manager.Disconnect()

	config := mgr.Config{
		DisplayName: "Latte VPN helper",
		Description: "Creates the Latte VPN network tunnel for the Latte VPN app.",
		StartType:   mgr.StartAutomatic,
		SidType:     windows.SERVICE_SID_TYPE_UNRESTRICTED,
	}
	service, err := manager.OpenService(serviceName)
	if err == nil {
		stopService(service)
		if _, err := service.Config(); err != nil {
			service.Delete()
			service.Close()
			service = nil
		}
	}
	if service == nil {
		service, err = manager.CreateService(serviceName, exe, config, "--helper")
		if err != nil {
			return err
		}
	} else {
		current, err := service.Config()
		if err != nil {
			service.Close()
			return err
		}
		current.DisplayName = config.DisplayName
		current.Description = config.Description
		current.StartType = config.StartType
		current.SidType = config.SidType
		current.BinaryPathName = windows.EscapeArg(exe) + " --helper"
		if err := service.UpdateConfig(current); err != nil {
			service.Close()
			return err
		}
	}
	defer service.Close()
	restart := mgr.RecoveryAction{Type: mgr.ServiceRestart, Delay: 5 * time.Second}
	slowRestart := mgr.RecoveryAction{Type: mgr.ServiceRestart, Delay: 30 * time.Second}
	if err := service.SetRecoveryActions([]mgr.RecoveryAction{restart, restart, slowRestart}, 86400); err != nil {
		return err
	}
	return service.Start()
}

func stopService(service *mgr.Service) {
	if _, err := service.Control(svc.Stop); err != nil {
		return
	}
	for i := 0; i < 50; i++ {
		status, err := service.Query()
		if err != nil || status.State == svc.Stopped {
			return
		}
		time.Sleep(200 * time.Millisecond)
	}
}

func installedHelperPath() (string, error) {
	manager, err := windows.OpenSCManager(nil, nil, windows.SC_MANAGER_CONNECT)
	if err != nil {
		return "", err
	}
	defer windows.CloseServiceHandle(manager)
	name, err := windows.UTF16PtrFromString(serviceName)
	if err != nil {
		return "", err
	}
	handle, err := windows.OpenService(manager, name, windows.SERVICE_QUERY_CONFIG)
	if err != nil {
		return "", err
	}
	service := &mgr.Service{Name: serviceName, Handle: handle}
	defer service.Close()
	config, err := service.Config()
	if err != nil {
		return "", err
	}
	return serviceExePath(config.BinaryPathName)
}

func serviceExePath(command string) (string, error) {
	args, err := windows.DecomposeCommandLine(command)
	if err != nil {
		return "", err
	}
	if len(args) == 0 || args[0] == "" {
		return "", errors.New("helper service has no executable")
	}
	return args[0], nil
}

func underProgramFiles(exe string) (bool, error) {
	base, err := knownFolder(windows.FOLDERID_ProgramFiles)
	if err != nil {
		return false, err
	}
	resolvedBase, err := filepath.EvalSymlinks(base)
	if err != nil {
		return false, err
	}
	resolvedExe, err := filepath.EvalSymlinks(exe)
	if err != nil {
		return false, err
	}
	relative, err := filepath.Rel(resolvedBase, resolvedExe)
	if err != nil {
		return false, nil
	}
	return relative != "." && relative != ".." && !strings.HasPrefix(relative, ".."+string(filepath.Separator)) && !filepath.IsAbs(relative), nil
}

func requireTrustedLocation() error {
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	trusted, err := underProgramFiles(exe)
	if err != nil {
		return err
	}
	if !trusted {
		return ErrUntrustedLocation
	}
	return nil
}
