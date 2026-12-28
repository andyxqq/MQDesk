package main

import (
	"context"
	"crypto/ed25519"
	"crypto/x509"
	_ "embed"
	"encoding/hex"
	"encoding/json"
	"encoding/pem"
	"errors"
	"io"
	"net/url"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/egoist/mygo"
)

const releasesURL = "https://github.com/andyxqq/MQDesk/releases"
const latestURL = "https://api.github.com/repos/andyxqq/MQDesk/releases/latest"

//go:embed frontend/package.json
var packageJSON []byte

//go:embed packaging/update-public-key.pem
var updatePublicKey []byte

func publicKey() ed25519.PublicKey {
	block, _ := pem.Decode(updatePublicKey)
	if block == nil || block.Type != "PUBLIC KEY" {
		return nil
	}
	k, _ := x509.ParsePKIXPublicKey(block.Bytes)
	key, _ := k.(ed25519.PublicKey)
	return key
}

type UpdateInfo struct {
	Version     string `json:"version"`
	Notes       string `json:"notes"`
	Size        int64  `json:"size"`
	Portable    bool   `json:"portable"`
	Installable bool   `json:"installable"`
}

func versionParts(v string) []int {
	parts := strings.Split(v, ".")
	if len(parts) != 3 {
		return nil
	}
	var result []int
	for _, s := range parts {
		n, err := strconv.ParseUint(s, 10, 16)
		if err != nil || strconv.FormatUint(n, 10) != s {
			return nil
		}
		result = append(result, int(n))
	}
	return result
}

func setupName(version string) string { return "MQDesk-" + version + "-Setup-x64.exe" }

func assetName(version string, portable bool) string {
	if runtime.GOOS == "darwin" {
		arch := runtime.GOARCH
		if arch == "amd64" {
			arch = "x64"
		}
		return "MQDesk-" + version + "-macOS-" + arch + ".dmg"
	}
	if portable {
		return "MQDesk-" + version + "-Standalone-x64.zip"
	}
	return setupName(version)
}

func readUpdate(ctx context.Context, url string, limit int64) ([]byte, error) {
	res, err := openAsset(ctx, updateClient(0), url, 0, 0)
	if err != nil {
		return nil, err
	}
	body := res.Body
	defer body.Close()
	b, err := io.ReadAll(io.LimitReader(body, limit+1))
	if int64(len(b)) > limit {
		return nil, errors.New("oversized release metadata")
	}
	return b, err
}

func safeExternalURL(raw string) (string, error) {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || (u.Scheme != "https" && u.Scheme != "http") || u.Host == "" || u.User != nil {
		return "", errors.New("invalid external url")
	}
	return u.String(), nil
}

func (Desktop) OpenReleases() error { return mygo.Shell.OpenExternal(releasesURL + "/latest") }

func (Desktop) OpenExternal(raw string) error {
	target, err := safeExternalURL(raw)
	if err != nil {
		return err
	}
	return mygo.Shell.OpenExternal(target)
}

func (Desktop) CheckUpdate(ctx context.Context) (UpdateInfo, error) {
	ctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	b, err := readUpdate(ctx, latestURL, 1<<20)
	if err != nil {
		return UpdateInfo{}, err
	}
	var release struct {
		Tag    string `json:"tag_name"`
		Body   string
		Assets []struct {
			Name string
			Size int64
		}
	}
	var current struct{ Version string }
	if json.Unmarshal(b, &release) != nil || json.Unmarshal(packageJSON, &current) != nil || !strings.HasPrefix(release.Tag, "v") {
		return UpdateInfo{}, errors.New("invalid release")
	}
	version := release.Tag[1:]
	next, now := versionParts(version), versionParts(current.Version)
	if next == nil || now == nil {
		return UpdateInfo{}, errors.New("invalid version")
	}
	if slices.Compare(next, now) <= 0 {
		return UpdateInfo{}, nil
	}
	assets := map[string]int64{}
	for _, a := range release.Assets {
		assets[a.Name] = a.Size
	}
	installed := installedDesktop()
	portable := runtime.GOOS == "windows" && !installed
	supported := runtime.GOOS == "windows" && runtime.GOARCH == "amd64" || runtime.GOOS == "darwin" && installed
	size := assets[assetName(version, portable)]
	ok := size > 0 && size <= 512<<20 && assets["SHA256SUMS.txt"] > 0 && assets["SHA256SUMS.txt.sig"] == ed25519.SignatureSize && publicKey() != nil && supported
	return UpdateInfo{version, release.Body, size, portable, ok}, nil
}

