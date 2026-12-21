package main

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"time"
)

type UpdateProgress struct {
	Bytes int64 `json:"bytes"`
	Speed int64 `json:"speed"`
	Retry int   `json:"retry"`
}

var errTransient = errors.New("temporary GitHub error")
var errDigest = errors.New("update checksum mismatch")

func retryDownload(ctx context.Context, report func(UpdateProgress) error, attempt func() error) error {
	for n := 0; ; n++ {
		err := attempt()
		if ctx.Err() != nil {
			return ctx.Err()
		}
		var network net.Error
		if n >= 3 || !(errors.As(err, &network) || errors.Is(err, io.ErrUnexpectedEOF) || errors.Is(err, errTransient)) {
			return err
		}
		if e := report(UpdateProgress{Retry: n + 1}); e != nil {
			return e
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(time.Second << n):
		}
	}
}

func openAsset(ctx context.Context, client *http.Client, url string, offset, size int64) (*http.Response, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Accept-Encoding", "identity")
	if offset > 0 {
		req.Header.Set("Range", fmt.Sprintf("bytes=%d-", offset))
	}
	res, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	if res.Request.URL.Scheme == "https" {
		switch res.StatusCode {
		case http.StatusOK:
			return res, nil
		case http.StatusPartialContent:
			if offset > 0 && res.Header.Get("Content-Range") == fmt.Sprintf("bytes %d-%d/%d", offset, size-1, size) {
				return res, nil
			}
		}
	}
	res.Body.Close()
	if res.StatusCode >= 500 || res.StatusCode == 408 || res.StatusCode == 429 {
		return nil, fmt.Errorf("%w: %s", errTransient, res.Status)
	}
	return nil, fmt.Errorf("invalid GitHub response: %s", res.Status)
}

func verifyAsset(f *os.File, size int64, digest string) error {
	if _, err := f.Seek(0, io.SeekStart); err != nil {
		return err
	}
	h := sha256.New()
	n, err := io.Copy(h, io.LimitReader(f, size+1))
	if err != nil {
		return err
	}
	if n != size || hex.EncodeToString(h.Sum(nil)) != digest {
		return errDigest
	}
	return nil
}

// A cached prefix is never trusted. Verify the whole file, including bytes
// from earlier processes, before offering either installation option.
func resumeAsset(ctx context.Context, client *http.Client, url string, f *os.File, size int64, digest string, report func(UpdateProgress) error) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	offset, err := f.Seek(0, io.SeekEnd)
	if err != nil {
		return err
	}
	if offset >= size {
		if err = verifyAsset(f, size, digest); !errors.Is(err, errDigest) {
			return err
		}
		if err = f.Truncate(0); err != nil {
			return err
		}
		offset = 0
	}
	if err = report(UpdateProgress{Bytes: offset}); err != nil {
		return err
	}
	res, err := openAsset(ctx, client, url, offset, size)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode == http.StatusOK {
		offset = 0
	}
	if _, err = f.Seek(offset, io.SeekStart); err != nil {
		return err
	}
	if err = f.Truncate(offset); err != nil {
		return err
	}
	last := time.Now()
	previous, total := offset, offset
	buf := make([]byte, 64<<10)
	for {
		if err = ctx.Err(); err != nil {
			return err
		}
		n, readErr := res.Body.Read(buf)
		total += int64(n)
		if total > size {
			return errDigest
		}
		if _, err = f.Write(buf[:n]); err != nil {
			return err
		}
		if elapsed := time.Since(last); elapsed >= 200*time.Millisecond || readErr == io.EOF {
			if err = report(UpdateProgress{Bytes: total, Speed: int64(float64(total-previous) / elapsed.Seconds())}); err != nil {
				return err
			}
			previous, last = total, time.Now()
		}
		if readErr == io.EOF {
			break
		}
		if readErr != nil {
			return readErr
		}
	}
	if total != size {
		return io.ErrUnexpectedEOF
	}
	err = verifyAsset(f, size, digest)
	if errors.Is(err, errDigest) && offset > 0 {
		if err = f.Truncate(0); err != nil {
			return err
		}
		return errTransient
	}
	return err
}
