package api

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"time"
)

const DefaultBaseURL = "https://api.mocha.my"

var allowedHosts = []string{"api.mocha.my", "mocha.my"}

const maxBody = 1 << 20

type Error struct {
	Status int
	Code   string
}

func (e *Error) Error() string {
	if e.Code == "" {
		return fmt.Sprintf("api %d", e.Status)
	}
	return fmt.Sprintf("api %d: %s", e.Status, e.Code)
}

type Location struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	CountryCode string `json:"countryCode"`
	Online      bool   `json:"online"`
}

type Usage struct {
	UsedBytes  int64     `json:"usedBytes"`
	LimitBytes *int64    `json:"limitBytes"`
	ResetsAt   time.Time `json:"resetsAt"`
	Blocked    bool      `json:"blocked"`
}

type Device struct {
	ID        string    `json:"id"`
	Name      string    `json:"name"`
	Platform  string    `json:"platform"`
	NodeID    string    `json:"nodeId"`
	Address   string    `json:"address"`
	CreatedAt time.Time `json:"createdAt"`
}

type DeviceConfig struct {
	Address         string   `json:"address"`
	DNS             []string `json:"dns"`
	ServerPublicKey string   `json:"serverPublicKey"`
	Endpoint        string   `json:"endpoint"`
	AllowedIPs      []string `json:"allowedIps"`
	MTU             int      `json:"mtu"`
	Keepalive       int      `json:"keepalive"`
}

type CrashReport struct {
	Platform   string `json:"platform"`
	AppVersion string `json:"appVersion"`
	Message    string `json:"message"`
	Stack      string `json:"stack,omitempty"`
}

type deviceResult struct {
	Device Device       `json:"device"`
	Config DeviceConfig `json:"config"`
}

type Client struct {
	baseURL string
	apiKey  func() string
	http    *http.Client
	ipv4    *http.Client
}

func New(baseURL string, apiKey func() string, httpClient *http.Client) (*Client, error) {
	baseURL = strings.TrimRight(strings.TrimSpace(baseURL), "/")
	if baseURL == "" {
		baseURL = DefaultBaseURL
	}
	parsed, err := url.Parse(baseURL)
	if err != nil || parsed.Host == "" {
		return nil, errors.New("invalid base url")
	}
	if !(parsed.Scheme == "http" && isLoopback(parsed.Hostname())) {
		if parsed.Scheme != "https" {
			return nil, errors.New("base url must use https")
		}
		if !slices.Contains(allowedHosts, parsed.Hostname()) {
			return nil, errors.New("base url host is not allowed")
		}
	}
	if httpClient == nil {
		httpClient = &http.Client{Timeout: 30 * time.Second, CheckRedirect: sameOriginOnly}
	}
	return &Client{baseURL: baseURL, apiKey: apiKey, http: httpClient, ipv4: ipv4Only(httpClient)}, nil
}

func ipv4Only(base *http.Client) *http.Client {
	transport := http.DefaultTransport.(*http.Transport).Clone()
	transport.DisableKeepAlives = true
	transport.DialContext = func(ctx context.Context, _, address string) (net.Conn, error) {
		var dialer net.Dialer
		return dialer.DialContext(ctx, "tcp4", address)
	}
	client := *base
	client.Transport = transport
	return &client
}

func sameOriginOnly(req *http.Request, via []*http.Request) error {
	first := via[0].URL
	if req.URL.Scheme != first.Scheme || req.URL.Host != first.Host {
		return errors.New("redirect to a different origin refused")
	}
	if len(via) >= 10 {
		return errors.New("too many redirects")
	}
	return nil
}

func isLoopback(host string) bool {
	if host == "localhost" {
		return true
	}
	ip := net.ParseIP(host)
	return ip != nil && ip.IsLoopback()
}