func signedDigest(key ed25519.PublicKey, sums, sig []byte, name string) (string, error) {
	if len(key) != ed25519.PublicKeySize || !ed25519.Verify(key, sums, sig) {
		return "", errors.New("invalid update signature")
	}
	for line := range strings.SplitSeq(string(sums), "\n") {
		digest, file, _ := strings.Cut(line, "  ")
		if _, err := hex.DecodeString(digest); file == name && len(digest) == 64 && err == nil {
			return digest, nil
		}
	}
	return "", errors.New("missing installer checksum")
}

func (d Desktop) InstallUpdate(version string, onExit bool) error {
	download.Lock()
	u := download.ready
	if u == nil || u.version != version {
		download.Unlock()
		return errors.New("no verified update")
	}
	u.onExit = true
	download.Unlock()
	if !onExit {
		d.Quit()
	}
	return nil
}

func (d Desktop) installOnExit() error {
	download.Lock()
	if download.cancel != nil {
		download.cancel()
	}
	u := download.ready
	download.ready = nil
	download.Unlock()
	if u == nil || !u.onExit {
		return nil
	}
	f, err := os.Open(u.path)
	if err != nil {
		return err
	}
	err = verifyAsset(f, u.size, u.digest)
	f.Close()
	if err != nil {
		return err
	}
	db, err := d.store.DatabasePath()
	if err != nil {
		return err
	}
	d.scheduler.Close()
	ctx, stop := context.WithTimeout(context.Background(), 5*time.Second)
	defer stop()
	d.mqtt.DisconnectAll(ctx)
	if err = ctx.Err(); err != nil {
		return err
	}
	if err = d.store.BackupBeforeUpdate(context.Background()); err != nil {
		return err
	}
	return startInstaller(u.path, u.digest, db, u.portable)
}

type pendingUpdate struct {
	path, digest, version string
	size                  int64
	portable, onExit      bool
}

var download struct {
	sync.Mutex
	cancel context.CancelFunc
	ready  *pendingUpdate
}

func (Desktop) CancelUpdate() {
	download.Lock()
	defer download.Unlock()
	if download.cancel != nil {
		download.cancel()
	}
	download.ready = nil
}

func (d Desktop) DownloadUpdate(ctx context.Context, version string, ch *mygo.Channel[UpdateProgress]) error {
	download.Lock()
	if download.cancel != nil || download.ready != nil {
		download.Unlock()
		return errors.New("update already running")
	}
	ctx, cancel := context.WithTimeout(ctx, 20*time.Minute)
	download.cancel = cancel
	download.Unlock()
	defer func() { cancel(); download.Lock(); download.cancel = nil; download.Unlock() }()
	var info UpdateInfo
	var name, base, digest string
	err := retryDownload(ctx, ch.Send, func() error {
		var err error
		info, err = d.CheckUpdate(ctx)
		if err != nil {
			return err
		}
		if !info.Installable || info.Version != version {
			return errors.New("release changed or unavailable")
		}
		base = releasesURL + "/download/v" + version + "/"
		name = assetName(version, info.Portable)
		meta, stop := context.WithTimeout(ctx, 30*time.Second)
		defer stop()
		sums, err := readUpdate(meta, base+"SHA256SUMS.txt", 16384)
		if err != nil {
			return err
		}
		sig, err := readUpdate(meta, base+"SHA256SUMS.txt.sig", 64)
		if err != nil {
			return err
		}
		digest, err = signedDigest(publicKey(), sums, sig, name)
		return err
	})
	if err != nil {
		return err
	}
	cache, err := os.UserCacheDir()
	if err != nil {
		return err
	}
	dir := filepath.Join(cache, "MQDesk", "updates", digest)
	if err = os.MkdirAll(dir, 0700); err != nil {
		return err
	}
	root, err := os.OpenRoot(dir)
	if err != nil {
		return err
	}
	defer root.Close()
	f, err := root.OpenFile(name, os.O_CREATE|os.O_RDWR, 0600)
	if err != nil {
		return err
	}
	client := updateClient(5 * time.Minute)
	err = retryDownload(ctx, ch.Send, func() error { return resumeAsset(ctx, client, base+name, f, info.Size, digest, ch.Send) })
	closeErr := f.Close()
	if err != nil {
		if errors.Is(err, errDigest) {
			_ = root.Remove(name)
		}
		return err
	}
	if closeErr != nil {
		return closeErr
	}
	download.Lock()
	defer download.Unlock()
	if err = ctx.Err(); err != nil {
		return err
	}
	download.ready = &pendingUpdate{path: filepath.Join(dir, name), digest: digest, version: version, size: info.Size, portable: info.Portable}
	return nil
}
