package payload

import (
	"bytes"
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"math/big"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
)

var (
	tplUserVarName = regexp.MustCompile(`^[A-Za-z_][A-Za-z0-9_]*$`)
	tplRandomIntRe = regexp.MustCompile(`^\$randomInt\(\s*(-?\d+)\s*,\s*(-?\d+)\s*\)$`)
)

// TemplateCounter tracks per-(profile, source) monotonically increasing sequence numbers.
// Counters live in memory so they survive reconnects and reset to 1 on app restart.
type TemplateCounter struct {
	mu     sync.Mutex
	counts map[string]int64
}

func NewTemplateCounter() *TemplateCounter {
	return &TemplateCounter{counts: make(map[string]int64)}
}

func (c *TemplateCounter) Next(key string) int64 {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.counts[key]++
	return c.counts[key]
}

func (c *TemplateCounter) Peek(key string) int64 {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.counts[key] + 1
}

type TemplateOptions struct {
	Format        string
	Variables     map[string]string
	ClientID      string
	Now           time.Time
	Consume       bool
	NextIncrement func() int64
	PeekIncrement func() int64
}

type exprKind int

const (
	exprUserVar exprKind = iota
	exprClientID
	exprTimestamp
	exprTimestampMs
	exprDatetime
	exprUUID
	exprRandomInt
	exprIncrement
)

type parsedExpr struct {
	raw     string
	kind    exprKind
	name    string
	min     int64
	max     int64
	numeric bool
}

type templateSegment struct {
	literal  string
	isExpr   bool
	expr     parsedExpr
	inString bool
}

func parseTemplateExpr(raw string) (parsedExpr, error) {
	expr := strings.TrimSpace(raw)
	if expr == "" {
		return parsedExpr{}, errors.New("变量表达式不能为空：${}")
	}
	if strings.HasPrefix(expr, "$") {
		switch expr {
		case "$clientId":
			return parsedExpr{raw: raw, kind: exprClientID}, nil
		case "$timestamp":
			return parsedExpr{raw: raw, kind: exprTimestamp, numeric: true}, nil
		case "$timestampMs":
			return parsedExpr{raw: raw, kind: exprTimestampMs, numeric: true}, nil
		case "$datetime":
			return parsedExpr{raw: raw, kind: exprDatetime}, nil
		case "$uuid":
			return parsedExpr{raw: raw, kind: exprUUID}, nil
		case "$increment":
			return parsedExpr{raw: raw, kind: exprIncrement, numeric: true}, nil
		}
		if strings.HasPrefix(expr, "$randomInt(") {
			m := tplRandomIntRe.FindStringSubmatch(expr)
			if m == nil {
				return parsedExpr{}, fmt.Errorf("随机整数参数无效：${%s}，示例 ${$randomInt(20,35)}", raw)
			}
			minVal, err1 := strconv.ParseInt(m[1], 10, 64)
			maxVal, err2 := strconv.ParseInt(m[2], 10, 64)
			if err1 != nil || err2 != nil {
				return parsedExpr{}, fmt.Errorf("随机整数参数超出范围：${%s}", raw)
			}
			if minVal > maxVal {
				return parsedExpr{}, fmt.Errorf("随机整数下界不能大于上界：${%s}", raw)
			}
			return parsedExpr{raw: raw, kind: exprRandomInt, min: minVal, max: maxVal, numeric: true}, nil
		}
		return parsedExpr{}, fmt.Errorf("不支持的内置变量：${%s}", raw)
	}
	if !tplUserVarName.MatchString(expr) {
		return parsedExpr{}, fmt.Errorf("变量名无效：${%s}", raw)
	}
	return parsedExpr{raw: raw, kind: exprUserVar, name: expr}, nil
}

func jsonEscapeInner(s string) string {
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	_ = enc.Encode(s)
	b := bytes.TrimSuffix(buf.Bytes(), []byte("\n"))
	if len(b) >= 2 {
		return string(b[1 : len(b)-1])
	}
	return s
}

