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
import { chromium } from "playwright-core";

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

async function run(rate, verify) {
  const listener = createServer();
  listener.listen(0, "127.0.0.1");
  await once(listener, "listening");
  const { port } = listener.address();
  await new Promise((resolve) => listener.close(resolve));
  const endpoint = `http://127.0.0.1:${port}`;
  const readyFile = join(directory, `ready-${rate}`);
  const started = Date.now();
  const child = spawn(exe, [], {
    env: {
      ...process.env,
      MQDESK_READY_FILE: readyFile,
      MQDESK_BENCHMARK: String(rate),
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
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    console.log(
      `MQDesk benchmark=${rate} ready in ${Number(ready) - started} ms`,
    );
    const readyMeasurements =
      measure && rate !== 1000 ? idleMetrics(child.pid) : Promise.resolve();
    await readyMeasurements;
    await verify(page);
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

try {
  await run(0, async (page) => {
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
  });
  for (const rate of [100, 1000]) {
    await run(rate, async (page) => {
      assert.equal(await total(page), "100000");
      const rows = page.locator("article[data-index]");
      const last = page.locator('article[data-index="99999"]');
      await bottom(page);
      assert.match(await last.innerText(), /99999/);
      assert((await rows.count()) < 60);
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
      await middle.locator("pre").waitFor();
      const anchor = await middle.getAttribute("data-message-id");
      const anchoredRow = page.locator(`article[data-message-id="${anchor}"]`);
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
} finally {
  await rm(directory, {
    recursive: true,
    force: true,
    maxRetries: 15,
    retryDelay: 200,
  });
}
