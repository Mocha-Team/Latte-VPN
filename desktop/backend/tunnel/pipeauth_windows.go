//go:build windows

package tunnel

import (
	"errors"
	"net"
	"unsafe"

	"golang.org/x/sys/windows"
)

type pidGetter func() (uint32, error)

func requireHelperService(pipePID, servicePID pidGetter) error {
	server, err := pipePID()
	if err != nil {
		return err
	}
	service, err := servicePID()
	if err != nil {
		return err
	}
	if server == 0 || service == 0 || server != service {
		return errors.New("pipe server is not the helper service")
	}
	return nil
}

func pipeServerPID(conn net.Conn) pidGetter {
	return func() (uint32, error) {
		withHandle, ok := conn.(interface{ Fd() uintptr })
		if !ok {
			return 0, errors.New("cannot identify the helper process")
		}
		var pid uint32
		if err := windows.GetNamedPipeServerProcessId(windows.Handle(withHandle.Fd()), &pid); err != nil {
			return 0, err
		}
		return pid, nil
	}
}

func helperServicePID() (uint32, error) {
	manager, err := windows.OpenSCManager(nil, nil, windows.SC_MANAGER_CONNECT)
	if err != nil {
		return 0, err
	}
	defer windows.CloseServiceHandle(manager)
	name, err := windows.UTF16PtrFromString(serviceName)
	if err != nil {
		return 0, err
	}
	service, err := windows.OpenService(manager, name, windows.SERVICE_QUERY_STATUS)
	if err != nil {
		return 0, err
	}
	defer windows.CloseServiceHandle(service)
	var status windows.SERVICE_STATUS_PROCESS
	var needed uint32
	err = windows.QueryServiceStatusEx(service, windows.SC_STATUS_PROCESS_INFO, (*byte)(unsafe.Pointer(&status)), uint32(unsafe.Sizeof(status)), &needed)
	if err != nil {
		return 0, err
	}
	if status.CurrentState != windows.SERVICE_RUNNING {
		return 0, errors.New("helper service is not running")
	}
	return status.ProcessId, nil
}

func authenticatedDial(dial func() (net.Conn, error)) (net.Conn, error) {
	conn, err := dial()
	if err != nil {
		return nil, err
	}
	if err := requireHelperService(pipeServerPID(conn), helperServicePID); err != nil {
		conn.Close()
		return nil, err
	}
	return conn, nil
}
