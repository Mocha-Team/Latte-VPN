//go:build windows

package updater

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"runtime"

	"golang.org/x/sys/windows"
)

var errFileChanged = errors.New("update file changed after verification")

func PlatformAsset() (string, bool) {
	return windowsAsset, runtime.GOARCH == "amd64"
}

func Install(client *http.Client, result CheckResult, maxBytes int64) (err error) {
	dir, err := os.MkdirTemp("", "latte-vpn-update-*")
	if err != nil {
		return err
	}
	defer func() {
		if err != nil {
			os.RemoveAll(dir)
		}
	}()
	path := filepath.Join(dir, filepath.Base(result.Asset.Name))
	digest, err := Download(client, result, path, maxBytes, PublicKey)
	if err != nil {
		return err
	}
	return Apply(path, digest)
}

func Apply(path, digest string) error {
	file, err := openLocked(path)
	if err != nil {
		return err
	}
	defer file.Close()
	if err := verify(file, digest); err != nil {
		return err
	}
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	return launchElevated(path, "/S /D="+filepath.Dir(exe))
}

func verify(file *os.File, digest string) error {
	if _, err := file.Seek(0, io.SeekStart); err != nil {
		return err
	}
	hash := sha256.New()
	if _, err := io.Copy(hash, file); err != nil {
		return err
	}
	if hex.EncodeToString(hash.Sum(nil)) != digest {
		return errFileChanged
	}
	return nil
}

func launchElevated(path, args string) error {
	if _, err := os.Stat(path); err != nil {
		return err
	}
	verb, err := windows.UTF16PtrFromString("runas")
	if err != nil {
		return err
	}
	file, err := windows.UTF16PtrFromString(path)
	if err != nil {
		return err
	}
	params, err := windows.UTF16PtrFromString(args)
	if err != nil {
		return err
	}
	dir, err := windows.UTF16PtrFromString(filepath.Dir(path))
	if err != nil {
		return err
	}
	return windows.ShellExecute(0, verb, file, params, dir, windows.SW_SHOWNORMAL)
}