func (c *Client) do(ctx context.Context, method, path string, in, out any) error {
	var body io.Reader
	if in != nil {
		raw, err := json.Marshal(in)
		if err != nil {
			return err
		}
		body = bytes.NewReader(raw)
	}
	req, err := http.NewRequestWithContext(ctx, method, c.baseURL+path, body)
	if err != nil {
		return err
	}
	req.Close = true
	req.Header.Set("Authorization", "Bearer "+c.apiKey())
	req.Header.Set("Accept", "application/json")
	if in != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	resp, err := c.http.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(resp.Body, maxBody+1))
	if err != nil {
		return err
	}
	if len(raw) > maxBody {
		return fmt.Errorf("response too large")
	}
	if resp.StatusCode < 200 || resp.StatusCode > 299 {
		var payload struct {
			Error string `json:"error"`
		}
		_ = json.Unmarshal(raw, &payload)
		return &Error{Status: resp.StatusCode, Code: payload.Error}
	}
	if out == nil {
		return nil
	}
	return json.Unmarshal(raw, out)
}

func (c *Client) Locations(ctx context.Context) ([]Location, error) {
	var out struct {
		Locations []Location `json:"locations"`
	}
	err := c.do(ctx, http.MethodGet, "/api/vpn/locations", nil, &out)
	return out.Locations, err
}

func (c *Client) ReportCrash(ctx context.Context, report CrashReport) error {
	return c.do(ctx, http.MethodPost, "/api/vpn/crash", report, nil)
}

func (c *Client) Ping(ctx context.Context) (time.Duration, error) {
	u, err := url.Parse(c.baseURL)
	if err != nil {
		return 0, err
	}
	port := u.Port()
	if port == "" {
		port = "443"
		if u.Scheme == "http" {
			port = "80"
		}
	}
	address := net.JoinHostPort(u.Hostname(), port)
	dialer := net.Dialer{Timeout: 3 * time.Second}
	best := time.Duration(-1)
	for range 3 {
		started := time.Now()
		conn, err := dialer.DialContext(ctx, "tcp", address)
		if err != nil {
			if best < 0 {
				return 0, err
			}
			break
		}
		elapsed := time.Since(started)
		conn.Close()
		if best < 0 || elapsed < best {
			best = elapsed
		}
	}
	return best, nil
}

func (c *Client) PublicIP(ctx context.Context) (string, error) {
	var out struct {
		IP string `json:"ip"`
	}
	v4 := *c
	v4.http = c.ipv4
	err := v4.do(ctx, http.MethodGet, "/api/vpn/ip", nil, &out)
	return out.IP, err
}

func (c *Client) Usage(ctx context.Context) (Usage, error) {
	var out Usage
	err := c.do(ctx, http.MethodGet, "/api/vpn/usage", nil, &out)
	return out, err
}

func (c *Client) Devices(ctx context.Context) ([]Device, error) {
	var out struct {
		Devices []Device `json:"devices"`
	}
	err := c.do(ctx, http.MethodGet, "/api/vpn/devices", nil, &out)
	return out.Devices, err
}

func (c *Client) RegisterDevice(ctx context.Context, name, platform, publicKey, nodeID string) (Device, DeviceConfig, error) {
	var out deviceResult
	err := c.do(ctx, http.MethodPost, "/api/vpn/devices", map[string]string{
		"name":      name,
		"platform":  platform,
		"publicKey": publicKey,
		"nodeId":    nodeID,
	}, &out)
	return out.Device, out.Config, err
}

func (c *Client) MoveDevice(ctx context.Context, id, nodeID string) (Device, DeviceConfig, error) {
	var out deviceResult
	err := c.do(ctx, http.MethodPatch, "/api/vpn/devices/"+url.PathEscape(id), map[string]string{"nodeId": nodeID}, &out)
	return out.Device, out.Config, err
}

func (c *Client) DeleteDevice(ctx context.Context, id string) error {
	return c.do(ctx, http.MethodDelete, "/api/vpn/devices/"+url.PathEscape(id), nil, nil)
}
