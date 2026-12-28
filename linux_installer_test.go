//go:build linux || darwin

package main

import (
	"crypto/sha256"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"testing"
)

func TestLinuxUpdate(t *testing.T) {
	if runtime.GOOS == "linux" && (assetName("1.0.0", true) != "MQDesk-1.0.0-Linux-x64.tar.gz" || assetName("1.0.0", false) != "MQDesk-1.0.0-Linux-x64.deb") {
		t.Fatal("wrong Linux release asset")
	}
	body, err := os.ReadFile("packaging/linux/update.sh")
	if err != nil {
		t.Fatal(err)
	}
	// Run both shells without elevation, with private package manager stubs.
	script := strings.NewReplacer("export PATH=", `export PATH="$TEST_DIR/bin":`, "/var/tmp/mqdesk.", `"$TEST_DIR"/mqdesk.`).Replace(string(body))
	for _, mode := range []string{"portable", "crash", "corrupt", "deb", "denied", "deb-corrupt"} {
		t.Run(mode, func(t *testing.T) {
			dir := filepath.Join(t.TempDir(), "test dir")
			t.Setenv("TEST_DIR", dir)
			write := func(name, content string) {
				t.Helper()
				path := filepath.Join(dir, name)
				if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
					t.Fatal(err)
				}
				if err := os.WriteFile(path, []byte(content), 0700); err != nil {
					t.Fatal(err)
				}
			}
			read := func(name string) string { data, _ := os.ReadFile(filepath.Join(dir, name)); return string(data) }
			if runtime.GOOS == "darwin" {
				write("bin/sha256sum", "#!/bin/sh\nexec /usr/bin/shasum -a 256 \"$@\"\n")
			}
			write("bin/fuser", "#!/bin/sh\nexit 1\n")
			write("bin/xdg-open", `#!/bin/sh
touch "$TEST_DIR/manual"`)
			write("bin/pkexec", `#!/bin/sh
[ "$MODE" != denied ] || exit 126
exec "$@"`)
			write("bin/dpkg-deb", `#!/bin/sh
case $3 in Package) echo mqdesk;; Architecture) echo amd64;; esac`)
			write("bin/apt-get", `#!/bin/sh
[ "$1 $2 $3" = "-y --no-remove install" ] && cp "$4" "$TEST_DIR/installed"`)
			write("app/MQDesk", `#!/bin/sh
touch "$TEST_DIR/restarted"`)
			write("app/LICENSE", "old")
			write("app/user-file", "keep")
			write("db", "original")
			write("db.pre-update", "original")
			portable := mode == "portable" || mode == "crash" || mode == "corrupt"
			if portable {
				for _, name := range []string{"LICENSE", "THIRD_PARTY_NOTICES.md", "MQDesk.png", "MQDesk.desktop"} {
					write("MQDesk/"+name, "new")
				}
				write("MQDesk/MQDesk", `#!/bin/sh
touch "$TEST_DIR/launched"
printf changed > "$TEST_DIR/db"
[ "$MODE" != crash ] || exit 1
echo ready > "$MQDESK_READY_FILE"`)
				if err := exec.Command("tar", "-czf", dir+"/package", "-C", dir, "MQDesk").Run(); err != nil {
					t.Fatal(err)
				}
			} else {
				write("package", "deb-data")
			}
			digest := fmt.Sprintf("%x", sha256.Sum256([]byte(read("package"))))
			if strings.HasSuffix(mode, "corrupt") {
				digest = strings.Repeat("0", 64)
			}
			t.Setenv("MODE", mode)
			cmd := exec.Command("/bin/bash", "-c", script, "test", "99999999", dir+"/app/MQDesk", dir+"/package", digest, dir+"/db", strconv.FormatBool(portable), "https://example.invalid")
			out, err := cmd.CombinedOutput()
			if (err != nil) != (mode == "crash" || mode == "corrupt") {
				t.Fatalf("%v %s", err, out)
			}
			_, launched := os.Stat(dir + "/launched")
			if (launched == nil) != (mode == "portable" || mode == "crash") {
				t.Fatalf("unexpected launch state: %s", out)
			}
			_, manual := os.Stat(dir + "/manual")
			if (manual == nil) != (mode != "portable" && mode != "deb") || (read("installed") == "deb-data") != (mode == "deb") {
				t.Fatalf("wrong fallback or package: %s", out)
			}
			if mode == "portable" {
				if read("app/LICENSE") != "new" || read("db") != "changed" {
					t.Fatal("missing update")
				}
			} else if _, err := os.Stat(dir + "/restarted"); err != nil || read("app/LICENSE") != "old" || read("db") != "original" {
				t.Fatalf("restart or rollback failed: %s", out)
			}
			if read("app/user-file") != "keep" {
				t.Fatal("user file changed")
			}
		})
	}
}
