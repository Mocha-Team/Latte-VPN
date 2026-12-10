package tunnel

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"io"
	"io/fs"
	"net"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

var ErrUntrustedLocation = errors.New("Install Latte VPN with the installer before enabling the VPN service")

func runHelperLoop(ctx context.Context, ln net.Listener, driver Manager, hasStaleState bool) error {
	if hasStaleState {
		driver.Down()
	}
	served := make(chan error, 1)
	go func() { served <- Serve(ln, driver) }()
	select {
	case err := <-served:
		closeDriver(driver)
		return err
	case <-ctx.Done():
		ln.Close()
		<-served
		return closeDriver(driver)
	}
}

func closeDriver(driver Manager) error {
	if closer, ok := driver.(io.Closer); ok {
		return closer.Close()
	}
	return driver.Down()
}

func sha256File(path string) (string, error) {
	file, err := os.Open(path)
	if err != nil {
		return "", err
	}
	defer file.Close()
	hash := sha256.New()
	if _, err := io.Copy(hash, file); err != nil {
		return "", err
	}
	return hex.EncodeToString(hash.Sum(nil)), nil
}

func validExePath(path string) error {
	if !filepath.IsAbs(path) {
		return errors.New("executable path must be absolute")
	}
	if strings.ContainsAny(path, "\r\n\x00\"'`") {
		return errors.New("executable path contains unsupported characters")
	}
	return nil
}

type fileStamp struct {
	modTime time.Time
	size    int64
	digest  string
}

var (
	digestMu     sync.Mutex
	digestStamps = map[string]fileStamp{}
)

func cachedDigest(path string) (string, error) {
	info, err := os.Stat(path)
	if err != nil {
		return "", err
	}
	digestMu.Lock()
	defer digestMu.Unlock()
	if stamp, ok := digestStamps[path]; ok && stamp.size == info.Size() && stamp.modTime.Equal(info.ModTime()) {
		return stamp.digest, nil
	}
	digest, err := sha256File(path)
	if err != nil {
		return "", err
	}
	digestStamps[path] = fileStamp{modTime: info.ModTime(), size: info.Size(), digest: digest}
	return digest, nil
}

func filesMatch(runningPath, installedPath string) (bool, error) {
	installed, err := cachedDigest(installedPath)
	if errors.Is(err, fs.ErrNotExist) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	running, err := cachedDigest(runningPath)
	if err != nil {
		return false, err
	}
	return running == installed, nil
}

func HelperCurrent() (bool, error) {
	exe, err := os.Executable()
	if err != nil {
		return false, err
	}
	installed, err := installedHelperPath()
	if err != nil {
		return false, err
	}
	return filesMatch(exe, installed)
}
