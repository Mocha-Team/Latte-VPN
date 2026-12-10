//go:build windows

package tunnel

import (
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"

	"golang.org/x/sys/windows"
)

const stateDirSDDL = "D:PAI(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)"

var knownFolder = func(id *windows.KNOWNFOLDERID) (string, error) {
	return windows.KnownFolderPath(id, windows.KF_FLAG_DEFAULT)
}

func windowsStateDir() (string, error) {
	base, err := knownFolder(windows.FOLDERID_ProgramData)
	if err != nil {
		return "", err
	}
	return filepath.Join(base, stateDirName), nil
}

func windowsStatePath() (string, error) {
	dir, err := windowsStateDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(dir, "state.json"), nil
}

func helperHasStaleState() bool {
	path, err := windowsStatePath()
	return err == nil && stateStore{path: path}.exists()
}

func isTrustedOwner(sid *windows.SID) bool {
	return sid != nil && (sid.IsWellKnown(windows.WinLocalSystemSid) || sid.IsWellKnown(windows.WinBuiltinAdministratorsSid))
}

func verifyStateDir(dir string) error {
	info, err := os.Lstat(dir)
	if err != nil {
		return err
	}
	name, err := windows.UTF16PtrFromString(dir)
	if err != nil {
		return err
	}
	attrs, err := windows.GetFileAttributes(name)
	if err != nil {
		return err
	}
	if attrs&windows.FILE_ATTRIBUTE_REPARSE_POINT != 0 {
		return errors.New("state directory is a reparse point")
	}
	if !info.IsDir() {
		return errors.New("state path is not a directory")
	}
	descriptor, err := windows.GetNamedSecurityInfo(dir, windows.SE_FILE_OBJECT, windows.OWNER_SECURITY_INFORMATION)
	if err != nil {
		return err
	}
	owner, _, err := descriptor.Owner()
	if err != nil {
		return err
	}
	if !isTrustedOwner(owner) {
		return errors.New("state directory is not owned by SYSTEM or Administrators")
	}
	return nil
}

func lockStateDir(dir string) error {
	descriptor, err := windows.SecurityDescriptorFromString(stateDirSDDL)
	if err != nil {
		return err
	}
	acl, _, err := descriptor.DACL()
	if err != nil {
		return err
	}
	return windows.SetNamedSecurityInfo(dir, windows.SE_FILE_OBJECT,
		windows.DACL_SECURITY_INFORMATION|windows.PROTECTED_DACL_SECURITY_INFORMATION, nil, nil, acl, nil)
}

func ensureStateDir(dir string) error {
	if _, err := os.Lstat(dir); errors.Is(err, fs.ErrNotExist) {
		if err := os.MkdirAll(dir, 0o700); err != nil {
			return err
		}
	}
	if err := verifyStateDir(dir); err != nil {
		return fmt.Errorf("refusing state directory %s: %w", dir, err)
	}
	return lockStateDir(dir)
}
