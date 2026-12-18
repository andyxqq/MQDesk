import { chromium } from "playwright-core";
import assert from "node:assert/strict";
const browser = await chromium.launch({ channel: "msedge" });
try {
  const page = await browser.newPage({
    viewport: { width: 1320, height: 870 },
  });
  page.setDefaultTimeout(3000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(new URL("./dist/index.html", import.meta.url).href);
  const btn = (name) => page.getByRole("button", { name, exact: true });
  await page.locator("article").first().waitFor();
  await page.waitForTimeout(250);
  const list = page.locator(".messages");
  const atBottom = () =>
    list.evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop < 2);
  assert(await atBottom());
  assert(
    await page
      .locator("article")
      .last()
      .evaluate((el) => el.classList.contains("expanded")),
  );
  await page.screenshot({ path: "../MQDesk.png" });
  await btn("新建连接").click();
  await page.screenshot({ path: "../MQDesk-connection.png" });
  await page.getByPlaceholder("开发环境").fill("测试设备");
  await page.getByPlaceholder("localhost").fill("localhost");
  const period = page.getByLabel("重连周期（秒）"),
    keep = page.getByLabel("Keep Alive（秒）"),
    auto = page.getByRole("switch", { name: "自动重连" });
  assert.equal(await period.inputValue(), "5");
  assert.equal(await keep.inputValue(), "60");
  assert(await auto.isChecked());
  await page.getByLabel("Clean Session").uncheck();
  await page.getByLabel("MQTT 版本").selectOption("5.0");
  assert(!(await page.getByLabel("Clean Start").isChecked()));
  await keep.fill("30");
  await period.fill("0");
  await btn("模拟连接").click();
  assert(await period.evaluate((e) => !e.validity.valid));
  await period.fill("1");
  await btn("模拟连接").click();
  assert.equal(await page.locator(".publish header select").inputValue(), "0");
  await btn("模拟掉线").click();
  await btn("取消重连").waitFor();
  await btn("断开").waitFor();
  await btn("断开").click();
  await page.waitForTimeout(1100);
  await btn("连接").click();
  await btn("连接设置").click();
  assert.equal(await keep.inputValue(), "30");
  assert.equal(await period.inputValue(), "1");
  assert(!(await page.getByLabel("Clean Start").isChecked()));
  await auto.uncheck();
  assert(await period.isDisabled());
  await btn("保存").click();
  await btn("模拟掉线").click();
  await page.waitForTimeout(1100);
  await btn("连接").click();
  await btn("添加订阅").click();
  assert.equal(await page.locator("select[name=qos]").inputValue(), "0");
  await page.getByPlaceholder("factory/+/telemetry").fill("factory/+/command");
  await btn("保存").click();
  await page.locator(".publish .primary").click();
  await page.locator("article").first().waitFor();
  assert.deepEqual(
    await page.locator("article .tx, article .rx").allTextContents(),
    ["发送", "接收"],
  );
  await btn("接收").click();
  assert.equal(await page.locator("article").count(), 1);
  await btn("暂停滚动").click();
  await btn("恢复跟随").click();
  await btn("历史").click();
  await page.locator(".history button").first().click();
  await page.locator(".nav").first().click();
  await btn("格式化").click();
  await page.locator(".cm-content").press("Control+Enter");
  assert.equal(await page.locator("article").count(), 25);
  const editor = page.locator(".cm-content");
  await editor.press("Control+a");
  await page.keyboard.insertText("{bad");
  await editor.press("Control+Enter");
  await page.getByText("JSON 格式有误，请检查后发送").waitFor();
  assert.equal(await page.locator("article").count(), 25);
  assert(await atBottom());
  await btn("暂停滚动").click();
  await list.evaluate((el) => (el.scrollTop = 0));
  await btn("模拟推送").click();
  await page.locator("article").nth(25).waitFor();
  await btn("停止推送").click();
  assert.equal(await list.evaluate((el) => el.scrollTop), 0);
  await btn("恢复跟随").click();
  assert(await atBottom());
  for (const width of [1024, 768, 390]) {
    await page.setViewportSize({ width, height: 780 });
    assert.equal(
      await page.evaluate(
        () =>
          document.querySelector("main").scrollWidth <=
          document.querySelector("main").clientWidth,
      ),
      true,
    );
  }
  await btn("打开导航").click();
  await btn("添加订阅").click();
  await page.getByPlaceholder("factory/+/telemetry").fill("bad/#/topic");
  await btn("保存").click();
  await page.getByText("请检查主题是否重复或通配符位置是否正确").waitFor();
  await page.keyboard.press("Escape");
  await btn("收起导航").click();
  await btn("打开导航").click();
  await btn("新建连接").waitFor();
  assert.deepEqual(errors, []);
  console.log("Prototype smoke tests passed");
} finally {
  await browser.close();
}
