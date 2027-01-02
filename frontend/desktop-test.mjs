import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { Aedes } from "aedes";
import { chromium } from "playwright-core";

if (process.platform === "darwin") {
  await import("./desktop-mac.mjs");
  process.exit(0);
}

const exe = fileURLToPath(new URL("../build/MQDesk.exe", import.meta.url));
const directory = await mkdtemp(join(tmpdir(), "mqdesk-test-"));
const measure = process.argv.includes("--measure");
const exec = promisify(execFile);

async function idleMetrics(pid) {
  await delay(30_000);
  const { stdout } = await exec("powershell.exe", [
    "-NoProfile",
    "-Command",
    `
    $ids = @(${pid})
    $all = Get-CimInstance Win32_Process
    for ($i = 0; $i -lt $ids.Count; $i++) {
      $ids += @($all | Where-Object ParentProcessId -eq $ids[$i] | Select-Object -ExpandProperty ProcessId)
    }
    $stats = Get-CimInstance Win32_PerfFormattedData_PerfProc_Process | Where-Object { $_.IDProcess -in $ids }
    $bytes = ($stats | Measure-Object WorkingSetPrivate -Sum).Sum
    $cpu = ($stats | Measure-Object PercentProcessorTime -Sum).Sum / [Environment]::ProcessorCount
    [pscustomobject]@{ privateMiB = [math]::Round($bytes / 1MB, 1); cpuPercent = [math]::Round($cpu, 2); processes = @($stats).Count } | ConvertTo-Json -Compress
  `,
  ]);
  console.log(`Idle process tree ${stdout.trim()}`);
}

async function waitFor(check) {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    const result = await check().catch(() => null);
    if (result) return result;
    await delay(100);
  }
  throw new Error("Timed out waiting for MQDesk");
}

