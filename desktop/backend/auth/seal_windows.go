//go:build windows

package auth

import (
	"encoding/base64"
	"errors"
	"strings"
	"unsafe"

	"golang.org/x/sys/windows"
)

const sealedPrefix = "dpapi1:"

var sealEntropy = []byte(service)

func blobOf(data []byte) *windows.DataBlob {
	if len(data) == 0 {
		return &windows.DataBlob{}
	}
	return &windows.DataBlob{Size: uint32(len(data)), Data: &data[0]}
}

func takeBlob(blob windows.DataBlob) []byte {
	out := append([]byte(nil), unsafe.Slice(blob.Data, blob.Size)...)
	_, _ = windows.LocalFree(windows.Handle(unsafe.Pointer(blob.Data)))
	return out
}

func sealSecret(value string) ([]byte, error) {
	var out windows.DataBlob
	if err := windows.CryptProtectData(blobOf([]byte(value)), nil, blobOf(sealEntropy), 0, nil, windows.CRYPTPROTECT_UI_FORBIDDEN, &out); err != nil {
		return nil, err
	}
	return []byte(sealedPrefix + base64.StdEncoding.EncodeToString(takeBlob(out))), nil
}

func openSecret(raw []byte) (string, error) {
	text := strings.TrimSpace(string(raw))
	encoded, sealed := strings.CutPrefix(text, sealedPrefix)
	if !sealed {
		return text, nil
	}
	blob, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil {
		return "", err
	}
	if len(blob) == 0 {
		return "", errors.New("empty sealed secret")
	}
	var out windows.DataBlob
	if err := windows.CryptUnprotectData(blobOf(blob), nil, blobOf(sealEntropy), 0, nil, windows.CRYPTPROTECT_UI_FORBIDDEN, &out); err != nil {
		return "", err
	}
	return string(takeBlob(out)), nil
}
