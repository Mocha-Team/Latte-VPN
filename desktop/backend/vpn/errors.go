package vpn

import (
	"errors"
	"fmt"
	"net/http"
	"time"

	"latte-vpn/backend/api"
)

const (
	CodeNotSignedIn     = "not_signed_in"
	CodeUnauthorized    = "unauthorized"
	CodeHelperMissing   = "helper_missing"
	CodeHelperOutdated  = "helper_outdated"
	CodeBlocked         = "blocked"
	CodeNetwork         = "network"
	CodeTunnelFailed    = "tunnel_failed"
	CodeStorage         = "storage"
	CodeInvalidNode     = "invalid_location"
	CodeDisconnect      = "disconnect_failed"
	CodeRateLimited     = "rate_limited"
	CodeHelperUntrusted = "helper_untrusted_location"
	CodeInvalidConfig   = "invalid_config"
	CodeProfileNotFound = "profile_not_found"
)

var apiMessages = map[string]string{
	"vpn_disabled":     "The VPN is not enabled for this account.",
	"device_limit":     "You already have 5 devices registered. Remove one on the website and try again.",
	"duplicate_name":   "A device with this name is already registered. Remove it on the website or rename this device.",
	"duplicate_key":    "This device key is already registered. Try again.",
	"node_unavailable": "That location is unavailable right now, try another one",
	"node_full":        "That location is full right now, try another one",
	"invalid_request":  "The server rejected the request. Update the app and try again.",
	"device_not_found": "This device is no longer registered. Connect again to register it.",
}

type Error struct {
	Code    string
	Message string
}

func (e *Error) Error() string {
	return e.Code + ": " + e.Message
}

type ErrorEvent struct {
	Code    string `json:"code"`
	Message string `json:"message"`
}

type BlockedEvent struct {
	UsageInfo
	Disconnected bool `json:"disconnected"`
}

func newError(code, message string) *Error {
	return &Error{Code: code, Message: message}
}

func blockedError(u api.Usage) *Error {
	return newError(CodeBlocked, "Weekly data limit reached. Resets "+u.ResetsAt.UTC().Format(time.RFC3339))
}

func hasCode(err error, code string) bool {
	var apiErr *api.Error
	return errors.As(err, &apiErr) && apiErr.Code == code
}

func mapError(err error) error {
	var own *Error
	if errors.As(err, &own) {
		return own
	}
	var apiErr *api.Error
	if !errors.As(err, &apiErr) {
		return newError(CodeNetwork, "Could not reach Mocha. Check your connection.")
	}
	if apiErr.Status == http.StatusTooManyRequests {
		return newError(CodeRateLimited, "Too many requests. Wait a moment and try again.")
	}
	if apiErr.Status == 401 {
		return newError(CodeUnauthorized, "Key not recognised. Use a VPN app key from mocha.my/api-keys.")
	}
	if message, ok := apiMessages[apiErr.Code]; ok {
		return newError(apiErr.Code, message)
	}
	code := apiErr.Code
	if code == "" {
		code = "server_error"
	}
	return newError(code, fmt.Sprintf("Request failed (%d).", apiErr.Status))
}
