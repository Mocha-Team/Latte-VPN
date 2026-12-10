package updater

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"strings"
)

const (
	MaxAssetBytes = 512 << 20
	maxSumsBytes  = 1 << 20
)

func checksumFor(sums []byte, name string) (string, error) {
	for _, line := range strings.Split(string(sums), "\n") {
		fields := strings.Fields(line)
		if len(fields) != 2 || strings.TrimPrefix(fields[1], "*") != name {
			continue
		}
		digest := strings.ToLower(fields[0])
		if raw, err := hex.DecodeString(digest); err != nil || len(raw) != sha256.Size {
			return "", errors.New("malformed checksum")
		}
		return digest, nil
	}
	return "", fmt.Errorf("no checksum for %s", name)
}

func fetch(ctx context.Context, client *http.Client, rawURL string) (*http.Response, error) {
	if _, err := httpsURL(rawURL); err != nil {
		return nil, err
	}
	req, err := newRequest(ctx, rawURL)
	if err != nil {
		return nil, err
	}
	resp, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	if resp.StatusCode != http.StatusOK {
		resp.Body.Close()
		return nil, fmt.Errorf("download %d", resp.StatusCode)
	}
	return resp, nil
}

func fetchSmall(client *http.Client, rawURL string) ([]byte, error) {
	ctx, cancel := context.WithTimeout(context.Background(), metaTimeout)
	defer cancel()
	resp, err := fetch(ctx, client, rawURL)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(resp.Body, maxSumsBytes+1))
	if err != nil {
		return nil, err
	}
	if len(raw) > maxSumsBytes {
		return nil, errors.New("checksum file too large")
	}
	return raw, nil
}

func Download(client *http.Client, result CheckResult, dest string, maxBytes int64, publicKey string) (digest string, err error) {
	sums, err := fetchSmall(client, result.SumsURL)
	if err != nil {
		return "", err
	}
	sig, err := fetchSmall(client, result.SigURL)
	if err != nil {
		return "", err
	}
	if err := VerifySignature(result.Version, sums, sig, publicKey); err != nil {
		return "", err
	}
	want, err := checksumFor(sums, result.Asset.Name)
	if err != nil {
		return "", err
	}
	resp, err := fetch(context.Background(), client, result.Asset.URL)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	if resp.ContentLength > maxBytes {
		return "", errors.New("update is too large")
	}
	out, err := os.OpenFile(dest, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)
	if err != nil {
		return "", err
	}
	defer func() {
		out.Close()
		if err != nil {
			os.Remove(dest)
		}
	}()
	hash := sha256.New()
	written, err := io.Copy(io.MultiWriter(out, hash), io.LimitReader(resp.Body, maxBytes+1))
	if err != nil {
		return "", err
	}
	if written > maxBytes {
		return "", errors.New("update is too large")
	}
	if err := out.Close(); err != nil {
		return "", err
	}
	digest = hex.EncodeToString(hash.Sum(nil))
	if digest != want {
		return "", errors.New("checksum mismatch")
	}
	return digest, nil
}
