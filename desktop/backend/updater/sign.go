package updater

import (
	"crypto/ed25519"
	"encoding/base64"
	"errors"
	"strings"
)

func decodeBase64(text string) ([]byte, error) {
	return base64.StdEncoding.DecodeString(strings.TrimSpace(text))
}

func SignedMessage(version string, sums []byte) []byte {
	message := []byte("latte-vpn-release\n" + version + "\n")
	return append(message, sums...)
}

func VerifySignature(version string, sums, signature []byte, publicKey string) error {
	if strings.TrimSpace(version) == "" {
		return errors.New("update version is missing")
	}
	if strings.TrimSpace(publicKey) == "" {
		return errors.New("updates are disabled in this build")
	}
	key, err := decodeBase64(publicKey)
	if err != nil || len(key) != ed25519.PublicKeySize {
		return errors.New("update public key is invalid")
	}
	sig, err := decodeBase64(string(signature))
	if err != nil || len(sig) != ed25519.SignatureSize {
		return errors.New("update signature is malformed")
	}
	if !ed25519.Verify(key, SignedMessage(version, sums), sig) {
		return errors.New("update signature does not match")
	}
	return nil
}
