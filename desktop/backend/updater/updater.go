package updater

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
)

var (
	Version   = "dev"
	Repo      = "OWNER/latte-vpn"
	PublicKey = ""
)

const (
	SumsName     = "SHA256SUMS"
	SigName      = "SHA256SUMS.sig"
	maxFeedBytes = 1 << 20
	maxRedirects = 5
	assetTimeout = 30 * time.Minute
	metaTimeout  = 30 * time.Second
	userAgent    = "latte-vpn-updater"
	feedFormat   = "https://api.github.com/repos/%s/releases?per_page=30"
	windowsAsset = "latte-vpn-windows-amd64-setup.exe"
	tagPrefix    = "windows-v"
)

var trustedHosts = []string{
	"github.com",
	"objects.githubusercontent.com",
	"release-assets.githubusercontent.com",
	"github-releases.githubusercontent.com",
}

type Asset struct {
	Name string `json:"name"`
	URL  string `json:"url"`
}

type CheckResult struct {
	Available bool   `json:"available"`
	Version   string `json:"version"`
	Notes     string `json:"notes"`
	Asset     Asset  `json:"asset"`
	SumsURL   string `json:"sumsUrl"`
	SigURL    string `json:"sigUrl"`
}

type release struct {
	TagName    string `json:"tag_name"`
	Body       string `json:"body"`
	Draft      bool   `json:"draft"`
	Prerelease bool   `json:"prerelease"`
	Assets     []struct {
		Name string `json:"name"`
		URL  string `json:"browser_download_url"`
	} `json:"assets"`
}

func FeedURL() string {
	return fmt.Sprintf(feedFormat, Repo)
}

func NewHTTPClient() *http.Client {
	return &http.Client{Timeout: assetTimeout, CheckRedirect: redirectPolicy}
}

func redirectPolicy(req *http.Request, via []*http.Request) error {
	if len(via) >= maxRedirects {
		return errors.New("too many redirects")
	}
	if req.URL.Scheme != "https" || !hostAllowed(via[0].URL.Host, req.URL.Host) {
		return fmt.Errorf("redirect to %s refused", req.URL.Host)
	}
	return nil
}

func hostAllowed(origin, host string) bool {
	host = strings.ToLower(host)
	if host == strings.ToLower(origin) {
		return true
	}
	for _, trusted := range trustedHosts {
		if host == trusted {
			return true
		}
	}
	return false
}

func httpsURL(raw string) (*url.URL, error) {
	parsed, err := url.Parse(strings.TrimSpace(raw))
	if err != nil {
		return nil, err
	}
	if parsed.Scheme != "https" || parsed.Host == "" {
		return nil, errors.New("refusing non https url")
	}
	return parsed, nil
}

func stripV(v string) string {
	return strings.TrimSpace(strings.TrimPrefix(strings.TrimSpace(v), "v"))
}

func parseStable(v string) ([]int, bool) {
	v = stripV(v)
	if v == "" || strings.Contains(v, "-") {
		return nil, false
	}
	parts := strings.Split(v, ".")
	nums := make([]int, 0, len(parts))
	for _, p := range parts {
		n, err := strconv.Atoi(p)
		if err != nil || n < 0 {
			return nil, false
		}
		nums = append(nums, n)
	}
	return nums, true
}

func UpdateAvailable(current, latest string) bool {
	cur, ok := parseStable(current)
	if !ok {
		return false
	}
	lat, ok := parseStable(latest)
	if !ok {
		return false
	}
	for i := 0; i < max(len(cur), len(lat)); i++ {
		var c, l int
		if i < len(cur) {
			c = cur[i]
		}
		if i < len(lat) {
			l = lat[i]
		}
		if l != c {
			return l > c
		}
	}
	return false
}

func releaseVersion(r release) string {
	version, ok := strings.CutPrefix(r.TagName, tagPrefix)
	if !ok {
		return ""
	}
	return version
}

func newestRelease(releases []release, current string) (newest release, found bool) {
	for _, candidate := range releases {
		version := releaseVersion(candidate)
		if !candidate.Draft && !candidate.Prerelease && UpdateAvailable(current, version) {
			newest, found, current = candidate, true, version
		}
	}
	return newest, found
}

func newRequest(ctx context.Context, rawURL string) (*http.Request, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, rawURL, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", userAgent)
	return req, nil
}

func Check(client *http.Client, feedURL, current, assetName string) (CheckResult, error) {
	feed, err := httpsURL(feedURL)
	if err != nil {
		return CheckResult{}, err
	}
	ctx, cancel := context.WithTimeout(context.Background(), metaTimeout)
	defer cancel()
	req, err := newRequest(ctx, feed.String())
	if err != nil {
		return CheckResult{}, err
	}
	req.Header.Set("Accept", "application/vnd.github+json")
	resp, err := client.Do(req)
	if err != nil {
		return CheckResult{}, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return CheckResult{}, fmt.Errorf("update check %d", resp.StatusCode)
	}
	var releases []release
	if err := json.NewDecoder(http.MaxBytesReader(nil, resp.Body, maxFeedBytes)).Decode(&releases); err != nil {
		return CheckResult{}, err
	}
	rel, found := newestRelease(releases, current)
	if !found {
		return CheckResult{}, nil
	}
	result := CheckResult{Version: releaseVersion(rel), Notes: strings.TrimSpace(rel.Body)}
	for _, a := range rel.Assets {
		switch a.Name {
		case assetName:
			result.Asset = Asset{Name: a.Name, URL: a.URL}
		case SumsName:
			result.SumsURL = a.URL
		case SigName:
			result.SigURL = a.URL
		}
	}
	if result.Asset.URL == "" {
		return CheckResult{}, nil
	}
	if result.SumsURL == "" {
		return CheckResult{}, errors.New("release has no checksum file")
	}
	if result.SigURL == "" {
		return CheckResult{}, errors.New("release has no checksum signature")
	}
	for _, raw := range []string{result.Asset.URL, result.SumsURL, result.SigURL} {
		parsed, err := httpsURL(raw)
		if err != nil {
			return CheckResult{}, err
		}
		if !hostAllowed(feed.Host, parsed.Host) {
			return CheckResult{}, fmt.Errorf("release asset host %s not allowed", parsed.Host)
		}
	}
	result.Available = true
	return result, nil
}