func newUUIDv4() (string, error) {
	var b [16]byte
	if _, err := rand.Read(b[:]); err != nil {
		return "", err
	}
	b[6] = (b[6] & 0x0f) | 0x40
	b[8] = (b[8] & 0x3f) | 0x80
	return fmt.Sprintf("%08x-%04x-%04x-%04x-%012x", b[0:4], b[4:6], b[6:8], b[8:10], b[10:16]), nil
}

func randomIntInclusive(minVal, maxVal int64) (int64, error) {
	if minVal == maxVal {
		return minVal, nil
	}
	span := new(big.Int).Sub(big.NewInt(maxVal), big.NewInt(minVal))
	span.Add(span, big.NewInt(1))
	n, err := rand.Int(rand.Reader, span)
	if err != nil {
		return 0, err
	}
	res := new(big.Int).Add(big.NewInt(minVal), n)
	if !res.IsInt64() {
		return math.MaxInt64, nil
	}
	return res.Int64(), nil
}

func countPrecedingBackslashes(s string, idx int) int {
	n := 0
	for i := idx - 1; i >= 0 && s[i] == '\\'; i-- {
		n++
	}
	return n
}

func isJSONBoundaryChar(b byte) bool {
	switch b {
	case ' ', '\t', '\r', '\n', ':', ',', '[', ']', '{', '}':
		return true
	default:
		return false
	}
}

func parseTemplate(template string, isJSON bool) ([]templateSegment, bool, error) {
	var segments []templateSegment
	var lit strings.Builder
	flushLit := func() {
		if lit.Len() > 0 {
			segments = append(segments, templateSegment{literal: lit.String()})
			lit.Reset()
		}
	}

	inString := false
	hasIncrement := false

	for i := 0; i < len(template); {
		ch := template[i]
		if isJSON && ch == '"' && countPrecedingBackslashes(template, i)%2 == 0 {
			inString = !inString
			lit.WriteByte(ch)
			i++
			continue
		}
		if ch == '$' && i+1 < len(template) && template[i+1] == '{' {
			if countPrecedingBackslashes(template, i)%2 == 1 {
				cur := lit.String()
				if len(cur) > 0 && cur[len(cur)-1] == '\\' {
					lit.Reset()
					lit.WriteString(cur[:len(cur)-1])
				} else if len(segments) > 0 && !segments[len(segments)-1].isExpr {
					prev := segments[len(segments)-1].literal
					if len(prev) > 0 && prev[len(prev)-1] == '\\' {
						segments[len(segments)-1].literal = prev[:len(prev)-1]
					}
				}
				lit.WriteString("${")
				i += 2
				continue
			}
			end := strings.IndexByte(template[i+2:], '}')
			if end < 0 {
				return nil, false, fmt.Errorf("变量缺少右花括号：%s", template[i:])
			}
			closeIdx := i + 2 + end
			rawExpr := template[i+2 : closeIdx]
			parsed, err := parseTemplateExpr(rawExpr)
			if err != nil {
				return nil, false, err
			}
			if isJSON && !inString {
				if !parsed.numeric {
					return nil, false, fmt.Errorf("JSON 字符串外仅允许数值型变量：${%s}", rawExpr)
				}
				if (i > 0 && !isJSONBoundaryChar(template[i-1])) || (closeIdx+1 < len(template) && !isJSONBoundaryChar(template[closeIdx+1])) {
					return nil, false, fmt.Errorf("JSON 字符串外变量必须作为完整数值：${%s}", rawExpr)
				}
			}
			if parsed.kind == exprIncrement {
				hasIncrement = true
			}
			flushLit()
			segments = append(segments, templateSegment{isExpr: true, expr: parsed, inString: inString})
			i = closeIdx + 1
			continue
		}
		lit.WriteByte(ch)
		i++
	}
	flushLit()
	return segments, hasIncrement, nil
}

