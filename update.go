package main

import (
	"context"
	"crypto/ed25519"
	"crypto/sha256"
	"crypto/x509"
	_ "embed"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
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

// Base64 DER SubjectPublicKeyInfo supplied by the release build.
var updatePublicKey string

func publicKey() ed25519.PublicKey {
	der, _ := base64.StdEncoding.DecodeString(updatePublicKey)
	k, _ := x509.ParsePKIXPublicKey(der)
	key, _ := k.(ed25519.PublicKey)
	return key
}

type UpdateInfo struct {
	Version     string `json:"version"`
	Notes       string `json:"notes"`
	Size        int64  `json:"size"`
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

func getUpdate(ctx context.Context, url string) (io.ReadCloser, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, err
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		return nil, err
	}
	if res.StatusCode != http.StatusOK || res.Request.URL.Scheme != "https" {
		res.Body.Close()
		return nil, fmt.Errorf("GitHub: %s", res.Status)
	}
	return res.Body, nil
}

func readUpdate(ctx context.Context, url string, limit int64) ([]byte, error) {
	body, err := getUpdate(ctx, url)
	if err != nil {
		return nil, err
	}
	defer body.Close()
	b, err := io.ReadAll(io.LimitReader(body, limit+1))
	if int64(len(b)) > limit {
		return nil, errors.New("oversized release metadata")
	}
	return b, err
}

func (Desktop) OpenReleases() error { return mygo.Shell.OpenExternal(releasesURL + "/latest") }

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
	size := assets[setupName(version)]
	ok := size > 0 && size <= 512<<20 && assets["SHA256SUMS.txt"] > 0 && assets["SHA256SUMS.txt.sig"] == ed25519.SignatureSize && publicKey() != nil && installedDesktop()
	return UpdateInfo{version, release.Body, size, ok}, nil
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

type UpdateProgress struct {
	Bytes int64 `json:"bytes"`
	Speed int64 `json:"speed"`
}

func copyInstaller(ctx context.Context, dst io.Writer, src io.Reader, size int64, digest string, report func(UpdateProgress) error) error {
	h := sha256.New()
	out := io.MultiWriter(dst, h)
	buf := make([]byte, 64<<10)
	last := time.Now()
	var total, previous int64
	for {
		if err := ctx.Err(); err != nil {
			return err
		}
		n, err := src.Read(buf)
		total += int64(n)
		if total > size {
			return errors.New("installer exceeds expected size")
		}
		if _, e := out.Write(buf[:n]); e != nil {
			return e
		}
		if elapsed := time.Since(last); elapsed >= 200*time.Millisecond || err == io.EOF {
			if e := report(UpdateProgress{total, int64(float64(total-previous) / elapsed.Seconds())}); e != nil {
				return e
			}
			previous, last = total, time.Now()
		}
		if err == io.EOF {
			break
		}
		if err != nil {
			return err
		}
	}
	if total != size || hex.EncodeToString(h.Sum(nil)) != digest {
		return errors.New("installer checksum mismatch")
	}
	return ctx.Err()
}

var download struct {
	sync.Mutex
	cancel context.CancelFunc
}

func (Desktop) CancelUpdate() {
	download.Lock()
	defer download.Unlock()
	if download.cancel != nil {
		download.cancel()
	}
}

func (d Desktop) InstallUpdate(ctx context.Context, version string, ch *mygo.Channel[UpdateProgress]) error {
	download.Lock()
	if download.cancel != nil {
		download.Unlock()
		return errors.New("update already running")
	}
	ctx, cancel := context.WithTimeout(ctx, 20*time.Minute)
	download.cancel = cancel
	download.Unlock()
	defer func() { cancel(); download.Lock(); download.cancel = nil; download.Unlock() }()
	info, err := d.CheckUpdate(ctx)
	if err != nil {
		return err
	}
	if !info.Installable || info.Version != version {
		return errors.New("release changed or unavailable")
	}
	base := releasesURL + "/download/v" + version + "/"
	name := setupName(version)
	sums, err := readUpdate(ctx, base+"SHA256SUMS.txt", 16384)
	if err != nil {
		return err
	}
	sig, err := readUpdate(ctx, base+"SHA256SUMS.txt.sig", 64)
	if err != nil {
		return err
	}
	digest, err := signedDigest(publicKey(), sums, sig, name)
	if err != nil {
		return err
	}
	body, err := getUpdate(ctx, base+name)
	if err != nil {
		return err
	}
	defer body.Close()
	dir, err := os.MkdirTemp("", "MQDesk-update-")
	if err != nil {
		return err
	}
	started := false
	defer func() {
		if !started {
			os.RemoveAll(dir)
		}
	}()
	path := filepath.Join(dir, name)
	f, err := os.OpenFile(path, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		return err
	}
	err = copyInstaller(ctx, f, body, info.Size, digest, ch.Send)
	closeErr := f.Close()
	if err != nil {
		return err
	}
	if closeErr != nil {
		return closeErr
	}
	if err := d.store.BackupBeforeUpdate(ctx); err != nil {
		return fmt.Errorf("backup before update: %w", err)
	}
	download.Lock()
	err = ctx.Err()
	if err == nil {
		err = startInstaller(path, digest)
	}
	download.Unlock()
	if err != nil {
		return err
	}
	started = true
	shutdown, stop := context.WithTimeout(context.Background(), 5*time.Second)
	defer stop()
	d.mqtt.DisconnectAll(shutdown)
	d.Quit()
	return nil
}
