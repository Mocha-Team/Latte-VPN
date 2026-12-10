package main

import (
	"crypto/ed25519"
	"encoding/base64"
	"errors"
	"fmt"
	"os"

	"latte-vpn/backend/updater"
)

const signingKeyEnv = "UPDATE_SIGNING_KEY"

func generate() (string, string, error) {
	pub, priv, err := ed25519.GenerateKey(nil)
	if err != nil {
		return "", "", err
	}
	return base64.StdEncoding.EncodeToString(pub), base64.StdEncoding.EncodeToString(priv), nil
}

func sign(path, version, encodedKey, publicKey string) error {
	if version == "" {
		return errors.New("a release version is required")
	}
	raw, err := base64.StdEncoding.DecodeString(encodedKey)
	if err != nil || len(raw) != ed25519.PrivateKeySize {
		return errors.New(signingKeyEnv + " is not a base64 ed25519 private key")
	}
	sums, err := os.ReadFile(path)
	if err != nil {
		return err
	}
	signature := []byte(base64.StdEncoding.EncodeToString(ed25519.Sign(ed25519.PrivateKey(raw), updater.SignedMessage(version, sums))) + "\n")
	if publicKey != "" {
		if err := updater.VerifySignature(version, sums, signature, publicKey); err != nil {
			return fmt.Errorf("signing key does not match the public key: %w", err)
		}
	}
	return os.WriteFile(path+".sig", signature, 0o644)
}

func run(args []string) error {
	if len(args) == 1 && args[0] == "gen" {
		pub, priv, err := generate()
		if err != nil {
			return err
		}
		fmt.Println("public:", pub)
		fmt.Println("private:", priv)
		return nil
	}
	if len(args) == 4 && args[0] == "sign" && args[2] == "--version" {
		return sign(args[1], args[3], os.Getenv(signingKeyEnv), os.Getenv("UPDATE_PUBLIC_KEY"))
	}
	return errors.New("usage: updatekey gen | updatekey sign <file> --version <x.y.z>")
}

func main() {
	if err := run(os.Args[1:]); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