// RenderTemplate evaluates a Text or JSON payload template.
// When opts.Consume is true, NextIncrement is called at most once after syntax and JSON validation succeed.
func RenderTemplate(template string, opts TemplateOptions) (string, error) {
	if opts.Format != "Text" && opts.Format != "JSON" {
		return "", errors.New("仅 Text 和 JSON 格式支持动态变量")
	}
	isJSON := opts.Format == "JSON"
	segments, hasIncrement, err := parseTemplate(template, isJSON)
	if err != nil {
		return "", err
	}
	now := opts.Now
	if now.IsZero() {
		now = time.Now()
	}
	nowUTC := now.UTC()
	var cachedUUID string

	resolved := make([]string, len(segments))
	for i, seg := range segments {
		if !seg.isExpr {
			resolved[i] = seg.literal
			continue
		}
		var val string
		switch seg.expr.kind {
		case exprUserVar:
			v, ok := opts.Variables[seg.expr.name]
			if !ok {
				return "", fmt.Errorf("缺少变量：%s（${%s}）", seg.expr.name, seg.expr.raw)
			}
			val = v
		case exprClientID:
			val = opts.ClientID
		case exprTimestamp:
			val = strconv.FormatInt(nowUTC.Unix(), 10)
		case exprTimestampMs:
			val = strconv.FormatInt(nowUTC.UnixMilli(), 10)
		case exprDatetime:
			val = nowUTC.Format("2006-01-02T15:04:05.000Z")
		case exprUUID:
			if cachedUUID == "" {
				u, err := newUUIDv4()
				if err != nil {
					return "", err
				}
				cachedUUID = u
			}
			val = cachedUUID
		case exprRandomInt:
			n, err := randomIntInclusive(seg.expr.min, seg.expr.max)
			if err != nil {
				return "", err
			}
			val = strconv.FormatInt(n, 10)
		case exprIncrement:
			// Filled in below after validation succeeds.
			continue
		}
		if isJSON && seg.inString {
			resolved[i] = jsonEscapeInner(val)
		} else {
			resolved[i] = val
		}
	}

	build := func(incVal string) string {
		var out strings.Builder
		for i, seg := range segments {
			if seg.isExpr && seg.expr.kind == exprIncrement {
				out.WriteString(incVal)
			} else {
				out.WriteString(resolved[i])
			}
		}
		return out.String()
	}

	previewInc := "1"
	if hasIncrement && opts.PeekIncrement != nil {
		previewInc = strconv.FormatInt(opts.PeekIncrement(), 10)
	}
	candidate := build(previewInc)
	if isJSON && candidate != "" && !json.Valid([]byte(candidate)) {
		return "", errors.New("变量替换后的 JSON 格式有误")
	}
	if opts.Consume && hasIncrement && opts.NextIncrement != nil {
		seq := opts.NextIncrement()
		seqStr := strconv.FormatInt(seq, 10)
		if seqStr != previewInc {
			candidate = build(seqStr)
		}
	}
	return candidate, nil
}

// ValidateTemplateSyntax checks template syntax and JSON validity without requiring profile variables to exist.
func ValidateTemplateSyntax(format, template string) error {
	if format != "Text" && format != "JSON" {
		return errors.New("仅 Text 和 JSON 格式支持动态变量")
	}
	isJSON := format == "JSON"
	segments, _, err := parseTemplate(template, isJSON)
	if err != nil {
		return err
	}
	var out strings.Builder
	for _, seg := range segments {
		if !seg.isExpr {
			out.WriteString(seg.literal)
			continue
		}
		switch seg.expr.kind {
		case exprUserVar, exprClientID, exprDatetime, exprUUID:
			out.WriteString("sample")
		case exprTimestamp, exprTimestampMs, exprIncrement:
			out.WriteString("1")
		case exprRandomInt:
			out.WriteString(strconv.FormatInt(seg.expr.min, 10))
		}
	}
	text := out.String()
	if isJSON && text != "" && !json.Valid([]byte(text)) {
		return errors.New("含动态变量的 JSON 格式有误，请检查括号、引号和占位符位置")
	}
	return nil
}