async function run(rate, verify, dataDir = join(directory, randomUUID())) {
  const listener = createServer();
  listener.listen(0, "127.0.0.1");
  await once(listener, "listening");
  const { port } = listener.address();
  await new Promise((resolve) => listener.close(resolve));
  const endpoint = `http://127.0.0.1:${port}`;
  const readyFile = join(directory, `ready-${rate}-${randomUUID()}`);
  const started = Date.now();
  const child = spawn(exe, [], {
    env: {
      ...process.env,
      MQDESK_READY_FILE: readyFile,
      MQDESK_BENCHMARK: String(rate),
      MQDESK_DATA_DIR: dataDir,
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}`,
      WEBVIEW2_USER_DATA_FOLDER: join(directory, "webview"),
    },
    stdio: "inherit",
  });
  const exited = once(child, "exit");
  let browser;
  try {
    const ready = await waitFor(() => readFile(readyFile, "utf8"));
    browser = await chromium.connectOverCDP(endpoint, { timeout: 5000 });
    const page = browser
      .contexts()[0]
      .pages()
      .find((p) => p.url().includes("mygo.localhost"));
    assert(page, "Embedded MyGo frontend was not found");
    page.setDefaultTimeout(5000);
    await page.waitForFunction(() => document.visibilityState === 'visible' &&
      !document.getElementById('startup') && !document.getElementById('root').inert);
    // A newer release may be announced while the desktop test is running.
    const later = page.locator('.update-dialog').getByRole('button', { name: /^(稍后提醒|Later)$/ });
    await page.addLocatorHandler(later, async () => {
      const menu = page.locator('#create-menu');
      const wasOpen = await menu.isVisible();
      await later.click();
      await later.waitFor({ state: 'hidden' });
      // Dismissing the update can also dismiss the menu Playwright was using.
      if (wasOpen && !(await menu.isVisible())) await button(page, '新建').click();
    });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    console.log(
      `MQDesk benchmark=${rate} ready in ${Number(ready) - started} ms`,
    );
    const readyMeasurements =
      measure && rate !== 1000 ? idleMetrics(child.pid) : Promise.resolve();
    await readyMeasurements;
    await verify(page, child.pid);
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    child.kill();
    await exited;
  }
}

const button = (page, name) => page.getByRole("button", { name, exact: true });
const total = (page) =>
  page.locator(".messages").getAttribute("data-message-count");
const bottom = (page) =>
  page.waitForFunction(() => {
    const list = document.querySelector(".messages");
    return list.scrollHeight - list.clientHeight - list.scrollTop < 2;
  });

async function verifyMQTT(page, host, port, broker) {
  const prefix = `mqdesk/${randomUUID()}/device`;
  const subscriber = `A-${randomUUID().slice(0, 12)}`;
  const publisher = `B-${randomUUID().slice(0, 12)}`;
  await page.getByText("欢迎使用 MQDesk", { exact: true }).waitFor();
  await button(page, "新建").click();
  await button(page, "新建分组").click();
  await page.getByLabel("分组名称").fill("调试环境");
  await button(page, "创建").click();
  async function connect(id) {
    await button(page, "新建").click();
    await button(page.locator("#create-menu"), "新建连接").click();
    const form = page.getByRole("dialog");
    if (id === subscriber) {
      await form.getByLabel("分组").selectOption("调试环境");
      await form.getByLabel("协议").selectOption("mqtts");
      assert.equal(await form.getByLabel("端口").inputValue(), "8883");
      await form.getByLabel("协议").selectOption("mqtt");
      await form.getByLabel("MQTT 版本").selectOption("5.0");
      await button(form, "连接").waitFor();
      assert.equal(await form.getByLabel("会话过期时间（秒）").inputValue(), "0");
      await form.getByLabel("MQTT 版本").selectOption("3.1.1");
    }
    await form.getByLabel("连接名称").fill(id);
    await form.getByLabel("主机地址").fill(host);
    await form.getByLabel("端口").fill(String(port));
    await form.getByLabel("Client ID").fill(id);
    if (broker) {
      await form.getByLabel("用户名").fill("mqdesk-test");
      await form.getByLabel("密码").fill("local-test-password-only");
    }
    await form.getByLabel("重连周期（秒）").fill("1");
    await form.getByRole("button", { name: "连接", exact: true }).click();
    await page.getByRole("heading", { name: id, exact: true }).waitFor();
    await button(page, "断开").waitFor();
  }
  async function publish(value) {
    await page
      .locator(".publish header input")
      .first()
      .fill(`${prefix}/test/up`);
    await page.locator(".cm-content").press("Control+a");
    await page.keyboard.insertText(JSON.stringify({ value }));
    await page.locator(".publish header select").selectOption("1");
    await page.locator(".publish .primary").click();
    await page.locator("article", { hasText: value }).locator(".tx").first().waitFor();
  }
  const select = (name) =>
    page.locator("aside").getByText(name, { exact: true }).click();
  const received = (value) =>
    page.locator("article", { hasText: value }).locator(".rx").waitFor();
  await connect(subscriber);
  await button(page, "添加订阅").click();
  await page.getByLabel("订阅主题").fill(`${prefix}/+/up`);
  await page.getByRole("dialog").getByLabel("QoS").selectOption("1");
  await button(page, "保存").click();
  await page.locator(".subscription").getByText(`${prefix}/+/up`).waitFor();
  await connect(publisher);
  await publish("received-before-drop");
  await select(subscriber);
  await received("received-before-drop");
  if (broker) {
    assert(broker.clients[subscriber] && broker.clients[publisher]);
    broker.clients[subscriber].conn.destroy();
    await page.getByText("等待重连", { exact: true }).waitFor();
    await button(page, "断开").waitFor();
    await select(publisher);
    await publish("received-after-drop");
    await publish("received-after-drop");
    await page.locator('.messages[data-message-count="3"]').waitFor();
    await select(subscriber);
    await page.locator('.messages[data-message-count="3"]').waitFor();
    assert.equal(await page.locator('article', { hasText: 'received-after-drop' }).locator('.rx').count(), 2);
  }
  await button(page, "断开").click();
  await button(page, "连接").waitFor();
  if (broker) {
    await delay(1400);
    assert(!broker.clients[subscriber], "Manual disconnect must cancel retry");
    assert(
      broker.clients[publisher],
      "Disconnect must only affect the selected connection",
    );
  }
  return { subscriber, publisher, topic: `${prefix}/+/up` };
}

async function verifyRestoredProfile(
  page,
  { subscriber, publisher, topic },
  port,
) {
  await page.locator("aside").getByText(publisher, { exact: true }).click();
  await page.locator('.messages[data-message-count="3"]').waitFor();
  await page.locator("aside").getByText(subscriber, { exact: true }).click();
  await button(page, "连接").waitFor();
  await page.locator(".subscription").getByText(topic).waitFor();
  await page.locator('.subscription').getByTitle('QoS 1', { exact: true }).waitFor();
  await page.locator('.messages[data-message-count="3"]').waitFor();
  assert.equal(await page.locator('article', { hasText: 'received-after-drop' }).locator('.rx').count(), 2);
  await page.locator('article', { hasText: 'received-before-drop' }).locator('.rx').waitFor();
  await button(page, "连接设置").click();
  const form = page.getByRole("dialog");
  assert.equal(await form.getByLabel("分组").inputValue(), "调试环境");
  assert.equal(await form.getByLabel("主机地址").inputValue(), "127.0.0.1");
  assert.equal(await form.getByLabel("端口").inputValue(), String(port));
  assert.equal(await form.getByLabel("Client ID").inputValue(), subscriber);
  assert.equal(await form.getByLabel("用户名").inputValue(), "mqdesk-test");
  assert.equal(
    await form.getByLabel("密码").inputValue(),
    "local-test-password-only",
  );
  assert.equal(await form.getByLabel("重连周期（秒）").inputValue(), "1");
  await button(page, "取消").click();
  await button(page, "连接").click();
  await button(page, "断开").waitFor();
}

try {
  if (process.argv.includes("--public")) {
    await run(0, (page) => verifyMQTT(page, "broker.emqx.io", 1883));
    console.log("Public MQTT smoke test passed");
  } else if (process.argv.includes("--mqtt")) {
    const broker = await Aedes.createBroker();
    const listener = createServer(broker.handle);
    try {
      listener.listen(0, "127.0.0.1");
      await once(listener, "listening");
      const dataDir = join(directory, "restart-profile-test");
      const port = listener.address().port;
      let saved;
      await run(
        0,
        async (page) => {
          saved = await verifyMQTT(page, "127.0.0.1", port, broker);
          // Reload the frontend without restarting Go or reopening SQLite.
          await page.locator('aside').getByText(saved.publisher, { exact: true }).click();
          await button(page, '断开').click();
          await button(page, '连接').waitFor();
          await page.reload();
          for (const name of [saved.subscriber, saved.publisher]) {
            await page.locator('aside').getByText(name, { exact: true }).click();
            await page.locator('.messages[data-message-count="3"]').waitFor();
          }
          await Promise.all([
            page.waitForEvent("close"),
            button(page, "关闭窗口").click(),
          ]);
        },
        dataDir,
      );
      const database = await readFile(join(dataDir, "mqdesk.sqlite3"));
      assert(!database.includes(Buffer.from("local-test-password-only")));
      await run(0, (page) => verifyRestoredProfile(page, saved, port), dataDir);
      console.log("Local MQTT and profile restart smoke tests passed");
    } finally {
      await new Promise((resolve) => broker.close(resolve));
      await new Promise((resolve) => listener.close(resolve));
    }
  } else {
    await run("sample", async (page, pid) => {
      assert.equal(await total(page), "24");
      await bottom(page);
      await page.locator(".cm-content").press("Control+End");
      const cdp = await page.context().newCDPSession(page);
      await cdp.send("Input.imeSetComposition", {
        text: "zhongwen",
        selectionStart: 8,
        selectionEnd: 8,
      });
      await cdp.send("Input.insertText", { text: "中文" });
      assert.match(await page.locator(".cm-content").innerText(), /中文/);
      await button(page, "模拟推送").click();
      await page.waitForFunction(
        () => document.querySelector(".messages").dataset.messageCount === "25",
      );
      await button(page, "停止推送").click();
      await delay(1600);
      assert.equal(await total(page), "25");
      const native = () =>
        page.evaluate(() => window.mygo.window.isMaximized());
      const initialMaximized = await native();
      await button(page, initialMaximized ? "还原" : "最大化").click();
      await button(page, initialMaximized ? "最大化" : "还原").waitFor();
      assert.equal(await native(), !initialMaximized);
      await button(page, initialMaximized ? "最大化" : "还原").click();
      await button(page, initialMaximized ? "还原" : "最大化").waitFor();
      assert.equal(await native(), initialMaximized);
      await button(page, "最小化").click();
      const { stdout } = await exec("powershell.exe", [
        "-NoProfile",
        "-Command",
        `Add-Type -Name Window -Namespace MQDeskTest -MemberDefinition '[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool IsIconic(System.IntPtr hwnd);'; [MQDeskTest.Window]::IsIconic((Get-Process -Id ${pid}).MainWindowHandle)`,
      ]);
      assert.equal(stdout.trim(), "True");
    });
    for (const rate of [100, 1000]) {
      await run(rate, async (page) => {
        assert.equal(await total(page), "100000");
        const rows = page.locator("article[data-index]");
        const last = page.locator('article[data-index="99999"]');
        await bottom(page);
        assert.match(await last.innerText(), /99999/);
        assert((await rows.count()) < 60);
        // Retention checks need an expanded row even when side detail is the default.
        const inline = button(page, "行内展开");
        if (await inline.isVisible()) await inline.click();
        await button(page, "右侧详情").waitFor();
        await button(page, "暂停滚动").click();
        const list = page.locator(".messages");
        await list.evaluate((el) => {
          el.scrollTop = 0;
        });
        assert.match(
          await page.locator('article[data-index="0"]').innerText(),
          /sequence/,
        );
        await list.evaluate((el) => {
          el.scrollTop = el.scrollHeight / 2;
        });
        const middle = page.locator('article[data-index="50000"]');
        await middle.locator("button.entry").click();
        await middle.locator(".inline-json .cm-content").waitFor();
        const anchor = await middle.getAttribute("data-message-id");
        const anchoredRow = page.locator(
          `article[data-message-id="${anchor}"]`,
        );
        const top = () =>
          anchoredRow.evaluate((el) => el.getBoundingClientRect().top);
        const before = await top();
        await button(page, "模拟推送").click();
        await delay(1200);
        assert(
          Math.abs((await top()) - before) < 3,
          "Paused row moved during retention",
        );
        await button(page, "恢复跟随").click();
        await bottom(page);
        await page.waitForFunction(() =>
          document
            .querySelector('article[data-index="99999"]')
            ?.dataset.messageId.startsWith("go-"),
        );
        assert.doesNotMatch(await last.innerText(), /99999/);
        if (measure) {
          const sequence = async () =>
            Number((await last.getAttribute("data-message-id")).slice(3));
          const first = await sequence();
          const start = performance.now();
          await delay(60_000);
          const received = (await sequence()) - first;
          const seconds = (performance.now() - start) / 1000;
          console.log(
            `Replay target=${rate}/s rendered sequence advanced ${received} in ${seconds.toFixed(1)} s (${Math.round(received / seconds)}/s)`,
          );
          assert(received / seconds >= rate * 0.85);
        }
        await button(page, "停止推送").click();
        assert((await rows.count()) < 60);
        assert.equal(await total(page), "100000");
      });
    }
    console.log("Desktop smoke tests passed");
  }
} finally {
  await rm(directory, {
    recursive: true,
    force: true,
    maxRetries: 15,
    retryDelay: 200,
  });
}
