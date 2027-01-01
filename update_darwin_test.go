package main

import (
	"crypto/sha256"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

func TestMacAssetName(t *testing.T) {
	arch := map[string]string{"arm64": "arm64", "amd64": "x64"}[runtime.GOARCH]
	if got := assetName("1.2.3", false); got != "MQDesk-1.2.3-macOS-"+arch+".dmg" {
		t.Fatal(got)
	}
}

func TestOtherUpdateUsers(t *testing.T) {
	db, err := os.CreateTemp(t.TempDir(), "database")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	exe, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	if busy, err := otherUpdateUsers(db.Name(), exe); busy || err != nil {
		t.Fatalf("own handles: busy=%v err=%v", busy, err)
	}
	child := exec.Command("/bin/sleep", "30")
	child.Stdin = db
	if err := child.Start(); err != nil {
		t.Fatal(err)
	}
	defer func() { child.Process.Kill(); child.Wait() }()
	if busy, err := otherUpdateUsers(db.Name(), exe); !busy || err != nil {
		t.Fatalf("shared database: busy=%v err=%v", busy, err)
	}
}

func TestMacInstaller(t *testing.T) {
	if os.Getenv("MQDESK_TEST_DMG") != "1" {
		t.Skip("set MQDESK_TEST_DMG=1 to mount a temporary DMG")
	}
	dir := filepath.Join(t.TempDir(), "test space")
	app := filepath.Join(dir, "MQDesk.app")
	db := filepath.Join(dir, "mqdesk.sqlite3")
	write := func(path, data string) {
		t.Helper()
		if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(data), 0700); err != nil {
			t.Fatal(err)
		}
	}
	run := func(name string, args ...string) {
		t.Helper()
		if out, err := exec.Command(name, args...).CombinedOutput(); err != nil {
			t.Fatalf("%v: %s", err, out)
		}
	}
	image := filepath.Join(dir, "image")
	bundle := filepath.Join(image, "MQDesk.app")
	write(bundle+"/Contents/Info.plist", `<plist version="1.0"><dict><key>CFBundleIdentifier</key><string>com.github.andyxqq.mqdesk</string><key>CFBundleExecutable</key><string>MQDesk</string><key>CFBundlePackageType</key><string>APPL</string></dict></plist>`)
	write(bundle+"/Contents/MacOS/MQDesk", `#!/bin/bash
echo changed > "$MQDESK_DATA_DIR/mqdesk.sqlite3"
if [[ -f "$MQDESK_DATA_DIR/fail" ]]; then exit 1; fi
echo ready > "$MQDESK_READY_FILE"
`)
	run("codesign", "--force", "--sign", "-", bundle)
	dmg := filepath.Join(dir, "update.dmg")
	run("hdiutil", "create", "-fs", "HFS+", "-srcfolder", image, dmg)
	data, err := os.ReadFile(dmg)
	if err != nil {
		t.Fatal(err)
	}
	digest := fmt.Sprintf("%x", sha256.Sum256(data))
	write(app+"/Contents/MacOS/MQDesk", "#!/bin/bash\nexit 0\n")
	write(app+"/old", "old")
	write(db, "original")
	write(db+".pre-update", "original")
	// Suppress the modal failure alert during unattended tests.
	script := strings.ReplaceAll(installScript, "osascript -e", ": -e")
	for _, mode := range []string{"corrupt", "busy", "crash", "success"} {
		t.Run(mode, func(t *testing.T) {
			hash := digest
			if mode == "corrupt" {
				hash = "invalid"
			}
			if mode == "busy" {
				handle, err := os.Open(db)
				if err != nil {
					t.Fatal(err)
				}
				defer handle.Close()
			}
			if mode == "crash" {
				write(dir+"/fail", "1")
				defer os.Remove(dir + "/fail")
			}
			cmd := exec.Command("/bin/bash", "-xc", script, "test", "999999", app, dmg, hash, db)
			out, err := cmd.CombinedOutput()
			if mode == "busy" && !strings.Contains(string(out), "database is in use") {
				t.Fatalf("missing busy warning: %s", out)
			}
			got, _ := os.ReadFile(db)
			_, old := os.Stat(app + "/old")
			if mode == "success" {
				if err != nil || !os.IsNotExist(old) || string(got) != "changed\n" {
					t.Fatalf("%v %s", err, out)
				}
			} else if err == nil || old != nil || string(got) != "original" || (mode == "crash" && !strings.Contains(string(out), "launched=true")) {
				t.Fatalf("%v %s", err, out)
			}
		})
	}
}
