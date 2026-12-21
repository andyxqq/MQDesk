package main

import (
	"os"

	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/registry"
)

func prepareDesktop() {
	// Keep this process handle open so Setup can detect running instances.
	_, _ = windows.CreateMutex(nil, false, windows.StringToUTF16Ptr(`Local\MQDesk.Desktop`))
	const key = `Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}`
	for _, root := range []registry.Key{registry.CURRENT_USER, registry.LOCAL_MACHINE} {
		k, err := registry.OpenKey(root, key, registry.QUERY_VALUE|registry.WOW64_32KEY)
		if err != nil {
			continue
		}
		version, _, err := k.GetStringValue("pv")
		k.Close()
		if err == nil && version != "" && version != "0.0.0.0" {
			return
		}
	}
	const prompt = "MQDesk requires Microsoft Edge WebView2 Runtime. Open Microsoft's download page?\n\nMQDesk 需要 Microsoft Edge WebView2 运行时。打开微软下载页面？"
	answer, _ := windows.MessageBox(0, windows.StringToUTF16Ptr(prompt), windows.StringToUTF16Ptr("MQDesk"), windows.MB_YESNO|windows.MB_ICONWARNING)
	const idYes = 6
	if answer == idYes {
		_ = windows.ShellExecute(0, nil, windows.StringToUTF16Ptr("https://developer.microsoft.com/microsoft-edge/webview2/"), nil, nil, windows.SW_SHOWNORMAL)
	}
	os.Exit(1)
}
