package main

import (
	"net/http"
	"net/url"
	"unsafe"

	"golang.org/x/sys/windows"
)

const (
	winHTTPAccessTypeNoProxy    = 1
	winHTTPAccessTypeNamedProxy = 3

	winHTTPAutoProxyAutoDetect = 0x00000001
	winHTTPAutoProxyConfigURL  = 0x00000002

	winHTTPAutoDetectTypeDHCP = 0x00000001
	winHTTPAutoDetectTypeDNSA = 0x00000002
)

type winHTTPCurrentUserIEProxyConfig struct {
	AutoDetect    int32
	AutoConfigURL *uint16
	Proxy         *uint16
	ProxyBypass   *uint16
}

type winHTTPAutoProxyOptions struct {
	Flags                 uint32
	AutoDetectFlags       uint32
	AutoConfigURL         *uint16
	Reserved1             uintptr
	Reserved2             uint32
	AutoLogonIfChallenged int32
}

type winHTTPProxyInfo struct {
	AccessType  uint32
	Proxy       *uint16
	ProxyBypass *uint16
}

var (
	winhttpDLL                                = windows.NewLazySystemDLL("winhttp.dll")
	procWinHTTPGetIEProxyConfigForCurrentUser = winhttpDLL.NewProc("WinHttpGetIEProxyConfigForCurrentUser")
	procWinHTTPOpen                           = winhttpDLL.NewProc("WinHttpOpen")
	procWinHTTPSetTimeouts                    = winhttpDLL.NewProc("WinHttpSetTimeouts")
	procWinHTTPGetProxyForURL                 = winhttpDLL.NewProc("WinHttpGetProxyForUrl")
	procWinHTTPCloseHandle                    = winhttpDLL.NewProc("WinHttpCloseHandle")

	kernel32DLL    = windows.NewLazySystemDLL("kernel32.dll")
	procGlobalFree = kernel32DLL.NewProc("GlobalFree")
)

func freeGlobalUTF16(p *uint16) {
	if p != nil {
		procGlobalFree.Call(uintptr(unsafe.Pointer(p)))
	}
}

func systemProxy(req *http.Request) (*url.URL, error) {
	if req == nil || req.URL == nil {
		return nil, nil
	}
	var cfg winHTTPCurrentUserIEProxyConfig
	r1, _, _ := procWinHTTPGetIEProxyConfigForCurrentUser.Call(uintptr(unsafe.Pointer(&cfg)))
	if r1 == 0 {
		return nil, nil
	}
	defer func() {
		freeGlobalUTF16(cfg.AutoConfigURL)
		freeGlobalUTF16(cfg.Proxy)
		freeGlobalUTF16(cfg.ProxyBypass)
	}()

	// Prefer explicit PAC script, then manual proxy (so Windows' default
	// AutoDetect checkbox doesn't add a WPAD timeout before manual proxies),
	// and finally WPAD auto-detection when nothing else is configured.
	if cfg.AutoConfigURL != nil && req.Context().Err() == nil {
		if u, ok := autoSystemProxy(req.URL, winHTTPAutoProxyOptions{
			Flags:         winHTTPAutoProxyConfigURL,
			AutoConfigURL: cfg.AutoConfigURL,
		}); ok {
			return u, nil
		}
	}
	if cfg.Proxy != nil {
		return parseSystemProxy(req.URL, windows.UTF16PtrToString(cfg.Proxy), windows.UTF16PtrToString(cfg.ProxyBypass))
	}
	if cfg.AutoDetect != 0 && req.Context().Err() == nil {
		if u, ok := autoSystemProxy(req.URL, winHTTPAutoProxyOptions{
			Flags:           winHTTPAutoProxyAutoDetect,
			AutoDetectFlags: winHTTPAutoDetectTypeDHCP | winHTTPAutoDetectTypeDNSA,
		}); ok {
			return u, nil
		}
	}
	return nil, nil
}

func autoSystemProxy(target *url.URL, opts winHTTPAutoProxyOptions) (*url.URL, bool) {
	agent, err := windows.UTF16PtrFromString("MQDesk")
	if err != nil {
		return nil, false
	}
	urlPtr, err := windows.UTF16PtrFromString(target.String())
	if err != nil {
		return nil, false
	}
	session, _, _ := procWinHTTPOpen.Call(
		uintptr(unsafe.Pointer(agent)),
		winHTTPAccessTypeNoProxy,
		0,
		0,
		0,
	)
	if session == 0 {
		return nil, false
	}
	defer procWinHTTPCloseHandle.Call(session)

	procWinHTTPSetTimeouts.Call(session, 2000, 2000, 2000, 2000)

	var info winHTTPProxyInfo
	r1, _, _ := procWinHTTPGetProxyForURL.Call(
		session,
		uintptr(unsafe.Pointer(urlPtr)),
		uintptr(unsafe.Pointer(&opts)),
		uintptr(unsafe.Pointer(&info)),
	)
	if r1 == 0 {
		return nil, false
	}
	defer func() {
		freeGlobalUTF16(info.Proxy)
		freeGlobalUTF16(info.ProxyBypass)
	}()

	switch info.AccessType {
	case winHTTPAccessTypeNoProxy:
		return nil, true
	case winHTTPAccessTypeNamedProxy:
		u, _ := parseSystemProxy(target, windows.UTF16PtrToString(info.Proxy), windows.UTF16PtrToString(info.ProxyBypass))
		return u, true
	default:
		return nil, false
	}
}
