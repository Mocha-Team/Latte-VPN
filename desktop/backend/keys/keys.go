package keys

import "golang.zx2c4.com/wireguard/wgctrl/wgtypes"

func Generate() (privateKey, publicKey string, err error) {
	key, err := wgtypes.GeneratePrivateKey()
	if err != nil {
		return "", "", err
	}
	return key.String(), key.PublicKey().String(), nil
}
