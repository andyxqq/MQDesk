package main

import (
	"net"
	"net/http"
	"net/url"
	"strings"
	"time"

	"golang.org/x/net/http/httpproxy"
)

var detectSystemProxy = systemProxy
var updateTransport = newUpdateTransport()

func newUpdateTransport() *http.Transport {
	if base, ok := http.DefaultTransport.(*http.Transport); ok && base != nil {
		t := base.Clone()
		t.Proxy = updateProxy
		return t
	}
	return &http.Transport{Proxy: updateProxy}
}

func updateClient(timeout time.Duration) *http.Client {
	return &http.Client{
		Transport: updateTransport,
		Timeout:   timeout,
	}
}

func updateProxy(req *http.Request) (*url.URL, error) {
	if req == nil || req.URL == nil {
		return nil, nil
	}
	env := httpproxy.FromEnvironment()
	if hasEnvProxy(env, req.URL.Scheme) {
		return env.ProxyFunc()(req.URL)
	}
	return detectSystemProxy(req)
}

func hasEnvProxy(cfg *httpproxy.Config, scheme string) bool {
	switch strings.ToLower(scheme) {
	case "https":
		return cfg.HTTPSProxy != ""
	case "http":
		return cfg.HTTPProxy != ""
	default:
		return false
	}
}

func parseSystemProxy(target *url.URL, proxyList, bypass string) (*url.URL, error) {
	if target == nil || strings.TrimSpace(proxyList) == "" || shouldBypassProxy(target, bypass) {
		return nil, nil
	}
	entries := strings.FieldsFunc(proxyList, func(r rune) bool {
		return r == ';' || r == ' ' || r == '\t' || r == '\r' || r == '\n'
	})
	byScheme := map[string][]string{}
	var generic []string
	for _, entry := range entries {
		entry = strings.TrimSpace(entry)
		if entry == "" {
			continue
		}
		if key, val, ok := strings.Cut(entry, "="); ok {
			key = strings.ToLower(strings.TrimSpace(key))
			val = strings.TrimSpace(val)
			if key != "" && val != "" {
				byScheme[key] = append(byScheme[key], val)
			}
			continue
		}
		generic = append(generic, entry)
	}

	type candidate struct {
		values        []string
		defaultScheme string
	}
	scheme := strings.ToLower(target.Scheme)
	var candidates []candidate
	if scheme != "" {
		candidates = append(candidates, candidate{byScheme[scheme], "http"})
	}
	if scheme == "https" {
		candidates = append(candidates, candidate{byScheme["http"], "http"})
	}
	candidates = append(candidates,
		candidate{generic, "http"},
		candidate{byScheme["socks"], "socks5"},
		candidate{byScheme["socks5"], "socks5"},
		candidate{byScheme["socks5h"], "socks5h"},
	)

	for _, c := range candidates {
		for _, raw := range c.values {
			if u := normalizeProxyURL(raw, c.defaultScheme); u != nil {
				return u, nil
			}
		}
	}
	return nil, nil
}

func normalizeProxyURL(raw, defaultScheme string) *url.URL {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return nil
	}
	if !strings.Contains(raw, "://") {
		raw = defaultScheme + "://" + raw
	}
	u, err := url.Parse(raw)
	if err != nil || u.Hostname() == "" {
		return nil
	}
	switch strings.ToLower(u.Scheme) {
	case "http", "https", "socks5", "socks5h":
		return u
	default:
		return nil
	}
}

func shouldBypassProxy(target *url.URL, bypass string) bool {
	if target == nil || strings.TrimSpace(bypass) == "" {
		return false
	}
	host := strings.ToLower(target.Hostname())
	if host == "" {
		return false
	}
	port := target.Port()
	if port == "" {
		switch strings.ToLower(target.Scheme) {
		case "https":
			port = "443"
		case "http":
			port = "80"
		}
	}
	hostPort := host
	if port != "" {
		hostPort = net.JoinHostPort(host, port)
	}

	rules := strings.FieldsFunc(bypass, func(r rune) bool {
		return r == ';' || r == ' ' || r == '\t' || r == '\r' || r == '\n'
	})
	for _, rule := range rules {
		rule = strings.ToLower(strings.TrimSpace(rule))
		if rule == "" {
			continue
		}
		if rule == "<local>" {
			if !strings.Contains(host, ".") {
				return true
			}
			continue
		}
		if _, rest, ok := strings.Cut(rule, "://"); ok {
			rule = rest
		}
		if before, _, ok := strings.Cut(rule, "/"); ok {
			rule = before
		}
		candidate := host
		if i := strings.LastIndexByte(rule, ':'); i > 0 && !strings.Contains(rule[i+1:], "]") && (i == strings.IndexByte(rule, ':') || rule[0] == '[') {
			candidate = hostPort
		}
		if wildcardMatch(rule, candidate) {
			return true
		}
	}
	return false
}

func wildcardMatch(pattern, s string) bool {
	pi, si := 0, 0
	star, match := -1, 0
	for si < len(s) {
		if pi < len(pattern) && (pattern[pi] == '?' || pattern[pi] == s[si]) {
			pi++
			si++
		} else if pi < len(pattern) && pattern[pi] == '*' {
			star = pi
			match = si
			pi++
		} else if star != -1 {
			pi = star + 1
			match++
			si = match
		} else {
			return false
		}
	}
	for pi < len(pattern) && pattern[pi] == '*' {
		pi++
	}
	return pi == len(pattern)
}
