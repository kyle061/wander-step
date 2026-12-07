package releases

import (
	"context"
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
)

type AppReleaseInfo struct {
	TagName        string `json:"tagName"`
	Name           string `json:"name"`
	Version        string `json:"version"`
	BuildCode      int    `json:"buildCode"`
	ReleaseNotes   string `json:"releaseNotes"`
	PublishedAt    string `json:"publishedAt,omitempty"`
	ReleasePageURL string `json:"releasePageUrl"`
	AndroidApkURL  string `json:"androidApkUrl"`
	AndroidApkName string `json:"androidApkName"`
	AndroidApkSize int64  `json:"androidApkSize"`
	IosIpaURL      string `json:"iosIpaUrl"`
	IosIpaName     string `json:"iosIpaName"`
}

type Service struct {
	repo       string
	httpClient *http.Client
	mu         sync.RWMutex
	cacheTime  time.Time
	cached     *AppReleaseInfo
}

func NewService(dataDir string) *Service {
	repo := strings.TrimSpace(os.Getenv("GITHUB_REPO"))
	if repo == "" {
		repo = "kyle061/wander-step"
	}
	// Clean any old server-stored release binaries per user requirement:
	// packages are stored in GitHub Releases unless explicitly requested on server later.
	cleanupLocalReleases(filepath.Join(dataDir, "releases"))

	return &Service{
		repo:       repo,
		httpClient: &http.Client{Timeout: 10 * time.Second},
	}
}

func cleanupLocalReleases(dir string) {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return
	}
	for _, e := range entries {
		name := strings.ToLower(e.Name())
		if strings.HasSuffix(name, ".apk") || strings.HasSuffix(name, ".ipa") || name == "latest.json" {
			_ = os.Remove(filepath.Join(dir, e.Name()))
		}
	}
}

type ghRelease struct {
	TagName     string `json:"tag_name"`
	Name        string `json:"name"`
	Body        string `json:"body"`
	PublishedAt string `json:"published_at"`
	CreatedAt   string `json:"created_at"`
	HTMLURL     string `json:"html_url"`
	Assets      []struct {
		Name               string `json:"name"`
		Size               int64  `json:"size"`
		BrowserDownloadURL string `json:"browser_download_url"`
	} `json:"assets"`
}

var (
	verRe   = regexp.MustCompile(`v?(\d+\.\d+\.\d+)`)
	buildRe = regexp.MustCompile(`(?i)-(?:b|r)(\d+)`)
)

func (s *Service) parseRelease(rel *ghRelease) *AppReleaseInfo {
	if rel == nil {
		return nil
	}
	var apkURL, apkName, ipaURL, ipaName string
	var apkSize int64
	for _, a := range rel.Assets {
		lower := strings.ToLower(a.Name)
		if strings.HasSuffix(lower, ".apk") && apkURL == "" {
			apkURL = a.BrowserDownloadURL
			apkName = a.Name
			apkSize = a.Size
		} else if (strings.HasSuffix(lower, ".ipa") || strings.HasSuffix(lower, ".tar.gz")) && ipaURL == "" {
			ipaURL = a.BrowserDownloadURL
			ipaName = a.Name
		}
	}

	version := "1.0.0"
	if m := verRe.FindStringSubmatch(apkName); len(m) >= 2 {
		version = m[1]
	} else if m := verRe.FindStringSubmatch(rel.TagName); len(m) >= 2 {
		version = m[1]
	}

	buildCode := 0
	for _, src := range []string{apkName, ipaName, rel.TagName} {
		if m := buildRe.FindStringSubmatch(src); len(m) >= 2 {
			if n, err := strconv.Atoi(m[1]); err == nil {
				buildCode = n
				break
			}
		}
	}

	pub := rel.PublishedAt
	if pub == "" {
		pub = rel.CreatedAt
	}
	pageURL := rel.HTMLURL
	if pageURL == "" {
		pageURL = "https://github.com/" + s.repo + "/releases"
	}
	name := rel.Name
	if name == "" {
		name = rel.TagName
	}

	return &AppReleaseInfo{
		TagName:        rel.TagName,
		Name:           name,
		Version:        version,
		BuildCode:      buildCode,
		ReleaseNotes:   strings.TrimSpace(rel.Body),
		PublishedAt:    pub,
		ReleasePageURL: pageURL,
		AndroidApkURL:  apkURL,
		AndroidApkName: apkName,
		AndroidApkSize: apkSize,
		IosIpaURL:      ipaURL,
		IosIpaName:     ipaName,
	}
}

func (s *Service) GetLatestRelease(ctx context.Context, force bool) (*AppReleaseInfo, bool, error) {
	if !force {
		s.mu.RLock()
		if s.cached != nil && time.Since(s.cacheTime) < 3*time.Minute {
			c := *s.cached
			s.mu.RUnlock()
			return &c, true, nil
		}
		s.mu.RUnlock()
	}

	fetchGH := func(endpoint string) (*http.Response, error) {
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
		if err != nil {
			return nil, err
		}
		req.Header.Set("Accept", "application/vnd.github+json")
		req.Header.Set("User-Agent", "WanderStep-GoServer/2.0")
		if tok := strings.TrimSpace(os.Getenv("GITHUB_TOKEN")); tok != "" {
			req.Header.Set("Authorization", "Bearer "+tok)
		}
		return s.httpClient.Do(req)
	}

	var rel *ghRelease
	if resp, err := fetchGH("https://api.github.com/repos/" + s.repo + "/releases/latest"); err == nil {
		if resp.StatusCode == http.StatusOK {
			var r ghRelease
			if json.NewDecoder(resp.Body).Decode(&r) == nil && r.TagName != "" {
				rel = &r
			}
		}
		resp.Body.Close()
	}

	if rel == nil {
		if resp, err := fetchGH("https://api.github.com/repos/" + s.repo + "/releases?per_page=1"); err == nil {
			if resp.StatusCode == http.StatusOK {
				var list []ghRelease
				if json.NewDecoder(resp.Body).Decode(&list) == nil && len(list) > 0 {
					rel = &list[0]
				}
			}
			resp.Body.Close()
		}
	}

	parsed := s.parseRelease(rel)
	if parsed != nil {
		s.mu.Lock()
		s.cached = parsed
		s.cacheTime = time.Now()
		s.mu.Unlock()
		return parsed, false, nil
	}

	s.mu.RLock()
	fallback := s.cached
	s.mu.RUnlock()
	return fallback, fallback != nil, nil
}
