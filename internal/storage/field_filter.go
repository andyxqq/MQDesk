package storage

import (
	"encoding/json"
	"errors"
	"math/big"
	"regexp"
	"strconv"
	"strings"
	"unicode"
	"unicode/utf8"
)

type FieldFilter struct {
	FragmentIndex int    `json:"fragmentIndex"`
	Path          string `json:"path"`
	Value         string `json:"value"`
	Tolerant      bool   `json:"tolerant"`
}

var pathSegment = regexp.MustCompile(`^(?:\.([^.[\]]+)|\[(0|[1-9][0-9]*)\]|\[("(?:[^"\\]|\\.)*")\])`)

// Match frontend/jsonPath.ts identifier rules, including Unicode keys.
func identifier(s string) bool {
	for i, r := range s {
		if r == '$' || r == '_' || unicode.In(r, unicode.L, unicode.Nl, unicode.Other_ID_Start) && !unicode.Is(unicode.Pattern_Syntax, r) {
			continue
		}
		if i == 0 || !(r == '\u200c' || r == '\u200d' || unicode.In(r, unicode.Mn, unicode.Mc, unicode.Nd, unicode.Pc, unicode.Other_ID_Continue)) {
			return false
		}
	}
	return true
}

func decodeFieldJSON(raw string) (any, bool) {
	if !utf8.ValidString(raw) || !json.Valid([]byte(raw)) {
		return nil, false
	}
	d := json.NewDecoder(strings.NewReader(raw))
	d.UseNumber()
	var value any
	err := d.Decode(&value)
	return value, err == nil
}

// Compare significant digits and decimal position without expanding powers of ten.
func fieldDecimal(n json.Number) (string, *big.Int) {
	s := n.String()
	negative := strings.HasPrefix(s, "-")
	s = strings.TrimPrefix(s, "-")
	exp := new(big.Int)
	if i := strings.IndexAny(s, "eE"); i >= 0 {
		exp.SetString(s[i+1:], 10) // Already validated JSON.
		s = s[:i]
	}
	whole, fraction, _ := strings.Cut(s, ".")
	digits := strings.TrimLeft(whole+fraction, "0")
	if digits == "" {
		return "0", big.NewInt(0)
	}
	exp.Add(exp, big.NewInt(int64(len(digits)-len(fraction))))
	if negative {
		digits = "-" + digits
	}
	return strings.TrimRight(digits, "0"), exp
}

func equalFieldJSON(a, b any) bool {
	switch x := a.(type) {
	case json.Number:
		y, ok := b.(json.Number)
		if !ok || x == y {
			return ok
		}
		xd, xe := fieldDecimal(x)
		yd, ye := fieldDecimal(y)
		return xd == yd && xe.Cmp(ye) == 0
	case []any:
		y, ok := b.([]any)
		if !ok || len(x) != len(y) {
			return false
		}
		for i, v := range x {
			if !equalFieldJSON(v, y[i]) {
				return false
			}
		}
		return true
	case map[string]any:
		y, ok := b.(map[string]any)
		if !ok || len(x) != len(y) {
			return false
		}
		for k, v := range x {
			if w, found := y[k]; !found || !equalFieldJSON(v, w) {
				return false
			}
		}
		return true
	default:
		return a == b
	}
}

func (f *FieldFilter) compile() (func(string) bool, error) {
	if f == nil {
		return nil, nil
	}
	invalid := errors.New("JSON 字段筛选条件无效")
	want, valid := decodeFieldJSON(f.Value)
	if f.FragmentIndex < 0 || f.FragmentIndex >= 1024 || (!f.Tolerant && f.FragmentIndex != 0) || len(f.Path) == 0 || f.Path[0] != '$' || !utf8.ValidString(f.Path) || !valid {
		return nil, invalid
	}
	var parts []any
	for path := f.Path[1:]; path != ""; {
		m := pathSegment.FindStringSubmatch(path)
		if m == nil {
			return nil, invalid
		}
		switch {
		case m[1] != "":
			if !identifier(m[1]) {
				return nil, invalid
			}
			parts = append(parts, m[1])
		case m[2] != "":
			n, err := strconv.ParseUint(m[2], 10, 53)
			if err != nil {
				return nil, invalid
			}
			parts = append(parts, n)
		default:
			var key string
			if json.Unmarshal([]byte(m[3]), &key) != nil {
				return nil, invalid
			}
			parts = append(parts, key)
		}
		path = path[len(m[0]):]
	}
	return func(body string) bool {
		value, ok := decodeFieldJSON(body)
		if !ok && f.Tolerant {
			value, ok = fragmentAt(body, f.FragmentIndex)
		} else if f.FragmentIndex != 0 {
			return false
		}
		if !ok {
			return false
		}
		for _, part := range parts {
			switch key := part.(type) {
			case string:
				obj, _ := value.(map[string]any)
				var found bool
				value, found = obj[key]
				if !found {
					return false
				}
			case uint64:
				arr, _ := value.([]any)
				if key >= uint64(len(arr)) {
					return false
				}
				value = arr[key]
			}
		}
		return equalFieldJSON(value, want)
	}, nil
}

const jsSpace = `[\s\v\p{Zs}\x{2028}\x{2029}\x{FEFF}]*`

var containerStart = regexp.MustCompile(`^(?:\{` + jsSpace + `"(?:[^"\\]|\\.)*"` + jsSpace + `:|\[` + jsSpace + `(?:[\[{"0-9-]|true|false|null))`)

// Keep retry limits and malformed-container recovery in sync with frontend/jsonFragments.ts.
func fragmentAt(body string, index int) (any, bool) {
	var selected any
	budget, attempts, count := len(body)*4, 0, 0
scan:
	for start := 0; start < len(body); start++ {
		if body[start] != '{' && body[start] != '[' {
			continue
		}
		structured := containerStart.MatchString(body[start:])
		var stack [64]byte
		depth, quoted := 0, false
		for i := start; i < len(body); i++ {
			budget--
			if budget < 0 {
				return nil, false
			}
			ch := body[i]
			if quoted {
				if ch == '\\' {
					i++
				} else if ch == '"' {
					quoted = false
				}
				continue
			}
			switch ch {
			case '"':
				quoted = true
			case '{', '[':
				if depth == len(stack) {
					return nil, false
				}
				if ch == '{' {
					stack[depth] = '}'
				} else {
					stack[depth] = ']'
				}
				depth++
			case '}', ']':
				depth--
				if stack[depth] != ch {
					if structured {
						break scan
					}
					continue scan
				}
				if depth > 0 {
					continue
				}
				attempts++
				if attempts > 2048 {
					return nil, false
				}
				raw := body[start : i+1]
				valid := false
				if count == index {
					selected, valid = decodeFieldJSON(raw)
				} else {
					valid = utf8.ValidString(raw) && json.Valid([]byte(raw))
				}
				if !valid {
					if structured {
						start = i
					}
					continue scan
				}
				count++
				if count > 1024 {
					return nil, false
				}
				start = i
				continue scan
			}
		}
		if structured {
			break
		}
	}
	return selected, count > index
}
