import { readFile } from 'node:fs/promises';
import { chromium } from "playwright-core";
import assert from "node:assert/strict";

async function testUpdate() {
  const update = await browser.newPage({viewport: {width:390, height:540}});
  update.setDefaultTimeout(6000);
  await update.addInitScript(() => {
    window.mygo = {
      platform: 'darwin',
      channel: receive => ({receive, close() {}}),
      async call(method, version, channel) {
        if (method === 'Desktop.GetPreferences') return {theme:'dark', language:'en-US'};
        if (method === 'Desktop.CheckUpdate') return {version:'9.0.0', size:8388608, installable:true};
        if (method === 'Desktop.DownloadUpdate') {
          channel.receive({bytes:4194304, speed:1048576, retry:0});
          return new Promise(resolve => window.finishDownload = resolve);
        }
        if (method === 'Desktop.UpdateBusy') return !window.released;
        if (method === 'Desktop.InstallUpdate') window.installed = true;
        return [];
      },
    };
  });
  await update.goto(new URL('./dist/index.html?theme=dark&lang=en-US', import.meta.url).href);
  const primary = update.locator('.update-dialog button.primary');
  await primary.click();
  await update.getByText('50%', {exact:true}).waitFor();
  const bar = update.getByRole('progressbar');
  assert.equal(await bar.evaluate(el => el.position), 0.5);
  assert.equal(await bar.evaluate(el => el.offsetHeight), 6);
  for (const theme of ['light', 'dark']) {
    await update.evaluate(theme => document.documentElement.dataset.theme = theme, theme);
    assert(await update.locator('.update-progress').evaluate(el => el.scrollWidth <= el.clientWidth));
  }
  await update.evaluate(() => window.finishDownload());
  await primary.click();
  await update.getByText(/database is in use/).waitFor();
  assert.equal(await update.evaluate(() => window.installed), undefined);
  await update.evaluate(() => window.released = true);
  await primary.click();
  await update.waitForFunction(() => window.installed);
  await update.close();
}

const browser = await chromium.launch({ channel: process.platform === 'darwin' ? 'chrome' : 'msedge' });
try {
  await testUpdate();

  // Hold configuration and history independently. Only configuration gates the splash.
  const boot = await browser.newPage({viewport: {width:390, height:540}, reducedMotion:'reduce'});
  boot.setDefaultTimeout(3000);
  await boot.addInitScript(() => {
    window.mygo = {async call(method) {
      if (method === 'Desktop.Quit') window.quitCalled = true;
      if (method === 'Desktop.Profiles') return new Promise(resolve => window.profiles = resolve);
      if (method === 'Desktop.GetPreferences') return {theme:'dark', language:'en-US'};
      if (method === 'Desktop.Messages') return new Promise(() => {});
      return [];
    }};
  });
  await boot.goto(new URL('./dist/index.html?theme=dark&lang=en-US', import.meta.url).href);
  const splash = boot.locator('#startup');
  await splash.waitFor();
  assert.match(await splash.innerText(), /Loading workspace/);
  assert.equal(await splash.evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(20, 24, 32)');
  assert.equal(await splash.evaluate(el => el.getAnimations({subtree:true}).length), 0);
  await boot.evaluate(() => window.profiles([{id:'slow', name:'Slow archive'}]));
  await splash.waitFor({state:'detached'});
  await boot.getByRole('heading', {name:'Slow archive'}).waitFor();
  await boot.emulateMedia({ reducedMotion:'no-preference' });
  await boot.clock.install();
  await boot.goto(new URL('./dist/index.html?theme=light&lang=zh-CN', import.meta.url).href);
  await splash.waitFor();
  assert.match(await splash.innerText(), /正在加载工作区/);
  assert.equal(await splash.evaluate(el => el.getAnimations({subtree:true}).length), 2);
  await boot.clock.fastForward(12500);
  await boot.getByRole('button', {name:'重新加载'}).waitFor();
  await boot.getByRole('button', {name:'退出应用'}).click();
  assert.equal(await boot.evaluate(() => window.quitCalled), true);
  await boot.evaluate(() => window.profiles([]));
  await splash.waitFor({state:'detached'});
  assert.equal(await boot.locator('#root').evaluate(el => el.inert), false);
  await boot.close();

  // One scheduled tick produces one send and one matching Broker echo.
  const scheduled = await browser.newPage();
  scheduled.setDefaultTimeout(4000);
  await scheduled.clock.install({ time: new Date('2026-01-01T00:00:00Z') });
  await scheduled.clock.pauseAt(new Date('2026-01-01T00:01:00Z'));
  await scheduled.addInitScript(() => localStorage.setItem('mqdesk.scheduledTasks', JSON.stringify([{
    id: 'timer', profileId: 'demo-0', name: 'timer', topic: 'factory/line01/status',
    payload: 'ok', format: 'Text', qos: 0, retain: false, intervalMs: 1000,
    enabled: true, createdAt: 1, updatedAt: 1,
  }])));
  await scheduled.goto(new URL('./dist/index.html', import.meta.url).href);
  await scheduled.locator('.messages[data-message-count="24"]').waitFor();
  await scheduled.clock.runFor(1000);
  await scheduled.locator('.messages[data-message-count="26"]').waitFor();
  await scheduled.clock.runFor(1000);
  await scheduled.locator('.messages[data-message-count="28"]').waitFor();
  await scheduled.close();

  const layout = await browser.newPage({viewport: {width:1320, height:870}});
  layout.setDefaultTimeout(4000);
  await layout.goto(new URL('./dist/index.html', import.meta.url).href);
  const publisher = layout.locator('.publish');
  const control = name => publisher.getByRole('button', {name, exact:true});
  const heightOf = async selector => (await layout.locator(selector).boundingBox()).height;
  await layout.locator('.side-detail:not(.overlay)').waitFor();
  await layout.locator('.messages .entry').last().click();
  await layout.locator('.side-detail .payload-code .cm-content').waitFor();
  assert.equal(await layout.locator('article.expanded').count(), 0);
  const readingHeight = await heightOf('.messages');
  assert(readingHeight >= 500);
  const details = layout.locator('.side-detail');
  await details.getByTitle('搜索消息内容').click();
  await details.locator('input').fill('temperature');
  await details.locator('.current-hit').waitFor();
  await details.locator('input').press('Escape');
  await details.locator('.cm-foldGutter span:visible').first().click();
  await details.locator('.cm-foldPlaceholder').waitFor();
  await details.locator('.cm-foldPlaceholder').click();
  await layout.locator('.messages .entry').last().dblclick();
  await layout.locator('.side-detail.enlarged').waitFor();
  await layout.keyboard.press('Escape');
  await layout.locator('.side-detail:not(.enlarged)').waitFor();
  await layout.getByTitle('搜索订阅').click();
  const subSearch = layout.locator('.sub-search input');
  await subSearch.fill('TELEMETRY');
  assert.equal(await layout.locator('.subscription').count(), 1);
  assert.equal(await layout.locator('.messages article').count(), 24);
  await subSearch.fill('missing');
  await layout.getByText('没有匹配的订阅').waitFor();
  await subSearch.press('Escape');
  await layout.getByTitle('双行显示订阅').click();
  await layout.getByTitle('单行显示订阅').click();
  const info = layout.locator('.connection-info');
  const link = layout.locator('.workspace-status .broker-link');
  assert(await info.evaluate(el => el.clientHeight < 30));
  assert.equal(await link.getAttribute('title'), 'mqtt://192.168.1.100:1883');
  await layout.evaluate(() => { navigator.clipboard.writeText = async text => { window.address = text; }; });
  const version = layout.locator('.workspace-status .broker-version');
  const versionColor = () => version.evaluate(el => getComputedStyle(el).color);
  const normalColor = await versionColor();
  await link.hover();
  assert.equal(await versionColor(), normalColor);
  assert.equal(await version.evaluate(el => el.closest('button') === null), true);
  await link.click();
  assert.equal(await layout.evaluate(() => window.address), await link.getAttribute('title'));
  await layout.setViewportSize({width: 1100, height: 870});
  await layout.locator('.side-detail.overlay').waitFor();
  assert(await info.evaluate(el => el.clientHeight < 30));
  assert.equal(await heightOf('.connection'), 44);
  assert.equal(await heightOf('.workspace-status'), 24);
  assert.equal(await layout.locator('.archive-status').count(), 0);
  assert.equal(await heightOf('.messages'), readingHeight);
  await layout.setViewportSize({width: 1320, height: 870});
  await layout.locator('.side-detail:not(.overlay)').waitFor();
  assert.equal(await heightOf('.publish'), 174);
  assert(await heightOf('.messages article:first-child') <= 50);
  assert.equal(await heightOf('.log > header'), 44);
  const stamp = layout.locator('.messages time').last();
  assert.match(await stamp.getAttribute('title'), /^\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{3}$/);
  assert.match(await stamp.innerText(), /\d{2}:\d{2}:\d{2}\.\d{3}$/);
  await layout.getByTitle('暂停滚动').click();
  await layout.getByText('已暂停', {exact:true}).waitFor();
  assert.equal(await heightOf('.messages'), readingHeight);
  await layout.getByTitle('恢复跟随').click();
  await control('发送').click();
  await publisher.getByRole('alert').waitFor();
  await layout.locator('.topic input:focus').waitFor();
  await layout.getByLabel('发布主题').fill('test/draft');
  await publisher.locator('.cm-content').click();
  await layout.keyboard.insertText('{"test":42}');
  await control('折叠发送区').click();
  assert.equal(await heightOf('.publish'), 40);
  assert(await heightOf('.messages') >= readingHeight + 130);
  await control('展开发送区').click();
  await control('最大化发送区').click();
  assert(await heightOf('.editor') > 650);
  await control('还原发送区').click();
  await layout.waitForFunction(() => {
    const el = document.querySelector('.messages');
    return el.clientHeight && el.scrollHeight - el.scrollTop - el.clientHeight < 2;
  });
  assert.equal(await layout.getByLabel('发布主题').inputValue(), 'test/draft');
  assert.equal(await publisher.locator('.cm-content').innerText(), '{"test":42}');
  await layout.locator('.panel-splitter').press('ArrowUp');
  await control('折叠发送区').click();
  await layout.reload();
  await control('展开发送区').click();
  assert.equal(await heightOf('.publish'), 190);
  await layout.locator('.panel-splitter').dblclick();
  assert.equal(await heightOf('.publish'), 174);
  for (const width of [960, 390]) {
    await layout.setViewportSize({width,height: width === 390 ? 540 : 680});
    await layout.getByRole('button', {name:'区分大小写'}).click();
    assert(await layout.locator('.log > header').evaluate(el => el.scrollWidth <= el.clientWidth));
    await layout.getByTitle('清除全部筛选').click();
    if (width === 390) await control('更多发布操作').click();
    await control('历史').waitFor();
    await layout.keyboard.press('Escape');
    for (const checked of [true, false]) {
      await publisher.locator('.template-toggle input').setChecked(checked);
      assert(await publisher.locator('footer').evaluate(el => {
        const gap = el.getBoundingClientRect().right - el.querySelector('.primary').getBoundingClientRect().right;
        return gap >= 0 && gap <= 16 && el.scrollWidth <= el.clientWidth;
      }));
    }
  }
  await layout.setViewportSize({width: 1320, height: 870});
  const rates = layout.locator('.connection-rates');
  await rates.click();
  await layout.locator('dialog.stats-dialog').waitFor();
  await layout.keyboard.press('Escape');
  await layout.locator('dialog.stats-dialog').waitFor({state:'detached'});
  await layout.getByRole('button', {name:'模拟推送'}).click();
  await layout.waitForFunction(() => !document.querySelector('.connection-rates').textContent.includes('↓ 0 ↑'));
  await layout.locator('.nav').filter({hasText:'本地调试'}).click();
  assert.match(await rates.innerText(), /↓ 0 ↑ 0/);
  assert.equal(await link.getAttribute('title'), 'mqtt://127.0.0.1:1883');
  await layout.evaluate(() => { navigator.clipboard.writeText = async text => { window.address = text; }; });
  await link.click();
  assert.equal(await layout.evaluate(() => window.address), await link.getAttribute('title'));
  await layout.locator('aside button[title="设置"]').click();
  await layout.getByLabel('显示底部状态栏').uncheck();
  await layout.reload();
  await layout.locator('.connection').waitFor();
  assert.equal(await layout.locator('.workspace-status').count(), 0);
  await layout.locator('.nav').filter({hasText:'本地调试'}).click({button:'right'});
  await layout.getByText(/复制链接 · MQTT/).waitFor();
  await layout.keyboard.press('Escape');
  for (const width of [1320, 1100, 1081, 390]) {
    await layout.setViewportSize({width, height:870});
    assert(await layout.evaluate(() => {
      const q = selector => document.querySelector(selector);
      q('.name h1').textContent = 'Long name '.repeat(20);
      for (const count of document.querySelectorAll('.stats strong')) count.textContent = '100000';
      for (const bytes of document.querySelectorAll('.stats-details > span')) bytes.textContent = '97.66 MiB';
      return q('.name h1').offsetWidth > 0 &&
        q('.name b').getBoundingClientRect().right <= q('.stats').getBoundingClientRect().left;
    }), 'Header overlap at ' + width);
  }
  await layout.locator('.stats-trigger').click();
  await layout.locator('dialog.stats-dialog').waitFor();
  await layout.keyboard.press('Escape');
  await layout.locator('dialog.stats-dialog').waitFor({state:'detached'});
  await layout.waitForFunction(() => document.activeElement.matches('.stats-trigger'));
  await layout.close();

  const replay = await browser.newPage();
  replay.setDefaultTimeout(10000);
  await replay.goto(new URL('./dist/index.html?benchmark=100', import.meta.url).href);
  await replay.getByTitle('行内展开').click();
  await replay.locator('article[data-index="99999"]').waitFor({ state: 'attached' });
  const anchor = replay.locator('article[data-message-id="history-50000"]');
  const anchorTop = () => anchor.evaluate(el => el.getBoundingClientRect().top);
  async function changeDensity(view, value) {
    await view.locator('aside button[title="设置"]').click();
    await view.getByLabel('消息显示密度').selectOption(value);
    await view.getByTitle('返回工作台').click();
    await view.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  }
  const firstVisible = view => view.locator('.messages').evaluate(el => {
    const top = el.getBoundingClientRect().top;
    return [...el.querySelectorAll('article')].find(row => row.getBoundingClientRect().bottom > top)?.dataset.messageId;
  });
  for (const density of ['compact', 'relaxed', 'standard']) {
    await changeDensity(replay, density);
    await replay.locator('article[data-index="99999"]').waitFor({state:'attached'});
    assert(await replay.locator('.messages').evaluate(el => el.scrollHeight - el.scrollTop - el.clientHeight < 3));
  }
  await replay.getByTitle('暂停滚动').click();
  await replay.locator('.messages').evaluate(el => { el.scrollTop = el.scrollHeight / 2; });
  await anchor.locator('button.entry').click();
  await anchor.locator('.inline-json .cm-content').waitFor();
  const reading = await firstVisible(replay);
  for (const density of ['compact', 'relaxed', 'standard']) {
    await changeDensity(replay, density);
    assert.equal(await firstVisible(replay), reading, `Reading position changed in ${density}`);
    await anchor.locator('.inline-json .cm-content').waitFor();
  }
  const beforeTrim = await anchorTop();
  await replay.getByRole('button', { name: '模拟推送' }).click();
  await replay.locator('.new-messages').waitFor();
  assert.equal(await anchor.getAttribute('data-index'), '50000');
  assert(Math.abs(await anchorTop() - beforeTrim) < 3, 'Paused row moved during retention');
  await replay.getByRole('button', {name:'停止推送'}).click();
  await replay.getByRole('button', {name:'正则表达式', exact:true}).click();
  await replay.getByPlaceholder('搜索主题或消息').fill('^.+');
  await replay.locator('.payload strong mark').first().waitFor();
  assert.equal(await replay.locator('.messages').getAttribute('data-message-count'), '100000');
  await replay.close();

  const find = await browser.newPage();
  find.setDefaultTimeout(5000);
  await find.goto(new URL('./dist/index.html', import.meta.url).href);
  await find.getByTitle('行内展开').click();
  await find.reload();
  await find.getByTitle('右侧详情').waitFor();
  const heights = [];
  for (const density of ['standard', 'compact', 'relaxed']) {
    await changeDensity(find, density);
    heights.push((await find.locator('.messages article').first().boundingBox()).height);
    assert(await find.locator('.messages').evaluate(el => el.scrollHeight - el.scrollTop - el.clientHeight < 2));
  }
  assert(heights[1] < heights[0] && heights[0] < heights[2], heights.join(','));
  await find.reload();
  assert.equal(await find.locator('main').getAttribute('data-density'), 'relaxed');
  const keyword = find.getByPlaceholder('搜索主题或消息');
  await keyword.fill('pressure');
  const summary = find.locator('.payload p').first();
  await summary.locator('mark').waitFor();
  assert((await summary.innerText()).startsWith('…'));
  await summary.click();
  const inline = find.locator('.detail .inline-json').first();
  const pressure = inline.locator('.payload-hit').first();
  await find.evaluate(() => { navigator.clipboard.writeText = async s => { window.inlineCopy = s; }; });
  assert.equal(await inline.locator('.cm-line').first().evaluate(line => {
    const rect = line.getBoundingClientRect();
    return line.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,
      clientX:rect.right-3,clientY:rect.top+2,button:2}));
  }), false, 'JSON line padding must suppress the native menu');
  await pressure.click({button:'right'});
  await find.getByRole('menuitem',{name:'复制 JSON 路径'}).click();
  assert.equal(await find.evaluate(() => window.inlineCopy), '$.pressure');
  await pressure.click();
  await find.keyboard.press('Shift+F10');
  await find.getByRole('menuitem',{name:'复制字段值'}).click();
  assert.equal(await find.evaluate(() => window.inlineCopy), '101.3');
  await inline.locator('.cm-content:focus').waitFor();
  await find.keyboard.press('Shift+F10');
  await find.getByRole('menuitem', {name:'按此字段筛选'}).click();
  const presetButton = name => find.getByRole('button', { name, exact:true });
  await presetButton('筛选方案').click();
  await find.getByLabel('方案名称').fill('字段');
  await presetButton('保存当前筛选').click();
  await presetButton('应用方案').waitFor();
  await find.keyboard.press('Escape');
  await presetButton('移除字段筛选').click();
  await presetButton('筛选方案').click();
  await presetButton('应用方案').click();
  await find.getByRole('button', {name:'#1 $.pressure = 101.3'}).click();
  await find.locator('.field-editor textarea').fill('"101.3"');
  await find.locator('.field-editor button').click();
  await find.locator('.messages[data-message-count="0"]').waitFor();
  await find.getByRole('button', {name:'移除字段筛选'}).click();
  await pressure.waitFor();
  await find.getByRole('button', {name:'正则表达式', exact:true}).click();
  await keyword.fill('^factory/line[0-9]+');
  await find.locator('.payload strong mark').first().waitFor();
  const found = await find.locator('.messages').getAttribute('data-message-count');
  await keyword.fill('[');
  await find.getByText('搜索正则表达式无效').waitFor();
  assert.equal(await find.locator('.messages').getAttribute('data-message-count'), found);
  await keyword.fill('^');
  await find.locator('.messages[data-message-count="24"]').waitFor();
  assert.equal(await find.locator('.messages mark').count(), 0);
  await find.getByRole('button', {name:'内容排除', exact:true}).click();
  await find.getByPlaceholder('隐藏正文包含该内容的消息').fill('temp(erature)?');
  await find.locator('.messages[data-message-count="15"]').waitFor();
  await find.getByPlaceholder('隐藏正文包含该内容的消息').fill('[');
  await find.getByText('排除正则表达式无效').waitFor();
  await find.locator('.messages[data-message-count="15"]').waitFor();
  await find.getByPlaceholder('隐藏正文包含该内容的消息').fill('');
  await find.locator('.messages[data-message-count="24"]').waitFor();
  await keyword.fill('^(.*)+NEVER$');
  await find.getByText('正则搜索已中止，请修改表达式').waitFor();
  await find.locator('.log header .clear-filters').click();
  await find.locator('.messages[data-message-count="24"]').waitFor();
  await keyword.fill('^');
  await find.getByRole('button', {name:'正则表达式', exact:true}).click();
  await find.locator('.messages[data-message-count="24"]').waitFor();
  if (await find.getByTitle('暂停滚动').count()) await find.getByTitle('暂停滚动').click();
  await find.getByRole('button', {name:'模拟推送'}).click();
  await find.locator('.new-messages').waitFor();
  await find.getByRole('button', {name:'停止推送'}).click();
  await find.close();

  {
  const side = await browser.newPage({ viewport: { width: 1540, height: 900 } });
  side.setDefaultTimeout(5000);
  await side.goto(new URL('./dist/index.html', import.meta.url).href);
  const sideAction = name => side.getByRole('button', {name, exact:true});
  const panel = side.locator('.side-detail');
  const entries = side.locator('.messages article .entry');
  await sideAction('行内展开').waitFor();
  await panel.getByText('选择一条消息查看详情').waitFor();
  const divider = side.getByRole('separator', {name:'调整详情宽度'});
  const handle = await divider.boundingBox();
  const initialWidth = (await panel.boundingBox()).width;
  await side.mouse.move(handle.x + 5, handle.y + 80);
  await side.mouse.down();
  await side.mouse.move(handle.x - 35, handle.y + 80);
  await side.mouse.up();
  assert.equal((await panel.boundingBox()).width, initialWidth + 40);
  await side.reload();
  await divider.waitFor();
  assert.equal((await panel.boundingBox()).width, initialWidth + 40);
  for (const index of [20, 21, 22]) {
    const entry = entries.nth(index);
    const topic = await entry.locator('strong').getAttribute('title');
    await entry.click();
    assert.equal(await panel.locator('.inspect-topic > strong').textContent(), topic);
    assert.equal(await side.locator('article.expanded').count(), 0);
  }
  const snapshot = await panel.locator('.payload-code .cm-content').textContent();
  await sideAction('模拟推送').click();
  await side.locator('.new-messages').waitFor();
  await sideAction('停止推送').click();
  await side.getByPlaceholder('搜索主题或消息').fill('not-a-match-999');
  await panel.getByText('已被筛选隐藏，显示快照').waitFor();
  assert.equal(await panel.locator('.payload-code .cm-content').textContent(), snapshot);
  await side.keyboard.press('Escape');
  assert.equal(await side.getByPlaceholder('搜索主题或消息').inputValue(), '');
  await side.getByPlaceholder('搜索主题或消息').fill('not-a-match-999');
  await panel.getByText('已被筛选隐藏，显示快照').waitFor();
  await side.getByPlaceholder('搜索主题或消息').blur();
  await side.keyboard.press('Escape');
  await side.locator('.messages:focus').waitFor();
  await side.getByPlaceholder('搜索主题或消息').fill('');
  await sideAction('右侧详情').click();
  await entries.nth(2).click();
  await changeDensity(side, 'compact');
  await panel.locator('.payload-code .cm-content').waitFor();
  await side.setViewportSize({width:680,height:820});
  await side.locator('.side-detail.overlay').waitFor();
  await side.keyboard.press('Escape');
  await side.locator('.entry:focus').waitFor();
  const inlineEntry = entries.nth(4);
  const inlineTopic = await inlineEntry.locator('strong').getAttribute('title');
  await inlineEntry.press('Shift+F10');
  await side.getByRole('menuitem', {name:'与上一条对比'}).click();
  await panel.getByRole('tab', {name:'正文', exact:true}).click();
  assert.equal(await panel.locator('.inspect-topic > strong').textContent(), inlineTopic);
  await side.keyboard.press('Escape');
  await panel.waitFor({state:'detached'});
  await side.setViewportSize({width:1540,height:900});
  await sideAction('右侧详情').click();
  if (await side.getByTitle('暂停滚动').count()) await side.getByTitle('暂停滚动').click();
  const framed = '{"timestamp":1798780632464,"items":[{"a.b":9007199254740991}],"temperature":24.6,"humidity":58,"pressure":101.3}';
  await side.getByLabel('发布主题').fill('test/frame');
  await side.getByLabel('消息格式').selectOption('Hex');
  const frameEditor = side.locator('.publish .cm-content');
  await frameEditor.press('ControlOrMeta+a');
  await side.keyboard.insertText('000b' + Buffer.from(framed).toString('hex') + 'ff');
  await frameEditor.press('Control+Enter');
  await side.locator('.messages').evaluate(el => { el.scrollTop = el.scrollHeight; });
  await side.locator('.messages article').filter({hasText:'test/frame'}).last().locator('.entry').click();
  await panel.getByLabel('显示格式').selectOption('Text');
  await panel.getByText('已识别 1 个 JSON 片段 · 前缀 2 B · 后缀 1 B').waitFor();
  await side.evaluate(() => { navigator.clipboard.writeText = async s => { window.fieldCopy = s; }; });
  const frameContent = panel.locator('.payload-code .cm-content');
  await frameContent.getByText('1798780632464',{exact:true}).hover();
  await panel.locator('.timestamp-preview').waitFor();
  await frameContent.getByText('"a.b"',{exact:true}).click({button:'right'});
  await side.getByRole('menuitem',{name:'复制 JSON 路径'}).click();
  assert.equal(await side.evaluate(() => window.fieldCopy), '$.items[0]["a.b"]');
  await panel.getByTitle('格式化',{exact:true}).click();
  await frameContent.getByText('24.6',{exact:true}).click({button:'right'});
  await side.getByRole('menuitem',{name:'复制 JSON 片段'}).click();
  assert.equal(await side.evaluate(() => window.fieldCopy), framed);
  await side.getByLabel('消息格式').selectOption('Text');
  await side.getByLabel('发布主题').fill('test/gbk-frame');
  await frameEditor.press('ControlOrMeta+a');
  await side.keyboard.insertText('设备{"x":1}FF');
  await frameEditor.press('Control+Enter');
  await side.locator('.messages').evaluate(el => { el.scrollTop = el.scrollHeight; });
  await side.locator('.messages article').filter({hasText:'test/gbk-frame'}).last().locator('.entry').click();
  await panel.getByText('已识别 1 个 JSON 片段 · 前缀 6 B · 后缀 2 B').waitFor();
  await panel.getByLabel('显示格式').selectOption('GBK');
  await panel.getByText('已识别 1 个 JSON 片段',{exact:true}).waitFor();
  await frameContent.getByText('"x"', {exact:true}).click({button:'right'});
  await side.getByRole('menuitem',{name:'复制 JSON 路径'}).waitFor();
  assert.equal(await side.getByRole('menuitem',{name:'按此字段筛选'}).count(), 0);
  await side.keyboard.press('Escape');
  await panel.getByLabel('显示格式').selectOption('Text');
  await side.getByLabel('发布主题').fill('test/long-body');
  await side.getByLabel('消息格式').selectOption('Text');
  const sideEditor = side.locator('.publish .cm-content');
  await sideEditor.press('ControlOrMeta+a');
  await side.keyboard.insertText('{"items":[{"a.b":9007199254740993123}],"device":"1704067200","dup":343,"dup":344,"nul":"a\\u0000b","text":"' + 'abcdef'.repeat(3000) + '"}');
  await side.locator('.publish .primary').click();
  await side.locator('.publish .primary span').filter({hasText:'已发送'}).waitFor();
  await side.locator('.messages').evaluate(el => { el.scrollTop = el.scrollHeight; });
  await side.locator('.messages .payload p').filter({hasText:'abcdef'}).last().click();
  await panel.locator('.payload-code .cm-content').filter({hasText:'abcdef'}).waitFor();
  await side.evaluate(() => { navigator.clipboard.writeText = async s => { window.fieldCopy = s; }; });
  const content = panel.locator('.payload-code .cm-content');
  const key = content.getByText('"a.b"', {exact:true});
  await key.click({button:'right'});
  await side.getByRole('menuitem',{name:'复制 JSON 路径'}).click();
  assert.equal(await side.evaluate(() => window.fieldCopy), '$.items[0]["a.b"]');
  await key.click();
  await side.keyboard.press('Shift+F10');
  await side.getByRole('menuitem',{name:'复制 JSON 路径'}).waitFor();
  await side.keyboard.press('ArrowDown');
  await side.keyboard.press('Enter');
  assert.equal(await side.evaluate(() => window.fieldCopy), '9007199254740993123');
  await panel.locator('.cm-content:focus').waitFor();
  const longNumber = content.getByText('9007199254740993123',{exact:true});
  await longNumber.dblclick();
  await longNumber.click({button:'right'});
  await side.getByRole('menuitem',{name:'复制所选文本'}).click();
  assert.equal(await side.evaluate(() => window.fieldCopy),'9007199254740993123');
  assert.equal(await panel.locator('.cm-gutters').evaluate(el =>
    el.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,button:2}))),false);
  await side.getByRole('menuitem',{name:'复制所选文本'}).press('Escape');
  const ordinary = content.getByText('343',{exact:true});
  await ordinary.click({button:'right'});
  await side.getByRole('menuitem',{name:'复制 JSON 路径'}).click();
  await side.getByText('路径包含重复键，无法唯一定位字段').waitFor();
  assert.equal(await side.evaluate(() => window.fieldCopy), '9007199254740993123');
  await ordinary.click({button:'right'});
  await side.getByRole('menuitem',{name:'复制字段值'}).click();
  assert.equal(await side.evaluate(() => window.fieldCopy),'343');
  await content.getByText('"nul"',{exact:true}).click({button:'right'});
  await side.getByRole('menuitem',{name:'复制字段值'}).click();
  await side.getByText('内容含 NUL 字符，无法无损复制，剪贴板未更改').waitFor();
  assert.equal(await side.evaluate(() => window.fieldCopy),'343');
  const stamp = content.getByText('"1704067200"',{exact:true});
  await stamp.hover();
  await panel.getByText('可能是时间戳').waitFor();
  await ordinary.hover();
  await panel.locator('.timestamp-preview').waitFor({state:'hidden',timeout:3000});
  await stamp.hover();
  await panel.getByText('可能是时间戳').waitFor();
  // Travel takes longer than the idle timeout, with a pause between fields.
  await ordinary.hover();
  await side.waitForTimeout(700);
  await content.getByText('344',{exact:true}).hover();
  await side.waitForTimeout(700);
  await panel.getByTitle('复制 UTC 时间').hover();
  await side.waitForTimeout(1350);
  await panel.getByTitle('复制 UTC 时间').click();
  assert.equal(await side.evaluate(() => window.fieldCopy), '2024-01-01T00:00:00.000Z');
  await stamp.click();
  await side.keyboard.press('ArrowLeft');
  await panel.getByText('可能是时间戳').waitFor();
  await side.keyboard.press('Shift+F10');
  await side.getByRole('menuitem',{name:'复制字段值'}).click();
  assert.equal(await side.evaluate(() => window.fieldCopy), '1704067200');
  await panel.getByTitle('时间戳预览').click();
  await stamp.hover();
  assert.equal(await panel.locator('.timestamp-preview').count(),0);
  await panel.getByTitle('时间戳预览').click();
  await panel.getByTitle('搜索消息内容').click();
  await panel.getByRole('searchbox').fill('9007199');
  await content.locator('.current-hit').click({button:'right'});
  await side.getByRole('menuitem',{name:'复制 JSON 路径'}).click();
  assert.equal(await side.evaluate(() => window.fieldCopy), '$.items[0]["a.b"]');
  await panel.getByTitle('关闭搜索').click();
  await panel.locator('.cm-foldGutter span:visible').nth(1).click();
  await panel.locator('.cm-foldPlaceholder').waitFor();
  await stamp.click({button:'right'});
  await side.getByRole('menuitem',{name:'复制 JSON 路径'}).click();
  assert.equal(await side.evaluate(() => window.fieldCopy), '$.device');
  await panel.getByTitle('格式化',{exact:true}).click();
  await key.click({button:'right'});
  await side.getByRole('menuitem',{name:'复制字段值'}).click();
  assert.equal(await side.evaluate(() => window.fieldCopy), '9007199254740993123');
  await panel.getByTitle('格式化',{exact:true}).click();
  await side.evaluate(() => { delete navigator.clipboard.writeText; });
  const beforeScroll = await side.locator('.messages').evaluate(el => el.scrollTop);
  assert(await panel.locator('.payload-code .cm-scroller').evaluate(el => { el.scrollTop = 300; return el.scrollTop > 0; }));
  assert.equal(await side.locator('.messages').evaluate(el => el.scrollTop), beforeScroll);
  await side.locator('.messages').evaluate(el => { el.scrollTop = 0; });
  await side.locator('.messages article[data-index="3"] .entry').press('Shift+F10');
  await side.getByRole('menuitem', {name:'设为对比基准'}).click();
  const compareEntry = side.locator('.messages article[data-index="4"] .entry');
  const compareTopic = await compareEntry.locator('strong').getAttribute('title');
  await compareEntry.press('Shift+F10');
  await side.getByRole('menuitem', {name:'与基准对比'}).click();
  const compareTab = panel.getByRole('tab', {name:'对比', exact:true});
  assert.equal(await compareTab.getAttribute('aria-selected'), 'true');
  await panel.getByText('手动基准', {exact:true}).waitFor();
  const temperature = panel.locator('.compare-table tbody tr').filter({hasText:'$.temperature'});
  await temperature.waitFor();
  await panel.getByRole('textbox', {name:'忽略 JSON 路径'}).fill('$.temperature');
  await panel.getByRole('button', {name:'忽略路径', exact:true}).click();
  await temperature.waitFor({state:'detached'});
  await panel.locator('.compare-ignored button').filter({hasText:'$.temperature'}).click();
  await temperature.waitFor();
  const payloadTab = panel.getByRole('tab', {name:'正文', exact:true});
  const propertiesTab = panel.getByRole('tab', {name:'属性', exact:true});
  await payloadTab.click();
  assert.equal(await panel.locator('.inspect-topic > strong').textContent(), compareTopic);
  await panel.getByRole('tabpanel', {name:'正文'}).locator('.cm-content').getByText('"temperature"', {exact:true}).waitFor();
  await propertiesTab.click();
  await panel.getByRole('tabpanel', {name:'属性'}).getByText(compareTopic, {exact:true}).waitFor();
  await payloadTab.click();
  await panel.getByRole('button', {name:'关闭对比'}).click();
  await compareTab.waitFor({state:'detached'});
  assert.equal(await panel.locator('.inspect-topic > strong').textContent(), 'test/long-body');
  assert.equal(await panel.locator('.payload-code .cm-scroller').evaluate(el => el.scrollTop), 300);
  await panel.getByRole('tab', {name:'属性', exact:true}).click();
  await panel.getByRole('tabpanel', {name:'属性'}).getByText('QoS', {exact:true}).waitFor();
  await compareEntry.press('Shift+F10');
  await side.getByRole('menuitem', {name:'与基准对比'}).click();
  await compareTab.waitFor();
  await panel.getByRole('button', {name:'关闭对比'}).click();
  await compareTab.waitFor({state:'detached'});
  assert.equal(await panel.getByRole('tab', {name:'属性', exact:true}).getAttribute('aria-selected'), 'true');
  assert.equal(await panel.locator('.inspect-topic > strong').textContent(), 'test/long-body');
  await panel.getByRole('tab', {name:'正文', exact:true}).click();
  assert.equal(await panel.locator('.payload-code .cm-scroller').evaluate(el => el.scrollTop), 300);
  await side.locator('.messages article[data-index="3"] .entry').click();
  assert.equal(await panel.locator('.payload-code .cm-scroller').evaluate(el => el.scrollTop), 0);
  await panel.getByText('填入发布区').click();
  await side.getByText('已填入发布区').first().waitFor();
  await side.locator('.nav').filter({hasText:'本地调试'}).click();
  await panel.getByText('选择一条消息查看详情').waitFor();
  await entries.last().click();
  await entries.last().press('Shift+F10');
  await side.getByRole('menuitem', {name:'与上一条对比'}).waitFor();
  await side.keyboard.press('Escape');
  await sideAction('更多消息操作').click();
  await sideAction('清空记录').click();
  await sideAction('确认清空').click();
  await panel.getByText('选择一条消息查看详情').waitFor();
  await side.evaluate(() => {
    localStorage.setItem('mqdesk.language','en-US');
    localStorage.setItem('mqdesk.preferences','dark');
    localStorage.setItem('mqdesk.detailWidth','300');
  });
  await side.setViewportSize({width:390,height:540});
  await side.reload();
  await entries.last().click();
  await panel.getByTitle('Timestamp preview').waitFor();
  assert(await panel.locator('.inspect-tools').evaluate(el => el.scrollWidth <= el.clientWidth));
  await content.getByText('"temperature"',{exact:true}).click({button:'right'});
  await side.getByRole('menuitem',{name:'Copy JSON path'}).press('Escape');
  await panel.locator('.cm-content:focus').waitFor();
  await panel.getByRole('tab', {name:'Properties', exact:true}).click();
  await panel.getByRole('tabpanel', {name:'Properties'}).getByText('QoS', {exact:true}).waitFor();
  await panel.getByRole('tab', {name:'Payload', exact:true}).click();
  await side.close();
  }

  const presets = await browser.newPage();
  presets.setDefaultTimeout(5000);
  await presets.goto(new URL('./dist/index.html', import.meta.url).href);
  const action = name => presets.getByRole('button', { name, exact: true });
  const openPresets = () => action('筛选方案').click();
  const nameField = presets.getByRole('textbox', { name: '方案名称' });
  const termField = presets.getByPlaceholder('搜索主题或消息');
  const excluded = presets.getByPlaceholder('隐藏正文包含该内容的消息');
  await presets.locator('.subscription button.grow').first().click();
  const topic = await presets.locator('.message-filters .chip').innerText();
  await action('接收').click();
  await termField.fill('temp.*');
  await action('内容排除').click();
  await excluded.fill('heartbeat');
  await action('区分大小写').click();
  await action('正则表达式').click();
  await openPresets();
  await nameField.fill('设备');
  await action('保存当前筛选').click();
  await action('应用方案').waitFor();
  await presets.reload();
  await openPresets();
  await action('应用方案').click();
  assert.equal(await termField.inputValue(), 'temp.*');
  assert.equal(await excluded.inputValue(), 'heartbeat');
  assert.equal(await presets.locator('.message-filters .chip').innerText(), topic);
  for (const title of ['接收', '区分大小写', '正则表达式']) {
    assert.equal(await action(title).getAttribute('aria-pressed'), 'true');
  }
  await presets.locator('.log header .clear-filters').click();
  await termField.fill('updated');
  await openPresets();
  await nameField.fill('设备');
  await action('保存当前筛选').click();
  await presets.locator('dialog').getByText(/heartbeat/).waitFor();
  await action('确认覆盖').click();
  await action('应用方案').click();
  assert.equal(await termField.inputValue(), 'updated');
  await presets.locator('.nav').filter({hasText:'本地调试'}).click();
  await openPresets();
  await presets.getByText('暂无筛选方案').waitFor();
  await presets.keyboard.press('Escape');
  await presets.locator('.nav').filter({hasText:'工厂网关'}).click();
  assert.equal(await termField.inputValue(), 'updated');
  await presets.evaluate(() => {
    const key = 'mqdesk.messageFilters.demo-0';
    const items = JSON.parse(localStorage.getItem(key));
    items[0].filter = 'deleted/topic';
    localStorage.setItem(key, JSON.stringify(items));
  });
  await openPresets();
  await presets.getByText(/订阅已失效/).waitFor();
  assert(await action('应用方案').isDisabled());
  await presets.locator('dialog').getByRole('button', {name:'删除', exact:true}).click();
  await presets.getByText('暂无筛选方案').waitFor();
  assert.equal(await presets.evaluate(() => localStorage.getItem('mqdesk.messageFilters.demo-0')), null);
  await presets.keyboard.press('Escape');
  await presets.locator('.log header .clear-filters').click();
  for (const name of ['排除此 Topic', '仅看此 Topic']) {
    await presets.locator('.messages .entry').first().press('Shift+F10');
    await presets.getByRole('menuitem', {name}).click();
  }
  await openPresets();
  await nameField.fill('主题组合');
  await action('保存当前筛选').click();
  await action('应用方案').waitFor();
  await presets.reload();
  await openPresets();
  await action('应用方案').click();
  const onlyChip = presets.getByRole('button',{name:/移除筛选 仅看/});
  await onlyChip.waitFor();
  await presets.locator('.subscription button.grow').first().click();
  await onlyChip.waitFor({state:'detached'});
  await presets.getByRole('button',{name:/移除筛选 排除/}).waitFor();
  await presets.close();

  const follow = await browser.newPage();
  follow.setDefaultTimeout(5000);
  await follow.goto(new URL('./dist/index.html', import.meta.url).href);
  const stream = follow.locator('.messages');
  const extraFilters = follow.locator('.message-filters');
  assert(await extraFilters.isHidden());
  const countBox = await follow.locator('.log header .match-count').boundingBox();
  const tabsBox = await follow.locator('.log header .tabs').boundingBox();
  assert(countBox.x >= tabsBox.x + tabsBox.width && countBox.y < tabsBox.y + tabsBox.height);
  await stream.evaluate(el => { el.scrollTop = 0; });
  await follow.getByTitle('恢复跟随').waitFor();
  await follow.getByRole('button', {name:'模拟推送'}).click();
  const badge = follow.locator('.new-messages');
  await badge.waitFor();
  await follow.getByRole('button', {name:'停止推送'}).click();
  assert.equal(await stream.evaluate(el => el.scrollTop), 0);
  assert.equal(await stream.getAttribute('data-message-count'), '24');
  assert(parseInt(await badge.innerText()) > 0);
  await follow.getByPlaceholder('搜索主题或消息').fill('telemetry');
  await badge.waitFor({state:'hidden'});
  const matched = Number(await stream.getAttribute('data-message-count'));
  assert(matched > 0);
  const excludeButton = follow.getByRole('button', {name:'内容排除', exact:true});
  assert(await extraFilters.isHidden());
  await excludeButton.click();
  assert(await extraFilters.isVisible());
  const exclude = follow.getByPlaceholder('隐藏正文包含该内容的消息');
  await exclude.fill('TELEMETRY');
  assert.equal(Number(await stream.getAttribute('data-message-count')), matched);
  await excludeButton.click();
  await follow.locator('.message-filters .chip').click();
  assert(await extraFilters.isHidden());
  await follow.getByPlaceholder('搜索主题或消息').fill('TELEMETRY');
  await follow.getByRole('button', {name:'区分大小写'}).click();
  await stream.getByText('清除全部筛选').click();
  assert.equal(await follow.getByPlaceholder('搜索主题或消息').inputValue(), '');
  assert.equal(await follow.getByRole('button', {name:'区分大小写'}).getAttribute('aria-pressed'), 'false');
  await stream.evaluate(el => { el.scrollTop = el.scrollHeight; });
  await follow.getByTitle('暂停滚动').waitFor();
  await stream.locator('article').nth(20).locator('.entry').click();
  await follow.getByTitle('恢复跟随').waitFor();
  await follow.getByRole('button', {name:'模拟推送'}).click();
  await badge.click();
  await follow.getByTitle('暂停滚动').waitFor();
  await follow.close();

  await testWorkspaceActions();
  async function testWorkspaceActions() {
    const view = await browser.newPage();
    view.setDefaultTimeout(4000);
    await view.goto(new URL('./dist/index.html', import.meta.url).href);
    const button = name => view.getByRole('button', {name, exact:true});
    await button('行内展开').click();
    const target = view.getByLabel('发布主题');
    await target.fill('original/topic');
    await view.getByLabel('Retain').check();
    const originalCount = await view.locator('.messages').getAttribute('data-message-count');
    for (const archive of [false, true]) {
      if (archive) {
        await button('历史消息').click();
        const firstRow = view.locator('.archive-results summary').first();
        await firstRow.waitFor();
        const archiveTopic = await firstRow.locator('.payload strong').textContent();
        await firstRow.press('Shift+F10');
        await view.getByRole('menuitem',{name:'仅看此 Topic'}).click();
        const only = view.getByRole('button',{name:'移除筛选 仅看 · ' + archiveTopic});
        await only.waitFor();
        await view.waitForFunction(topic => [...document.querySelectorAll('.archive-results summary .payload strong')].every(el => el.textContent === topic), archiveTopic);
        await only.click();
        await view.locator('.archive-results summary').nth(23).waitFor();
        const panel = view.locator('.message-panel');
        for (const width of [980, 720, 390]) {
          await panel.evaluate((el, w) => { el.style.width = w + 'px'; }, width);
          const bounds = await firstRow.evaluate(row => {
            const time = row.querySelector('time');
            const direction = row.querySelector('.rx, .tx');
            const text = document.createRange();
            text.selectNodeContents(time);
            return {
              timeVisible: time.offsetWidth > 0,
              timeEnd: text.getBoundingClientRect().right,
              directionStart: direction.getBoundingClientRect().left,
              directionEnd: direction.getBoundingClientRect().right,
              payloadStart: row.querySelector('.payload').getBoundingClientRect().left,
            };
          });
          assert.equal(bounds.timeVisible, width > 610);
          assert(bounds.timeEnd + 4 <= bounds.directionStart, 'timestamp overlaps direction at ' + width);
          assert(bounds.directionEnd <= bounds.payloadStart, 'direction overlaps topic at ' + width);
        }
        await panel.evaluate(el => el.style.removeProperty('width'));
        await firstRow.click();
        const json = view.locator('.archive-results details[open] .inline-json .cm-content');
        await json.locator('.cm-line').first().click({button:'right',position:{x:4,y:8}});
        await view.getByRole('menuitem',{name:'复制 JSON 路径'}).press('Escape');
        await view.locator('.archive-results .cm-content:focus').waitFor();
      }
      const source = view.locator(archive ? '.archive-results details[open] code' : 'article.expanded .payload strong').first();
      const topic = await source.textContent();
      await button('填入发布区').click();
      assert.equal(await target.inputValue(), topic);
      assert.equal(await view.getByLabel('Retain').isChecked(), false);
      assert(await view.locator('.publish .cm-content').evaluate(el => document.activeElement === el));
      assert.equal(await view.locator('.messages').getAttribute('data-message-count'), originalCount);
      await button('撤销').click();
      assert.equal(await target.inputValue(), 'original/topic');
      assert(await view.getByLabel('Retain').isChecked());
    }
    await button('连接设置').click();
    const host = view.getByPlaceholder('localhost', {exact:true});
    const paste = value => host.evaluate((el, value) => {
      const clipboardData = new DataTransfer();
      clipboardData.setData('text/plain', value);
      el.dispatchEvent(new ClipboardEvent('paste', {bubbles:true, cancelable:true, clipboardData}));
    }, value);
    const oldHost = await host.inputValue();
    await paste('wss://broker.example.com:443/iot?tenant=a%2Fb');
    assert.equal(await host.inputValue(), 'broker.example.com');
    await view.locator('dialog input').evaluateAll(inputs => inputs.map(el => el.value)).then(values => {
      assert(values.includes('443') && values.includes('/iot?tenant=a%2Fb'));
    });
    await button('撤销').click();
    await paste('mqtt://host:70000');
    assert.equal(await host.inputValue(), oldHost);
    await button('取消').click();
    await button('调试环境').click();
    await button('搜索连接').click();
    const search = view.getByRole('textbox', {name:'搜索连接'});
    await search.fill('127.0');
    await search.press('ArrowDown');
    await search.press('Enter');
    await view.locator('.nav.chosen').filter({hasText:'本地调试'}).waitFor();
    await search.press('Escape');
    assert.equal(await button('调试环境').getAttribute('aria-expanded'), 'false');
    await button('调试环境').click();
    await button('本地调试').click({button:'right'});
    await view.getByRole('menuitem',{name:'置顶'}).click();
    await view.reload();
    await view.locator('.nav').first().locator('.pin-path').waitFor();
    assert.equal(await view.locator('.nav').count(), 3);
    await view.locator('.nav').first().click({button:'right'});
    await view.getByRole('menuitem',{name:'取消置顶'}).click();
    assert.equal(await view.locator('.nav').nth(1).textContent(), '本地调试');
    await view.close();
  }

  await testBackup();
  async function testBackup() {
    const view = await browser.newPage();
    view.setDefaultTimeout(5000);
    const settings = async () => {
      await view.goto(new URL('./dist/index.html', import.meta.url).href);
      await view.locator('aside button[title="设置"]').click();
    };
    const load = buffer => view.locator('.settings-panel input[type=file]').setInputFiles({name:'backup.json', mimeType:'application/json', buffer});
    const passphrase = 'backup-passphrase';
    const secondPassphrase = 'second-passphrase';
    const secret = 'fixture-login';
    const openExport = async () => {
      await view.getByRole('button', {name:'导出连接', exact:true}).click();
      const dialog = view.locator('dialog.backup-dialog');
      await dialog.waitFor();
      return dialog;
    };
    const save = async ({encrypted = false, passphrase = '', configure} = {}) => {
      const download = view.waitForEvent('download');
      const dialog = await openExport();
      if (configure) await configure(dialog);
      if (encrypted) {
        await dialog.getByLabel('加密导出（包含连接密码）').check();
        await dialog.getByLabel('备份密码', {exact:true}).fill(passphrase);
      }
      await dialog.getByRole('button', {name:'导出', exact:true}).click();
      return readFile(await (await download).path());
    };
    await settings();
    await load(Buffer.from(JSON.stringify({
      id:'backup-source', name:'backup-demo', host:'localhost', port:1883,
      clientId:'backup-client', password:secret,
      mqdeskQuickCommands:[{id:'quick-1', name:'快发', topic:'demo/quick', payload:'{}', format:'JSON', qos:1, retain:false, color:'blue'}],
    })));
    await view.locator('.settings-feedback').filter({hasText:'已导入 1'}).waitFor();
    const inspect = await openExport();
    const all = inspect.getByLabel('全部', {exact:true});
    assert(await all.isChecked());
    await inspect.getByLabel('收藏', {exact:true}).uncheck();
    assert.equal(await all.evaluate(el => el.indeterminate), true);
    assert.equal(await all.isChecked(), false);
    await all.check();
    assert(await inspect.getByLabel('快捷指令', {exact:true}).isChecked());
    await inspect.getByRole('button', {name:'取消', exact:true}).click();
    await inspect.waitFor({state:'detached'});
    const plain = await save();
    assert.doesNotMatch(plain.toString(), /fixture-login|"password"/);
    assert.equal(JSON.parse(plain).records.find(r => r.name === 'backup-demo').mqdeskQuickCommands[0].name, '快发');
    const file = await save({encrypted:true, passphrase});
    assert.doesNotMatch(file.toString(), /fixture-login|backup-demo/);
    await view.reload();
    await view.locator('aside button[title="设置"]').click();
    await load(file);
    const password = view.getByLabel('备份密码', {exact:true});
    await password.fill('wrong-password');
    const restore = view.getByText('解密并导入', {exact:true});
    await restore.click();
    await view.locator('.settings-feedback').filter({hasText:'密码错误'}).waitFor();
    assert.equal(await view.locator('.nav').filter({hasText:'backup-demo'}).count(), 0);
    await password.fill(passphrase);
    await restore.click();
    await view.locator('.nav').filter({hasText:'backup-demo'}).waitFor();
    const restored = await save({encrypted:true, passphrase:secondPassphrase});
    const { registerHooks } = await import('node:module');
    const hooks = registerHooks({resolve(specifier, context, next) {
      return next(specifier.startsWith('./') && !specifier.endsWith('.ts') ? `${specifier}.ts` : specifier, context);
    }});
    const { encryptedBackup } = await import('./profileTransfer.ts');
    hooks.deregister();
    const backup = await encryptedBackup(restored.toString())(secondPassphrase);
    assert.equal(backup.profiles[0].password, secret);
    assert.equal(backup.profiles[0].quickCommands[0].name, '快发');
    await view.close();
  }
  await testBackupExtras();
  async function testBackupExtras() {
    const view = await browser.newPage();
    view.setDefaultTimeout(5000);
    await view.goto(new URL('./dist/index.html', import.meta.url).href);
    await view.evaluate(() => localStorage.clear());
    await view.reload();
    await view.locator('aside button[title="设置"]').click();
    const file = {
      format: 'mqdesk-backup',
      version: 2,
      records: [{
        id: 'source-a', name: 'extras-demo', host: 'localhost', port: 1883, clientId: 'extras-client',
        mqdeskQuickCommands: [{id: 'quick-a', name: '快发', topic: 'demo/quick', payload: '{}', format: 'JSON', qos: 1, retain: false, color: 'blue'}],
      }],
      favorites: [{id: 'fav-a', profileId: 'source-a', name: '收藏一', topic: 'favorite/topic', payload: '{}', qos: 1, retain: false, format: 'JSON', createdAt: 1}],
      scheduledTasks: [{id: 'task-a', profileId: 'source-a', name: '定时一', topic: 'scheduled/topic', payload: '{}', format: 'JSON', qos: 0, retain: false, intervalMs: 60000, enabled: true, createdAt: 1, updatedAt: 2}],
      preferences: {theme: 'dark', closeToTray: false, historyLimit: 123},
    };
    await view.locator('.settings-panel input[type=file]').setInputFiles({name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(file))});
    await view.locator('.settings-feedback').filter({hasText: '并恢复1 个收藏、1 个定时任务、偏好设置、1 个快捷指令'}).waitFor();
    await view.waitForSelector('[data-theme="dark"]');
    const stored = await view.evaluate(() => ({
      favorites: JSON.parse(localStorage.getItem('mqdesk.favorites')),
      tasks: JSON.parse(localStorage.getItem('mqdesk.scheduledTasks')),
      theme: localStorage.getItem('mqdesk.preferences'),
      limit: localStorage.getItem('mqdesk.historyLimit'),
    }));
    assert.equal(stored.favorites[0].name, '收藏一');
    assert.equal(stored.favorites[0].profileId, stored.tasks[0].profileId);
    assert.notEqual(stored.favorites[0].profileId, 'source-a');
    assert.equal(stored.theme, 'dark');
    assert.equal(stored.limit, '123');
    const download = view.waitForEvent('download');
    await view.getByRole('button', {name: '导出连接', exact: true}).click();
    const dialog = view.locator('dialog.backup-dialog');
    await dialog.getByLabel('快捷指令', {exact: true}).uncheck();
    assert.equal(await dialog.getByLabel('全部', {exact: true}).evaluate(el => el.indeterminate), true);
    await dialog.getByRole('button', {name: '导出', exact: true}).click();
    const exported = JSON.parse(await readFile(await (await download).path(), 'utf8'));
    assert.equal(exported.format, 'mqdesk-backup');
    assert.equal(exported.favorites[0].name, '收藏一');
    assert.equal(exported.scheduledTasks[0].name, '定时一');
    assert.deepEqual(exported.preferences, {theme: 'dark', closeToTray: false, historyLimit: 123, language: 'zh-CN'});
    assert.equal(exported.records.find(record => record.name === 'extras-demo').mqdeskQuickCommands, undefined);
    const legacyDownload = view.waitForEvent('download');
    await view.getByRole('button', {name: '导出连接', exact: true}).click();
    const plainDialog = view.locator('dialog.backup-dialog');
    await plainDialog.getByLabel('全部', {exact: true}).uncheck();
    assert.equal(await plainDialog.getByLabel('收藏', {exact: true}).isChecked(), false);
    await plainDialog.getByRole('button', {name: '导出', exact: true}).click();
    const legacy = JSON.parse(await readFile(await (await legacyDownload).path(), 'utf8'));
    assert(Array.isArray(legacy));
    assert.equal(legacy.find(record => record.name === 'extras-demo').mqdeskQuickCommands, undefined);
    await view.close();
  }
  await testSorting();
  async function testSorting() {
    const sorting = await browser.newPage();
    sorting.setDefaultTimeout(3000);
    await sorting.goto(new URL("./dist/index.html", import.meta.url).href);
    await sorting.evaluate(() =>
      localStorage.setItem(
        "mqdesk.groups",
        JSON.stringify(["调试环境", "调试环境/子组", "其他"]),
      ),
    );
    await sorting.reload();
    const expected = new Map();
    for (const selector of [".nav", ".subscription", ".folder"]) {
      const rows = sorting.locator(selector);
      await rows.nth(1).waitFor();
      const names = await rows.allTextContents();
      const last = selector === ".folder" ? 2 : 1;
      await rows
        .nth(last)
        .dragTo(rows.first(), { targetPosition: { x: 20, y: 4 } });
      names.unshift(...names.splice(last, 1));
      assert.deepEqual(await rows.allTextContents(), names);
      expected.set(selector, names);
    }
    await sorting.reload();
    await sorting.locator(".subscription").first().waitFor();
    for (const [selector, names] of expected)
      assert.deepEqual(
        await sorting.locator(selector).allTextContents(),
        names,
      );
    const other = sorting.locator(".folder").first();
    const otherRows = sorting
      .locator(".folder + .group-connections")
      .first()
      .locator(".nav");
    const nav = sorting.locator(".nav");
    const [first, second, third] = await nav.allTextContents();
    await nav.last().dragTo(other);
    assert.deepEqual(await otherRows.allTextContents(), [third]);
    await nav
      .last()
      .dragTo(otherRows.first(), { targetPosition: { x: 20, y: 4 } });
    assert.deepEqual(await otherRows.allTextContents(), [second, third]);
    await other.click();
    await nav.last().hover();
    await sorting.mouse.down();
    await other.hover();
    await other.hover();
    await sorting
      .locator('.folder[aria-expanded="true"]')
      .filter({ hasText: "其他" })
      .waitFor();
    await sorting.mouse.up();
    assert.deepEqual(await otherRows.allTextContents(), [second, third, first]);
    await otherRows
      .nth(1)
      .dragTo(
        sorting
          .locator("header")
          .filter({ has: sorting.getByTitle("新建", { exact: true }) }),
      );
    await sorting.reload();
    await sorting.locator(".root-connection").waitFor();
    assert.deepEqual(
      await sorting.locator(".root-connection").allTextContents(),
      [third],
    );
    assert.deepEqual(await otherRows.allTextContents(), [second, first]);
    const folder = path => sorting.locator(`.folder span[title="${path}"]`);
    await folder('调试环境/子组').dragTo(folder('其他'));
    await folder('其他/子组').waitFor();
    await folder('其他/子组').click({button: 'right'});
    await sorting.getByRole('menuitem', {name: '新建连接'}).click();
    assert.equal(await sorting.locator('.connection-form select').first().inputValue(), '其他/子组');
    await sorting.getByRole('button', {name: '取消', exact: true}).click();
    await folder('其他').dragTo(folder('调试环境'));
    await folder('调试环境/其他/子组').waitFor();
    await folder('调试环境').dragTo(folder('调试环境/其他/子组'));
    await sorting.reload();
    await folder('调试环境/其他/子组').waitFor();
    assert.deepEqual(await sorting.locator('.folder + .group-connections').nth(1).locator('.nav').allTextContents(), [second, first]);
    await folder('调试环境/其他').dragTo(sorting.locator('header').filter({has: sorting.getByTitle('新建', {exact:true})}));
    await folder('其他/子组').waitFor();
    await sorting.close();
  }
  const page = await browser.newPage({
    viewport: { width: 1320, height: 870 },
  });
  page.setDefaultTimeout(3000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(new URL("./dist/index.html", import.meta.url).href);
  const btn = (name) => page.getByRole("button", { name, exact: true });
  await btn('行内展开').click();
  await page.locator("article").first().waitFor();
  await page.waitForTimeout(250);
  const template = 'device/${sn}/up';
  await page.getByLabel('发布主题').fill(template);
  await page.getByText('缺少变量：sn').waitFor();
  await btn('连接变量').click();
  await page.getByLabel('变量名').fill('sn');
  await page.getByLabel('变量值').fill('A');
  await btn('保存并应用').click();
  await btn('添加订阅').click();
  await page.getByPlaceholder('factory/+/telemetry').fill(`${template}\ndevice/B/up`);
  await btn('保存').click();
  await btn('连接变量').click();
  await page.getByLabel('变量值').fill('B');
  assert(await btn('保存并应用').isDisabled());
  await page.getByText('订阅主题冲突：device/B/up').waitFor();
  await page.getByLabel('变量值').fill('C');
  await btn('保存并应用').click();
  await page.getByText('实际主题 device/C/up').waitFor();
  await page.locator('.publish .primary').click();
  await page.locator('article', {hasText: 'device/C/up'}).nth(1).waitFor();
  assert.equal(await page.getByLabel('发布主题').inputValue(), template);
  await page.locator('.publish').getByRole('button', {name: '收藏', exact: true}).click();
  await page.getByLabel('收藏名称').fill('变量指令');
  await btn('保存收藏').click();
  await page.getByLabel('发布主题').fill('untouched/draft');
  const openCommands = page.locator('.publish').getByRole('button', { name: /^收藏夹/ });
  await openCommands.click();
  const commands = page.locator('dialog.favorites-dialog');
  await commands.getByText('实际主题 device/C/up').waitFor();
  await btn('直接发送').click();
  await commands.locator('output', {hasText: '变量指令'}).waitFor();
  assert.equal(await page.getByLabel('发布主题').inputValue(), 'untouched/draft');
  await page.keyboard.press('Escape');
  await page.locator('article', {hasText: 'device/C/up'}).nth(3).waitFor();
  await btn('快捷指令').click();
  const quick = page.getByRole('region', {name: '快捷发送面板'});
  const quickButtons = quick.locator('[data-command]');
  assert.equal(await quickButtons.count(), 0);
  await openCommands.click();
  await btn('添加到快捷').click();
  await page.keyboard.press('Escape');
  await quickButtons.first().hover();
  await quick.getByRole('tooltip').getByText('主题：device/C/up').waitFor();
  await quick.getByRole('button', {name: /变量指令/}).click();
  await page.locator('article', {hasText: 'device/C/up'}).nth(5).waitFor();
  assert.equal(await page.getByLabel('发布主题').inputValue(), 'untouched/draft');
  await page.evaluate(() => localStorage.removeItem('mqdesk.variables.demo-0'));
  await page.reload();
  await quick.waitFor();
  assert(await quick.getByRole('button', {name: /变量指令/}).isDisabled());
  await openCommands.click();
  const beforeInvalidSend = await page.locator('article .tx').count();
  await btn('直接发送').click();
  await commands.locator('output', {hasText: '缺少变量：sn'}).waitFor();
  assert.equal(await page.locator('article .tx').count(), beforeInvalidSend);
  await commands.getByRole('button', {name:'删除',exact:true}).click();
  await commands.getByRole('button', {name:'确认删除'}).click();
  await commands.locator('.favorite-row').waitFor({state:'detached'});
  await page.keyboard.press('Escape');
  assert.equal(await quickButtons.count(), 1);
  const quickMenu = async (button, name) => {
    await button.locator('span').first().click({button:'right'});
    assert.equal(await button.evaluate(el => getComputedStyle(el).userSelect), 'none');
    assert.equal(await page.evaluate(() => window.getSelection()?.toString()), '');
    await page.getByRole('menuitem', {name,exact:true}).click();
  };
  const quickDialog = page.locator('dialog:visible');
  const editName = quickDialog.getByLabel('名称', {exact:true});
  await quick.locator('.quick-add').click();
  await page.getByRole('menuitem', {name:'手动添加'}).click();
  await editName.fill('开灯');
  await quickDialog.locator('input[name=topic]').fill('light/on');
  await quickDialog.getByLabel('绿色').check();
  await quickDialog.locator('textarea').fill('{bad');
  await btn('保存').click();
  await quickDialog.getByText(/JSON 格式有误/).waitFor();
  await quickDialog.locator('textarea').fill('');
  await btn('保存').click();
  await quickMenu(quickButtons.last(), '编辑');
  await editName.fill('灯光');
  await btn('保存').click();
  await quickButtons.last().dragTo(quickButtons.first());
  assert.equal(await quickButtons.first().getAttribute('data-color'), 'green');
  assert.equal(await page.locator('article .tx').count(), beforeInvalidSend);
  await page.reload();
  await quickButtons.first().getByText('灯光').waitFor();
  await quickButtons.first().click();
  await page.locator('article', {hasText:'light/on'}).waitFor();
  await quickMenu(quickButtons.first(), '复制为新按钮');
  await btn('保存').click();
  assert.equal(await quickButtons.count(), 3);
  await quickMenu(quickButtons.last(), '删除');
  await btn('确认删除').click();
  assert.equal(await quickButtons.count(), 2);
  await quickMenu(quickButtons.first(), '填入发布区');
  assert.equal(await page.getByLabel('发布主题').inputValue(), 'light/on');
  await quick.locator('.quick-add').click();
  await page.getByRole('menuitem', {name:'从发布区添加'}).click();
  assert.equal(await quickDialog.locator('input[name=topic]').inputValue(), 'light/on');
  await editName.fill('备用');
  await btn('保存').click();
  await quickMenu(quickButtons.last(), '添加到收藏');
  assert.equal(await page.getByLabel('收藏名称').inputValue(), '备用');
  await btn('保存收藏').click();
  await quickDialog.waitFor({state:'detached'});
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await btn("行内展开").click();
  await page.locator('aside button[title="设置"]').click();
  const settings = page.locator('.workspace-page');
  assert.equal(await settings.getByRole('link', { name: 'andyxqq/MQDesk' }).getAttribute('href'), 'https://github.com/andyxqq/MQDesk');
  for (const [width, height] of [[1320, 870], [390, 400]]) {
    await page.setViewportSize({ width, height });
    assert((await settings.boundingBox()).height > height * 0.8);
    await page.locator('.settings-version').scrollIntoViewIfNeeded();
    assert(await settings.evaluate(el => el.scrollWidth <= el.clientWidth));
  }
  await page.setViewportSize({ width: 1320, height: 870 });
  const theme = settings.locator('select').first();
  const tray = await settings.getByRole('switch', { name: '关闭窗口时最小化到托盘' }).boundingBox();
  const tolerant = settings.getByRole('switch', { name: 'JSON 容错格式化' });
  assert(await tolerant.isChecked());
  const select = await theme.boundingBox();
  assert.equal(tray.x + tray.width, select.x + select.width);
  assert(tray.width >= 31);
  await theme.selectOption('dark');
  await page.waitForSelector('[data-theme="dark"]');
  await theme.selectOption('light');
  await page.keyboard.press('Escape');
  await settings.waitFor({state:'detached'});
  for (const action of ['禁用订阅', '启用订阅']) {
    await page.locator('.subscription').first().click({button: 'right'});
    await page.locator('.subscription-menu').getByText(action).click();
  }
  await btn('连接日志').click();
  await page.locator('.event-row', { hasText: '取消订阅成功' }).waitFor();
  await page.keyboard.press('Escape');
  await page.locator('.messages').waitFor();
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
  await page.screenshot({ path: "../build/screenshots/workspace.png" });
  const entries = page.locator(".entry");
  await entries.nth(0).click();
  await entries.nth(1).click();
  assert.equal(await page.locator("article.expanded").count(), 3);
  await entries.nth(0).click();
  assert.equal(await entries.nth(1).getAttribute("aria-expanded"), "true");
  const sidebarBar = page.locator('.sidebar-splitter');
  const sidebarHeight = () => page.locator('.subs').evaluate(el => el.getBoundingClientRect().height);
  const autoHeight = await sidebarHeight();
  const connectionList = page.locator('aside > section').first();
  assert(await connectionList.evaluate(el => {
    const last = Array.from(el.querySelectorAll('.nav')).at(-1);
    return Math.abs(el.getBoundingClientRect().bottom - last.getBoundingClientRect().bottom) < 12;
  }));
  await sidebarBar.hover();
  const sidebarBox = await sidebarBar.boundingBox();
  await page.mouse.down();
  await page.mouse.move(sidebarBox.x + sidebarBox.width / 2, sidebarBox.y + sidebarBox.height / 2 + 150, { steps: 5 });
  await page.mouse.up();
  assert(Math.abs(await sidebarHeight() - autoHeight + 150) < 2);
  await page.reload();
  await sidebarBar.waitFor();
  assert(Math.abs(await sidebarHeight() - autoHeight + 150) < 2);
  const ratio = () => page.locator('.subs').evaluate(el =>
    el.offsetHeight / (el.offsetHeight + el.previousElementSibling.previousElementSibling.offsetHeight));
  const manualRatio = await ratio();
  await page.setViewportSize({ width: 1320, height: 720 });
  assert(Math.abs(await ratio() - manualRatio) < 0.005);
  await page.setViewportSize({ width: 1320, height: 870 });
  await sidebarBar.press('ArrowUp');
  assert(Math.abs(await sidebarHeight() - autoHeight + 134) < 2);
  await sidebarBar.dblclick();
  assert.equal(await sidebarHeight(), autoHeight);
  const splitter = page.locator(".panel-splitter");
  const publishHeight = async () => (await page.locator(".publish").boundingBox()).height;
  const initialHeight = await publishHeight();
  await splitter.hover();
  const bar = await splitter.boundingBox();
  await page.mouse.down();
  await page.mouse.move(bar.x + bar.width / 2, bar.y + bar.height / 2 - 60, { steps: 5 });
  await page.mouse.up();
  assert(Math.abs((await publishHeight()) - initialHeight - 60) < 2);
  await splitter.dblclick();
  assert.equal(await publishHeight(), initialHeight);
  await btn("新建").click();
  await btn("新建分组").click();
  await page.getByLabel("分组名称").fill("测试分组");
  await btn("创建").click();
  await page.reload();
  const folder = btn("测试分组");
  await folder.hover();
  assert.equal((await folder.boundingBox()).width, (await page.locator('.nav').first().boundingBox()).width);
  await folder.click();
  await btn("新建").click();
  await btn("新建连接").click();
  const group = page.getByRole("combobox", { name: "分组" });
  assert.equal(await group.inputValue(), "");
  await group.selectOption("测试分组");
  await page.screenshot({ path: "../build/screenshots/connection.png" });
  const protocol = page.getByLabel('协议');
  for (const [scheme, port] of [['mqtts', '8883'], ['ws', '8083'], ['wss', '8084']]) {
    await protocol.selectOption(scheme);
    assert.equal(await page.getByLabel('端口').inputValue(), port);
    assert.equal(await page.getByLabel('CA 证书').isVisible(), scheme !== 'ws');
    assert.equal(await page.getByLabel('WebSocket 路径').isVisible(), scheme !== 'mqtts');
  }
  const wsPath = page.getByLabel('WebSocket 路径');
  assert.equal(await wsPath.inputValue(), '/mqtt');
  await wsPath.fill('/custom?client=1');
  await page.getByLabel('遗嘱消息').check();
  await page.getByLabel('遗嘱主题').fill('test/status');
  await page.getByLabel('遗嘱格式').selectOption('Hex');
  await page.getByLabel('遗嘱 QoS').selectOption('2');
  await page.getByLabel('遗嘱 Retain').check();
  await page.getByLabel('遗嘱内容').fill('00 FF 41');
  async function checkConnectionScroll() {
    const fields = page.locator('.connection-fields');
    const header = page.locator('dialog > header');
    const footer = page.locator('.connection-form > footer');
    await fields.evaluate(el => { el.scrollTop = 0; });
    const top = (await header.boundingBox()).y;
    const bottom = (await footer.boundingBox()).y;
    await fields.evaluate(el => { el.scrollTop = el.scrollHeight; });
    assert(await fields.evaluate(el => el.scrollTop > 0));
    assert.equal((await header.boundingBox()).y, top);
    assert.equal((await footer.boundingBox()).y, bottom);
    assert.equal(await page.locator('dialog').evaluate(el => el.scrollTop), 0);
  }
  await checkConnectionScroll();
  await page.getByPlaceholder("开发环境").fill("测试设备");
  await page.getByPlaceholder("localhost").fill("localhost");
  const period = page.getByLabel("重连周期（秒）"),
    keep = page.getByLabel("Keep Alive（秒）"),
    auto = page.getByRole("switch", { name: "自动重连" });
  assert.equal(await period.inputValue(), "5");
  assert.equal(await keep.inputValue(), "60");
  assert(await auto.isChecked());
  await page.getByLabel("Clean Session").uncheck();
  const expiry = page.getByLabel('会话过期时间（秒）');
  assert.equal(await expiry.count(), 0);
  await page.getByLabel("MQTT 版本").selectOption("5.0");
  assert.equal(await expiry.inputValue(), '0');
  for (const invalid of ['', '-1', '0.5', '4294967296']) {
    await expiry.fill(invalid);
    assert(await expiry.evaluate(e => !e.validity.valid));
  }
  await expiry.fill('4294967295');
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
  assert.equal(await page.locator('.nav.chosen i.retrying, .name i.retrying').count(), 2);
  await btn("断开").waitFor();
  await btn("断开").click();
  await page.waitForTimeout(1100);
  await btn("连接").click();
  await btn("测试设备").waitFor();
  await folder.click();
  assert.equal(await btn("测试设备").count(), 0);
  await btn("连接设置").click();
  assert.equal(await wsPath.inputValue(), '/custom?client=1');
  assert.equal(await page.getByLabel('遗嘱内容').inputValue(), '00 FF 41');
  assert.equal(await page.getByLabel('遗嘱 QoS').inputValue(), '2');
  assert(await page.getByLabel('遗嘱 Retain').isChecked());
  await page.getByLabel('遗嘱消息').uncheck();
  assert.equal(await group.inputValue(), "测试分组");
  await group.selectOption("");
  await checkConnectionScroll();
  assert.equal(await expiry.inputValue(), '4294967295');
  assert.equal(await keep.inputValue(), "30");
  assert.equal(await period.inputValue(), "1");
  assert(!(await page.getByLabel("Clean Start").isChecked()));
  await auto.uncheck();
  assert(await period.isDisabled());
  await btn("保存").click();
  await page.locator('.root-connection', { hasText: '测试设备' }).waitFor();
  await btn("模拟掉线").click();
  await page.waitForTimeout(1100);
  await btn("连接").click();
  await btn("添加订阅").click();
  assert.equal(await page.locator("select[name=qos]").inputValue(), "0");
  const topicInput = page.getByPlaceholder("factory/+/telemetry");
  for (const invalid of ['bad/#/topic', 'factory/+/command']) {
    await topicInput.fill(`factory/+/command\n${invalid}`);
    await btn('保存').click();
    assert(await topicInput.isVisible());
    assert.equal(await page.locator('.subscription').count(), 0);
  }
  await topicInput.fill('factory/+/command\n\nfactory/status/#');
  await btn('保存').click();
  assert.equal(await page.locator('.subscription').count(), 2);
  const command = btn('订阅操作 factory/+/command');
  await command.click();
  await page.getByRole('menuitem', { name: '编辑订阅' }).click();
  await page.getByLabel('显示别名').fill('设备指令');
  await btn('保存').click();
  await page.locator('.subscription', { hasText: '设备指令' }).waitFor();
  await page.evaluate(() => {
    navigator.clipboard.writeText = async text => { window.copiedTopic = text; };
  });
  await command.click();
  await page.getByRole('menuitem', { name: '复制 Topic' }).click();
  assert.equal(await page.evaluate(() => window.copiedTopic), 'factory/+/command');
  await page.evaluate(() => { delete navigator.clipboard.writeText; });
  await page.getByLabel('发布主题').fill('factory/line1/command');
  await page.getByLabel('Retain').check();
  await page.locator('.publish .primary').click();
  await page.locator('article .tx + .payload .retain-flag').waitFor();
  await page.getByLabel('Retain').uncheck();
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
  await btn("工厂网关").click();
  await btn("格式化").click();
  const editor = page.locator(".publish .cm-content");
  const longTopic = 'devices/' + 'segment/'.repeat(60) + 'telemetry';
  await page.getByLabel('发布主题').fill(longTopic);
  const beforeSend = await editor.innerText();
  await editor.press("Control+Enter");
  assert.equal(await page.locator('.publish .primary span').innerText(), '已发送');
  assert.equal(await page.locator("article").count(), 25);
  assert.equal(await editor.innerText(), beforeSend);
  await btn('历史').click();
  const tail = page.locator(`.payload strong[title="${longTopic}"] .topic-tail`).first();
  for (const topic of [tail, page.locator(`.history p[title="${longTopic}"]`).first()]) {
    assert(await topic.evaluate(el => el.scrollWidth > el.clientWidth &&
      getComputedStyle(el).textOverflow === 'ellipsis'));
  }
  await page.keyboard.press('Escape');
  await tail.locator('xpath=ancestor::button').focus();
  assert(await tail.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  assert.equal(await tail.textContent(), longTopic);
  await editor.press("ControlOrMeta+a");
  await page.keyboard.insertText("{bad");
  await editor.press("Control+Enter");
  await page.getByText("JSON 格式有误，请检查后发送").waitFor();
  assert.equal(await page.locator("article").count(), 25);
  assert(await atBottom());
  await btn("暂停滚动").click();
  await list.evaluate((el) => (el.scrollTop = 0));
  await btn("模拟推送").click();
  await page.locator('.new-messages').waitFor();
  await btn("停止推送").click();
  assert.equal(await list.getAttribute('data-message-count'), '25');
  assert.equal(await list.evaluate((el) => el.scrollTop), 0);
  await btn("恢复跟随").click();
  assert(Number(await list.getAttribute('data-message-count')) > 25);
  assert(await atBottom());
  const first = { data: ['a"}b', { id: 1 }] };
  const raw = `11${JSON.stringify(first)}22[2]FF`;
  const pretty = `11${JSON.stringify(first, null, 2)}22[\n  2\n]FF`;
  await editor.press('ControlOrMeta+a');
  await page.keyboard.insertText(raw);
  await btn('格式化').click();
  await page.getByText('JSON 格式有误，已格式化 2 个 JSON 片段').waitFor();
  assert.equal(await editor.innerText(), pretty);
  await editor.press('Control+Enter');
  await page.getByText('JSON 格式有误，请检查后发送').waitFor();
  await page.getByLabel('消息格式').selectOption('Text');
  await editor.press('ControlOrMeta+a');
  await page.keyboard.insertText(raw);
  await editor.press('Control+Enter');
  const row = page.locator('article').last();
  if (!(await row.locator('.detail').count())) await row.locator('.entry').click();
  const mixedBody = row.locator('.inline-json .cm-content');
  await mixedBody.waitFor();
  assert.deepEqual(await mixedBody.locator('.cm-line').allTextContents(), pretty.split('\n'));
  await page.evaluate(() => {
    navigator.clipboard.writeText = async text => { window.copied = text; };
  });
  await mixedBody.getByText('"id"', {exact:true}).click({button:'right'});
  await page.getByRole('menuitem',{name:'复制 JSON 路径'}).click();
  assert.equal(await page.evaluate(() => window.copied), '$.data[1].id');
  await mixedBody.getByText('2', {exact:true}).click({button:'right'});
  await page.getByRole('menuitem',{name:'复制 JSON 片段'}).click();
  assert.equal(await page.evaluate(() => window.copied), '[2]');
  const copyContent = row.getByRole('button', { name: '复制内容' });
  const copyWidth = (await copyContent.boundingBox()).width;
  await copyContent.click();
  assert.equal(await copyContent.innerText(), '已复制');
  assert.equal((await copyContent.boundingBox()).width, copyWidth);
  assert.equal(await page.evaluate(() => window.copied), raw);
  await row.getByText('复制全部').click();
  assert.equal(await page.evaluate(() => window.copied), `${longTopic}\n${raw}`);
  await page.locator('aside button[title="设置"]').click();
  await tolerant.uncheck();
  await btn('返回工作台').click();
  assert.equal(await row.locator('pre').textContent(), raw);
  await page.getByLabel('消息格式').selectOption('JSON');
  await btn('格式化').click();
  await page.getByText('JSON 格式有误，请检查括号和引号').first().waitFor();
  assert.equal(await editor.innerText(), raw);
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
  await btn("新建").waitFor();
  await page.setViewportSize({ width: 1320, height: 870 });
  await page.reload();
  await page.locator('aside button[title="设置"]').click();
  assert.equal(await tolerant.isChecked(), false);
  const menuAction = async (row, name) => {
    await row.click({ button: 'right' });
    await page.getByRole('menuitem', { name, exact: true }).click();
  };
  const source = page.locator('.nav').first();
  await menuAction(source, '编辑');
  const client = page.getByLabel('Client ID');
  const original = await client.inputValue();
  await btn('取消').click();
  await menuAction(source, '复制配置');
  const clone = page.locator('.nav').filter({ hasText: '副本' });
  await menuAction(clone, '编辑');
  assert.notEqual(await client.inputValue(), original);
  await btn('取消').click();
  await menuAction(clone, '删除');
  await btn('确认删除').click();
  await clone.waitFor({ state: 'detached' });
  await menuAction(btn('调试环境'), '新建子分组');
  await page.getByLabel('分组名称').fill('子组');
  await btn('创建').click();
  await menuAction(btn('调试环境'), '重命名');
  await page.getByLabel('分组名称').fill('新环境');
  await btn('保存').click();
  await page.getByTitle('新环境/子组').waitFor();
  await btn('新环境').click();
  assert.equal(await btn('子组').count(), 0);
  await menuAction(btn('新环境'), '删除分组');
  await btn('确认删除').click();
  await page.locator('.root-connection').first().waitFor();

  // 收藏：保存/重复校验/跨范围/搜索/回填/切换连接/重命名/移动/删除/持久化。
  await btn('工厂网关').click();
  const composer = page.locator('.publish');
  const rawFavorite = '{"saved":true}';
  await page.getByLabel('发布主题').fill('favorite/test/topic');
  await page.getByLabel('消息格式').selectOption('JSON');
  await editor.press('ControlOrMeta+a');
  await page.keyboard.insertText(rawFavorite);
  const favoriteButton = composer.getByRole('button', { name: '收藏', exact: true });
  const favoritesButton = composer.getByRole('button', { name: /^收藏夹/ });
  const saveDialog = page.locator('dialog.favorite-dialog');
  const favoritesDialog = page.locator('dialog.favorites-dialog');
  const favoriteBox = await favoriteButton.boundingBox();
  const sizeBox = await composer.locator('footer > small').boundingBox();
  const sendBox = await composer.getByRole('button', { name: /^发送/ }).boundingBox();
  assert.ok(
    favoriteBox &&
      sizeBox &&
      sendBox &&
      favoriteBox.x < sizeBox.x &&
      sizeBox.x < sendBox.x &&
      sizeBox.x - (favoriteBox.x + favoriteBox.width) < 24 &&
      sendBox.x - (sizeBox.x + sizeBox.width) < 24,
    '收藏按钮应在 Payload 大小左侧，两者位于发送按钮左侧附近',
  );

  await favoriteButton.click();
  await saveDialog.waitFor();
  assert.equal(
    await saveDialog.getByRole('radio', { name: /当前连接/ }).isChecked(),
    true,
  );
  assert.equal(
    await saveDialog.locator('.favorite-preview-heading code').innerText(),
    'favorite/test/topic',
  );
  await saveDialog.getByLabel('收藏名称').fill('测试收藏');
  await saveDialog.getByRole('button', { name: '保存收藏', exact: true }).click();
  await saveDialog.waitFor({ state: 'detached' });
  assert.equal(await favoriteButton.locator('svg').getAttribute('fill'), 'currentColor');
  await favoriteButton.click();
  await saveDialog.waitFor();
  await saveDialog.getByRole('button', { name: '保存收藏', exact: true }).click();
  await saveDialog.locator('output', { hasText: '该收藏已存在' }).waitFor();
  await saveDialog.getByRole('button', { name: '取消', exact: true }).click();
  await saveDialog.waitFor({ state: 'detached' });

  await favoriteButton.click();
  await saveDialog.waitFor();
  await saveDialog.getByLabel('收藏名称').fill('全局收藏');
  await saveDialog.getByRole('radio', { name: /全局收藏/ }).check();
  await saveDialog.getByRole('button', { name: '保存收藏', exact: true }).click();
  await saveDialog.waitFor({ state: 'detached' });

  const received = page.locator('article').filter({ has: page.locator('.rx') }).first();
  const receivedTopic = await received.locator('.payload strong').getAttribute('title');
  if (!(await received.locator('.detail').count())) {
    await received.locator('.entry').click();
  }
  await received.locator('.detail').getByRole('button', { name: '收藏', exact: true }).click();
  await saveDialog.waitFor();
  assert.equal(
    await saveDialog.locator('.favorite-preview-heading code').innerText(),
    receivedTopic,
  );
  await saveDialog.getByLabel('收藏名称').fill('接收收藏');
  await saveDialog.getByRole('button', { name: '保存收藏', exact: true }).click();
  await saveDialog.waitFor({ state: 'detached' });

  await page.getByLabel('发布主题').fill('temp/other');
  await page.getByLabel('消息格式').selectOption('Text');
  await editor.press('ControlOrMeta+a');
  await page.keyboard.insertText('changed');
  await btn('快捷指令').click();
  assert.equal(await quickButtons.count(), 0);
  const addCommand = async name => {
    await quick.locator('.quick-add').click();
    await page.getByRole('menuitem', {name, exact:true}).click();
  };
  await addCommand('从收藏夹添加');
  await page.getByLabel('全选当前结果').check();
  await btn('添加').click();
  assert.equal(await quickButtons.count(), 3);
  for (const width of [390, 768, 1320]) {
    await page.setViewportSize({width, height: 780});
    assert(await quick.evaluate(el => el.scrollWidth <= el.clientWidth));
    assert((await composer.locator('.editor').boundingBox()).height > 30);
  }
  for (const name of ['测试收藏', '全局收藏']) {
    await quick.getByRole('button', {name: new RegExp(name)}).click();
    await quick.getByRole('button', {name: new RegExp(name)}).getByText('✓ 已发送').waitFor();
  }
  assert.equal(await page.getByLabel('发布主题').inputValue(), 'temp/other');
  await btn('快捷指令').click();
  const messageCount = await page.locator('.messages article').count();
  const sentCount = await page.locator('.messages article .tx').count();

  await favoritesButton.click();
  await favoritesDialog.waitFor();
  assert.equal(
    await favoritesDialog.getByRole('tab', { name: /^全部/ }).getAttribute('aria-selected'),
    'true',
  );
  assert.equal(
    await favoritesDialog.getByRole('tab', { name: /^全部/ }).locator('small').innerText(),
    '3',
  );
  assert.equal(
    await favoritesDialog.getByRole('tab', { name: /当前连接/ }).locator('small').innerText(),
    '2',
  );
  assert.equal(
    await favoritesDialog.getByRole('tab', { name: /全局/ }).locator('small').innerText(),
    '1',
  );
  assert.equal(await favoritesDialog.locator('.favorite-row').count(), 3);

  const favoriteSearch = favoritesDialog.getByLabel('搜索收藏');
  await favoriteSearch.fill('接收');
  assert.equal(await favoritesDialog.locator('.favorite-row').count(), 1);
  assert.match(await favoritesDialog.locator('.favorite-row').innerText(), /接收收藏/);
  await favoriteSearch.fill('不存在');
  assert.equal(await favoritesDialog.locator('.favorite-row').count(), 0);
  assert.equal(
    await favoritesDialog.locator('.favorite-empty').innerText(),
    '没有匹配的收藏',
  );
  await favoriteSearch.fill('');

  await favoritesDialog
    .locator('.favorite-row', { hasText: '测试收藏' })
    .locator('.favorite-main')
    .click();
  await favoritesDialog.waitFor({ state: 'detached' });
  assert.equal(await page.getByLabel('发布主题').inputValue(), 'favorite/test/topic');
  assert.equal(await page.getByLabel('消息格式').inputValue(), 'JSON');
  assert.equal(await editor.innerText(), rawFavorite);
  assert.equal(await page.locator('.messages article').count(), messageCount);
  assert.equal(await page.locator('.messages article .tx').count(), sentCount);

  await favoritesButton.click();
  await favoritesDialog.waitFor();
  await favoritesDialog.getByRole('tab', { name: /全局/ }).click();
  assert.equal(await favoritesDialog.locator('.favorite-row').count(), 1);
  await favoritesDialog
    .locator('.favorite-row', { hasText: '全局收藏' })
    .getByRole('button', { name: '移回当前连接', exact: true })
    .click();
  await favoritesDialog.locator('output', { hasText: '该收藏已存在' }).waitFor();
  assert.equal(
    await favoritesDialog.getByRole('tab', { name: /当前连接/ }).locator('small').innerText(),
    '2',
  );
  assert.equal(
    await favoritesDialog.getByRole('tab', { name: /全局/ }).locator('small').innerText(),
    '1',
  );
  await favoritesDialog.getByRole('button', { name: '关闭', exact: true }).click();
  await favoritesDialog.waitFor({ state: 'detached' });

  await btn('本地调试').click();
  await favoritesButton.click();
  await favoritesDialog.waitFor();
  assert.equal(
    await favoritesDialog.getByRole('tab', { name: /^全部/ }).getAttribute('aria-selected'),
    'true',
  );
  assert.equal(await favoritesDialog.locator('.favorite-row').count(), 1);
  await favoritesDialog.getByRole('tab', { name: /当前连接/ }).click();
  assert.equal(
    await favoritesDialog.getByRole('tab', { name: /当前连接/ }).locator('small').innerText(),
    '0',
  );
  assert.equal(await favoritesDialog.locator('.favorite-row').count(), 0);
  assert.match(await favoritesDialog.locator('.favorite-empty').innerText(), /当前连接暂无收藏/);
  await favoritesDialog.getByRole('tab', { name: /全局/ }).click();
  assert.equal(await favoritesDialog.locator('.favorite-row').count(), 1);
  await favoritesDialog.locator('.favorite-main').click();
  await favoritesDialog.waitFor({ state: 'detached' });
  assert.equal(await page.getByLabel('发布主题').inputValue(), 'favorite/test/topic');
  assert.equal(await editor.innerText(), rawFavorite);

  await favoritesButton.click();
  await favoritesDialog.waitFor();
  assert.equal(await favoritesDialog.locator('.favorite-row').count(), 1);
  await favoritesDialog.getByRole('tab', { name: /全局/ }).click();
  await favoritesDialog
    .locator('.favorite-row', { hasText: '全局收藏' })
    .getByRole('button', { name: '移回当前连接', exact: true })
    .click();
  await favoritesDialog.locator('output', { hasText: '收藏已更新' }).waitFor();
  assert.equal(
    await favoritesDialog.getByRole('tab', { name: /当前连接/ }).locator('small').innerText(),
    '1',
  );
  assert.equal(
    await favoritesDialog.getByRole('tab', { name: /全局/ }).locator('small').innerText(),
    '0',
  );
  await favoritesDialog.getByRole('tab', { name: /当前连接/ }).click();
  assert.equal(await favoritesDialog.locator('.favorite-row').count(), 1);
  await favoritesDialog.getByRole('button', { name: '关闭', exact: true }).click();
  await favoritesDialog.waitFor({ state: 'detached' });

  await btn('工厂网关').click();
  await favoritesButton.click();
  await favoritesDialog.waitFor();
  assert.equal(
    await favoritesDialog.getByRole('tab', { name: /^全部/ }).getAttribute('aria-selected'),
    'true',
  );
  assert.equal(await favoritesDialog.locator('.favorite-row').count(), 2);
  await favoritesDialog.getByRole('tab', { name: /当前连接/ }).click();
  assert.equal(
    await favoritesDialog.getByRole('tab', { name: /当前连接/ }).locator('small').innerText(),
    '2',
  );
  assert.equal(await favoritesDialog.locator('.favorite-row').count(), 2);
  const testRow = favoritesDialog.locator('.favorite-row', { hasText: '测试收藏' });
  await testRow.getByRole('button', { name: '重命名', exact: true }).click();
  const renameForm = favoritesDialog.locator('.favorite-rename');
  await renameForm.getByLabel('收藏名称').fill('重命名收藏');
  await renameForm.getByRole('button', { name: '保存', exact: true }).click();
  await favoritesDialog.locator('output', { hasText: '收藏已更新' }).waitFor();
  assert.equal(await favoritesDialog.locator('.favorite-rename').count(), 0);
  const renamedRow = favoritesDialog.locator('.favorite-row', { hasText: '重命名收藏' });
  await renamedRow.waitFor();
  await renamedRow.getByRole('button', { name: '设为全局', exact: true }).click();
  await favoritesDialog.locator('output', { hasText: '收藏已更新' }).waitFor();
  assert.equal(
    await favoritesDialog.getByRole('tab', { name: /当前连接/ }).locator('small').innerText(),
    '1',
  );
  assert.equal(
    await favoritesDialog.getByRole('tab', { name: /全局/ }).locator('small').innerText(),
    '1',
  );

  const receivedRow = favoritesDialog.locator('.favorite-row', { hasText: '接收收藏' });
  await receivedRow.getByRole('button', { name: '删除', exact: true }).click();
  await receivedRow.getByRole('button', { name: '确认删除', exact: true }).click();
  await favoritesDialog.locator('output', { hasText: '已删除收藏' }).waitFor();
  assert.equal(await favoritesDialog.locator('.favorite-row').count(), 0);
  await favoritesDialog.getByRole('tab', { name: /全局/ }).click();
  assert.equal(await favoritesDialog.locator('.favorite-row').count(), 1);
  assert.match(await favoritesDialog.locator('.favorite-row').innerText(), /重命名收藏/);
  await favoritesDialog.getByRole('button', { name: '关闭', exact: true }).click();
  await favoritesDialog.waitFor({ state: 'detached' });

  await page.reload();
  await page.locator('article').first().waitFor();
  await page.waitForTimeout(250);
  await favoritesButton.click();
  await favoritesDialog.waitFor();
  assert.equal(
    await favoritesDialog.getByRole('tab', { name: /^全部/ }).getAttribute('aria-selected'),
    'true',
  );
  assert.equal(await favoritesDialog.locator('.favorite-row').count(), 1);
  assert.equal(
    await favoritesDialog.getByRole('tab', { name: /当前连接/ }).locator('small').innerText(),
    '0',
  );
  assert.equal(
    await favoritesDialog.getByRole('tab', { name: /全局/ }).locator('small').innerText(),
    '1',
  );
  await favoritesDialog.getByRole('tab', { name: /全局/ }).click();
  assert.match(await favoritesDialog.locator('.favorite-row').innerText(), /重命名收藏/);
  await favoritesDialog.getByRole('button', { name: '关闭', exact: true }).click();
  await favoritesDialog.waitFor({ state: 'detached' });

  const subscriptions = page.locator('.subscription');
  const beforeRemove = await subscriptions.count();
  await menuAction(subscriptions.first(), '取消订阅');
  await subscriptions.nth(beforeRemove - 1).waitFor({ state: 'detached' });
  assert.equal(await subscriptions.count(), beforeRemove - 1);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await btn('连接设置').click();
  assert.equal(await page.locator('dialog').evaluate(el => getComputedStyle(el).animationName), 'none');
  await btn('取消').click();
  assert.equal(await page.locator('dialog').count(), 0);
  await btn('收起导航').click();
  assert.equal(await page.locator('aside').evaluate(el => getComputedStyle(el).visibility), 'hidden');
  await btn('展开导航').click();
  assert(await page.locator('aside').isVisible());

  await btn('更多消息操作').click();
  await btn('清空记录').click();
  await btn('确认清空').click();
  await page.getByLabel('发布主题').fill('binary/check');
  for (const [format, input] of [['Hex', '00 FF 41'], ['Base64', 'AP9B']]) {
    await page.getByLabel('消息格式').selectOption(format);
    await editor.press('ControlOrMeta+a');
    await page.keyboard.insertText(input);
    await editor.press('Control+Enter');
    const last = page.locator('article').last();
    await last.locator('.entry').click();
    assert.equal(await last.locator('pre').textContent(), '00 FF 41');
    assert.match(await last.locator('.entry').innerText(), /3 B/);
    for (const [view, expected] of [['ASCII', '..A'], ['Base64', 'AP9B'], ['Hex', '00 FF 41']]) {
      await last.getByLabel('显示格式').selectOption(view);
      assert.equal(await last.locator('pre').textContent(), expected);
    }
  }
  assert.match(await page.locator('.stats').textContent(), /发送\s*2\s*6 B/);

  async function downloadArchive(label) {
    const file = page.waitForEvent('download');
    await btn(label).click();
    return readFile(await (await file).path(), 'utf8');
  }
  await btn('历史消息').click();
  assert.equal(await page.locator('dialog[open]').count(), 0);
  await page.locator('.archive-results details').nth(1).waitFor();
  assert.equal(await page.locator('.archive-status').count(), 0);
  const binaryRows = JSON.parse(await downloadArchive('导出全部'));
  assert.equal(binaryRows.length, 2);
  assert.equal(binaryRows[0].payload, 'AP9B');
  assert.equal(binaryRows[0].encoding, 'base64');
  await page.keyboard.press('Escape');
  await page.locator('.message-archive').waitFor({state:'detached'});

  // Control completion order without requiring the native host or a broker.
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.addInitScript(() => {
    window.pending = [];
    window.mygo = {
      channel: receive => ({ receive, closes: 0, close() { this.closes++; } }),
      callWith(method, args, { signal }) {
        if (method === 'Desktop.ExportMessages') {
          window.exportSignal = signal;
          if (window.holdExport) return new Promise((_, reject) =>
            signal.addEventListener('abort', () => reject(signal.reason)));
        }
        if (method === 'Desktop.Messages' && !args[1].live) {
          window.historyQuery = args[1];
          if (args[1].topic === 'slow') return new Promise(resolve => {
            window.slowHistory = { signal, resolve };
          });
        }
        // Allow a late reply even after abort to exercise the generation guard too.
        (window.restoreSignals ??= []).push(signal);
        return this.call(method, ...args);
      },
      async call(method, ...args) {
        if (method === 'Desktop.Profiles') return sessionStorage.emptyDesktop ? [] : [{ id: 'second', name: '第二连接' }, { id: 'test', name: '延迟测试', version: '5.0', clean: false, sessionExpiry: 120, password: 'test-secret' }];
        if (method === 'Desktop.ArchiveHealth') {
          (window.healthReads ??= []).push(performance.now());
          return {
            enabled: true, queued: 9, capacity: 10, backlogged: true, committed: 42,
            writeFailed: true, failed: 7, profileFailed: args[0] === 'test' ? 3 : 0,
            lastSuccess: 1700000001000, lastErrorAt: 1700000000000,
            lastError: window.acknowledged ? '' : 'disk full',
            databaseBytes: 1048576, freeBytes: -1, ...window.healthOverride,
          };
        }
        if (method === 'Desktop.AcknowledgeArchiveError') {
          window.acknowledged = args[0];
          if (window.healthOverride) window.healthOverride.lastError = '';
          return;
        }
        if (method === 'Desktop.GetMessagePolicy') return { enabled: true, limit: 10000, days: 30 };
        if (method === 'Desktop.ClearMessages') { window.cleared = args[0]; return; }
        if (method === 'Desktop.ClearLiveMessages') { sessionStorage.liveCleared = args[0]; return; }
        if (method === 'Desktop.Ready') window.readyCalled = true;
        if (method === 'Desktop.Messages') {
          if (args[1].live && sessionStorage.slowRestore) {
            return new Promise((resolve, reject) => (window.reads ??= []).push({id:args[0], resolve, reject}));
          }
          if (args[1].live && sessionStorage.liveCleared === args[0]) return [];
          if (window.cleared) return [];
          const q = args[1];
          return Array.from({length:501}, (_, i) => ({id:501-i, timestamp:1700000000000-i, sent:false, topic:i ? 'test' : 'unique', text:'=1+2,"hi"', size:9, qos:1, retain:true}))
            .filter(m => (!q.before || m.id < q.before) && m.topic.includes(q.topic)).slice(0,q.limit);
        }
        if (method === 'Desktop.SaveProfile') { window.savedProfile = args[0]; return; }
        if (method === 'Desktop.RetryNow') { window.retryAttempt = args[1]; return; }
        if (method === 'Desktop.Connect') {
          window.connectConfig = args[2];
          window.mqttChannel = args.at(-1);
          window.emitMQTT = window.mqttChannel.receive;
          return new Promise(() => {});
        }
        if (method === 'Desktop.Publish') {
          return new Promise((resolve, reject) => window.pending.push({ resolve, reject }));
        }
        if (method === 'Desktop.ExportMessages') {
          window.archiveRequest = args;
          if (args[2].endsWith('.csv')) await new Promise(resolve => { window.finishExport = resolve; });
          return {count: args[1].topic ? 1 : 501, path: args[2]};
        }
        if (method === 'Desktop.SaveFile') {
          const [name, content] = args;
          const url = URL.createObjectURL(new Blob([content], {type: name.endsWith('.csv') ? 'text/csv;charset=utf-8' : 'application/json'}));
          const link = document.createElement('a');
          link.href = url;
          link.download = name;
          document.body.append(link);
          link.click();
          link.remove();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
          return `/tmp/${name}`;
        }
        return [];
      },
    };
  });
  await page.evaluate(() => { sessionStorage.emptyDesktop = '1'; });
  await page.reload();
  await page.getByRole('heading', {name: '欢迎使用 MQDesk'}).waitFor();
  assert.equal(await page.locator('.workspace-status').innerText(), '—');
  const chooser = page.waitForEvent('filechooser');
  await btn('导入连接').click();
  await (await chooser).setFiles([]);
  await btn('返回工作台').click();
  await btn('新建连接').click();
  await page.getByRole('dialog').waitFor();
  const newProfile = page.getByRole('dialog');
  await newProfile.getByLabel('连接名称').fill('离线配置');
  await newProfile.getByLabel('主机地址').fill('user:secret@host');
  await newProfile.getByRole('button', {name:'仅保存'}).click();
  await newProfile.getByText('请在认证字段中填写用户名和密码').waitFor();
  await newProfile.getByLabel('主机地址').fill('127.0.0.1');
  await newProfile.getByRole('button', {name:'仅保存'}).click();
  await btn('离线配置').waitFor();
  assert.equal(await page.evaluate(() => window.savedProfile.name), '离线配置');
  assert.equal(await page.evaluate(() => window.connectConfig), undefined);
  await btn('连接').waitFor();
  await page.evaluate(() => { delete sessionStorage.emptyDesktop; sessionStorage.slowRestore = '1'; });
  await page.reload();
  await page.waitForFunction(() => window.readyCalled && window.reads?.length);
  const readIds = () => page.evaluate(() => window.reads.map(r => r.id));
  assert.deepEqual(await readIds(), ['second']);
  await btn('延迟测试').click();
  await btn('第二连接').click();
  assert.deepEqual(await readIds(), ['second', 'test', 'second']);
  const aborted = () => page.evaluate(() => window.restoreSignals.map(signal => signal.aborted));
  assert.deepEqual(await aborted(), [true, true, false]);
  await page.evaluate(() => {
    window.row = {id:1, timestamp:1700000000000, topic:'same', text:'same', sent:false, qos:1};
    window.reads[0].resolve([window.row]);
    window.reads[1].resolve([window.row]);
    window.reads[2].reject(new Error('slow read failed'));
  });
  await btn('重试恢复消息').waitFor();
  assert.equal(await page.locator('.messages').getAttribute('data-message-count'), '0');
  await btn('重试恢复消息').click();
  await btn('连接').click();
  await page.waitForFunction(() => window.emitMQTT);
  await page.evaluate(() => {
    window.emitMQTT({state:'online'});
    window.emitMQTT({message:{...window.row, id:'live', stamp:'12:01'}});
  });
  await page.locator('.messages[data-message-count="1"]').waitFor();
  await page.evaluate(() => window.reads[3].resolve([window.row]));
  await page.locator('.messages[data-message-count="2"]').waitFor();
  await btn('延迟测试').click();
  await btn('更多消息操作').click();
  await btn('清空记录').click();
  await btn('确认清空').click();
  await page.waitForFunction(() => sessionStorage.liveCleared === 'test');
  assert.deepEqual(await aborted(), [true, true, false, false, true]);
  await page.evaluate(() => window.reads[4].resolve([window.row]));
  await btn('第二连接').click();
  await page.locator('.messages[data-message-count="2"]').waitFor();
  await btn('暂停滚动').click();
  const pausedRow = page.locator('article[data-message-id="live"] .entry');
  async function comparePausedRow() {
    await pausedRow.press('Shift+F10');
    await page.getByRole('menuitem', {name:'与上一条对比'}).click();
    await page.locator('.compare-pair pre').first().waitFor();
    assert.equal(await page.locator('.compare-pair pre').first().textContent(), 'same');
  }
  await comparePausedRow();
  await page.evaluate(() => {
    for (let i = 0; i < 500; i++) {
      window.emitMQTT({message:{...window.row, id:`new-${i}`, timestamp:window.row.timestamp + i + 1}});
    }
  });
  await page.locator('.new-messages').filter({hasText:'500'}).waitFor();
  assert.equal(await page.locator('.compare-pair pre').first().textContent(), 'same');
  await page.getByRole('tab', {name:'正文', exact:true}).click();
  await page.getByText('已从实时缓存淘汰，显示快照').waitFor();
  await btn('关闭对比').click();
  await comparePausedRow();
  await btn('关闭对比').click();
  await btn('延迟测试').click();
  assert.equal(await page.locator('.messages').getAttribute('data-message-count'), '0');
  assert.deepEqual(await readIds(), ['second','test','second','second','test']);
  // Delete the selected connection while its archive read is still in flight.
  await page.reload();
  await page.waitForFunction(() => window.readyCalled && window.reads?.length);
  await btn('连接设置').click();
  await btn('删除连接').click();
  await btn('确认删除').click();
  await btn('第二连接').waitFor({state:'detached'});
  await page.waitForFunction(() => window.reads.length === 2);
  assert.deepEqual(await readIds(), ['second', 'test']);
  assert.deepEqual(await aborted(), [true, false]);
  await page.evaluate(() => {
    const row = {id:1, timestamp:1700000000000, topic:'deleted', text:'stale', sent:false, qos:1};
    window.reads[0].resolve([row]);
    window.reads[1].resolve([{...row, topic:'survivor', text:'current'}]);
  });
  await page.locator('.messages[data-message-count="1"] article', {hasText:'current'}).waitFor();
  assert.equal(await btn('第二连接').count(), 0);
  await page.evaluate(() => { delete sessionStorage.slowRestore; delete sessionStorage.liveCleared; });
  await page.reload();
  await btn('延迟测试').click();
  assert.equal(await btn('工厂网关').count(), 0);
  assert.equal(await btn('模拟推送').count(), 0);
  await page.locator('.messages[data-message-count="500"]').waitFor();
  const encoding = page.getByLabel('接收消息默认编码');
  assert.equal(await encoding.inputValue(), 'Text');
  await encoding.selectOption('Hex');
  await page.locator('.messages p').filter({hasText:'3D 31 2B'}).first().waitFor();
  await btn('更多消息操作').click();
  await btn('清空记录').click();
  await btn('确认清空').click();
  await page.locator('.messages[data-message-count="0"]').waitFor();
  await page.reload();
  await btn('延迟测试').click();
  assert.equal(await encoding.inputValue(), 'Hex');
  assert.equal(await page.locator('.messages').getAttribute('data-message-count'), '0');
  await btn('连接').click();
  await page.locator('.name i.connecting').waitFor();
  const config = await page.evaluate(() => window.connectConfig);
  assert.equal(config.version, '5.0');
  assert.equal(config.cleanSession, false);
  assert.equal(config.sessionExpiry, 120);
  await page.evaluate(() => {
    window.emitMQTT({ state: 'connecting' });
    window.emitMQTT({ state: 'retrying', attempt: 1, retryAt: Date.now() + 5000,
      detail: `连接失败: MQTT CONNACK 0x86: 认证失败 ${window.connectConfig.password} ?token=hidden` });
  });
  const failure = page.locator('.failure-summary');
  await failure.locator('summary').click();
  assert.match(await failure.innerText(), /认证失败 · MQTT 5.0 CONNACK 0x86/);
  assert(!(await failure.innerText()).includes(config.password));
  assert(!(await failure.innerText()).includes('hidden'));
  const failureViewport = page.viewportSize();
  await page.locator('aside button[title="设置"]').click();
  await page.getByLabel('显示底部状态栏').uncheck();
  await btn('返回工作台').click();
  await page.setViewportSize({width:390, height:780});
  await page.locator('.connection .archive-status [data-state="failed"]').waitFor();
  assert(await page.locator('.connection').evaluate(header => {
    const name = header.querySelector('h1');
    const original = name.textContent;
    name.textContent = 'Long connection name '.repeat(10);
    const items = ['h1', '.name b', '.archive-status button', '.failure-toggle', '.stats-trigger']
      .map(selector => header.querySelector(selector).getBoundingClientRect());
    name.textContent = original;
    return items.every((item, i) => item.width > 0 && (!i || item.left >= items[i - 1].right));
  }));
  await page.setViewportSize(failureViewport);
  await page.locator('aside button[title="设置"]').click();
  await page.getByLabel('显示底部状态栏').check();
  await btn('返回工作台').click();
  await btn('立即重试').click();
  assert.equal(await page.evaluate(() => window.retryAttempt), 1);
  await page.evaluate(() => {
    window.emitMQTT({ state: 'connecting' });
    window.emitMQTT({ state: 'online', elapsedMs: 31, sessionPresent: true, subscriptionCount: 2 });
    window.emitMQTT({ publishError: '定时发布失败 sensor/up' });
  });
  await failure.waitFor({state:'detached'});
  const publish = page.locator('.publish .primary');
  await page.getByLabel('发布主题').fill('test');
  await publish.click();
  await publish.getByText('发送中').waitFor();
  assert.equal(await publish.locator('svg').evaluate(el => getComputedStyle(el).animationName), 'spin');
  await publish.click();
  await page.evaluate(() => {
    window.pending[1].resolve({ id: 'msg', stamp: '12:00', topic: 'test', text: 'ok', sent: true, qos: 0 });
  });
  await publish.getByText('已发送').waitFor();
  await page.evaluate(() => window.pending[0].reject('延迟失败'));
  await page.getByText('延迟测试：延迟失败').waitFor();
  assert.equal(await publish.locator('span').innerText(), '已发送');
  await publish.getByText('发送', { exact: true }).waitFor();
  await page.evaluate(() => window.emitMQTT({ state: 'offline', detail: '连接失败' }));
  await page.locator('.name i.failed').waitFor();
  await btn('连接日志').click();
  const events = page.locator('.event-list');
  const text = await events.innerText();
  assert.match(text, /第 1 次自动重连/);
  assert.match(text, /CONNACK 0x00 · 31 ms · 已恢复会话 · 有效订阅 2 个/);
  assert.match(text, /定时发布失败 sensor\/up/);
  assert.match(text, /延迟失败/);
  assert.match(text, /CONNACK 0x86: 认证失败 \*\*\*/);
  assert(!text.includes(config.password));
  await page.getByLabel('日志级别').selectOption('警告');
  assert.equal(await events.locator('.event-row').count(), 1);
  await page.getByLabel('日志级别').selectOption('错误');
  await page.getByLabel('搜索日志').fill('认证');
  await page.evaluate(() => { navigator.clipboard.writeText = async text => { window.logCopy = text; }; });
  await btn('复制筛选结果').click();
  const copied = await page.evaluate(() => window.logCopy);
  assert.match(copied, /错误  认证失败 · MQTT 5.0 .*认证失败 \*\*\*/);
  assert(!copied.includes(config.password) && !copied.includes('hidden'));
  assert(!copied.includes('延迟失败'));
  await btn('复制单条日志').click();
  assert.equal(await page.evaluate(() => window.logCopy), copied);
  await btn('第二连接').click();
  await page.locator('.messages').waitFor();
  await btn('连接日志').click();
  await events.getByText('暂无连接日志').waitFor();
  await btn('延迟测试').click();
  await btn('复制全部日志').click();
  assert.match(await page.evaluate(() => window.logCopy), /延迟失败/);
  await btn('清空连接日志').click();
  await events.getByText('暂无连接日志').waitFor();
  await btn('消息记录').click();
  assert.equal(await page.locator('.messages article').count(), 1);

  await btn('连接').click();
  await page.locator('.name i.connecting').waitFor();
  await btn('暂停滚动').click();
  if (await btn('右侧详情').count()) await btn('右侧详情').click();
  assert((await page.locator('.messages').boundingBox()).height >= 76);
  await page.locator('.messages article .entry').click();
  const evictedBody = await page.locator('.side-detail .payload-code .cm-content').textContent();
  await page.evaluate(() => {
    window.emitMQTT({ state: 'online' });
    for (let i = 0; i < 501; i++) {
      window.emitMQTT({ message: { id: `binary-${i}`, stamp: '12:01', topic: 'rx',
        text: '', binary: 'AP9B', size: 3, sent: false, qos: 0 } });
    }
  });
  await btn('501 条新消息').waitFor();
  assert.equal(await page.locator('.messages').getAttribute('data-message-count'), '1');
  assert.match(await page.locator('.stats').textContent(), /接收\s*501\s*1\.5 KiB\s*发送\s*1\s*2 B/);
  await page.getByText('已从实时缓存淘汰，显示快照').waitFor();
  assert.equal(await page.locator('.side-detail .payload-code .cm-content').textContent(), evictedBody);
  await btn('关闭详情').click();
  await btn('501 条新消息').click();
  await page.locator('.messages[data-message-count="500"]').waitFor();
  await btn('历史消息').click();
  const range = page.getByLabel('时间范围', {exact:true});
  await range.selectOption('5m');
  await page.waitForFunction(() => window.historyQuery?.to - window.historyQuery?.from === 300000);
  const snapshot = await page.evaluate(() => window.historyQuery.to);
  await page.getByText('已加载 50 条', {exact:false}).first().waitFor();
  await btn('下一页').click();
  await page.getByText('第 2 页', {exact:true}).waitFor();
  await page.waitForFunction(() => window.historyQuery.before === 452);
  assert.equal(await page.evaluate(() => window.historyQuery.to), snapshot);
  await btn('导出筛选结果').click();
  await page.waitForFunction(end => window.archiveRequest?.[1].to === end, snapshot);
  assert.equal(await page.evaluate(() => window.archiveRequest[1].before), 0);
  await page.locator('.archive-pages button').first().click();
  await page.waitForFunction(end => window.historyQuery.to > end, snapshot);
  for (const [preset, hours] of [['1h', 1], ['24h', 24]]) {
    await range.selectOption(preset);
    await page.waitForFunction(h => window.historyQuery.to - window.historyQuery.from === h * 3600000, hours);
  }
  const unchangedEnd = await page.evaluate(() => window.historyQuery.to);
  await page.locator('.archive-range .dt-clear').first().click();
  assert.equal(await range.inputValue(), 'custom');
  await page.waitForFunction(() => !window.historyQuery.from && window.historyQuery.to > 0);
  assert.equal(await page.evaluate(() => window.historyQuery.to), unchangedEnd);
  await range.selectOption('today');
  await page.waitForFunction(() => window.historyQuery.from === new Date(window.historyQuery.to).setHours(0,0,0,0));
  await range.selectOption('all');
  await page.waitForFunction(() => !window.historyQuery.to && !window.historyQuery.from);
  const searchHistory = page.locator('[data-archive-search]');
  await searchHistory.fill('slow');
  await page.waitForFunction(() => window.slowHistory);
  await btn('取消搜索').click();
  assert.ok(await page.evaluate(() => window.slowHistory.signal.aborted));
  await page.evaluate(() => { window.slowHistory.resolve([]); window.slowHistory = null; });
  await btn('刷新').click();
  await page.waitForFunction(() => window.slowHistory);
  await searchHistory.fill('unique');
  await page.locator('.archive-results code').filter({hasText:'unique'}).waitFor();
  assert.ok(await page.evaluate(() => window.slowHistory.signal.aborted));
  await page.evaluate(() => window.slowHistory.resolve([]));
  await page.evaluate(() => { window.slowHistory = null; });
  await searchHistory.fill('slow');
  await page.waitForFunction(() => window.slowHistory);
  await btn('消息记录').click();
  await page.waitForFunction(() => window.slowHistory.signal.aborted);
  await page.evaluate(() => window.slowHistory.resolve([]));
  await btn('历史消息').click();
  await btn('主题筛选和内容排除').click();
  await page.getByPlaceholder('精确主题').fill('unique');
  await page.getByPlaceholder('排除主题（每行一个）').fill('A\nB');
  await page.waitForFunction(() => window.historyQuery.exactTopic === 'unique' && window.historyQuery.excludedTopics.join() === 'A,B');
  await page.evaluate(() => { window.holdExport = true; });
  await btn('导出筛选结果').click();
  await searchHistory.fill('unique');
  await page.waitForFunction(() => window.historyQuery.topic === 'unique' && window.historyQuery.exactTopic === 'unique');
  assert.equal(await page.evaluate(() => window.exportSignal.aborted), false);
  await btn('取消导出').click();
  assert.ok(await page.evaluate(() => window.exportSignal.aborted));
  await page.evaluate(() => { window.holdExport = false; window.archiveRequest = null; });
  await page.locator('.archive-header').getByRole('button',{name:'重置'}).click();
  await btn('导出全部').click();
  await page.waitForFunction(() => window.archiveRequest?.[2].endsWith('.json'));
  assert.equal(await page.evaluate(() => window.archiveRequest[1].topic), '');
  await page.getByPlaceholder('搜索主题或消息').fill('unique');
  await page.locator('.archive-results code').filter({hasText:'unique'}).waitFor();
  await page.getByLabel('导出格式').selectOption('csv');
  await btn('导出筛选结果').click();
  await page.waitForFunction(() => window.archiveRequest?.[2].endsWith('.csv'));
  assert.equal(await page.evaluate(() => window.archiveRequest[1].topic), 'unique');
  await btn('归档写入失败').waitFor();
  assert.match(await page.locator('.archive-size').innerText(), /1\.0 MiB/);
  assert.equal(await page.locator('.broker-version').innerText(), 'MQTT 5.0');
  const originalViewport = page.viewportSize();
  for (const width of [850, 700, 520, 390]) {
    await page.setViewportSize({width, height:780});
    assert.equal(await page.locator('.archive-size').isVisible(), false);
    assert.equal(await page.locator('.connection-rates').isVisible(), width > 700);
    assert.equal(await page.locator('.connection-count').isVisible(), width > 520);
    assert(await btn('归档写入失败').isVisible());
  }
  await page.setViewportSize(originalViewport);
  await page.locator('aside button[title="设置"]').click();
  await page.getByLabel('显示底部状态栏').uncheck();
  await btn('返回工作台').click();
  await page.locator('.connection .archive-status [data-state="failed"]').waitFor();
  await btn('归档写入失败').click();
  const health = page.locator('dialog.archive-health');
  await health.getByText('disk full').waitFor();
  assert.deepEqual(await health.locator('dd').allTextContents().then(values => values.slice(0, 6)),
    ['9 / 10', '42', '7', '3', '1.0 MiB', '未知']);
  await btn('确认全局错误（保留计数）').click();
  await health.getByText('disk full').waitFor({state:'detached'});
  assert.equal(await page.evaluate(() => window.acknowledged), 7);
  assert.equal(await health.getByRole('status').textContent(), '归档写入失败');
  await health.getByText('错误已确认，等待下一次成功写入。').waitFor();
  await page.evaluate(() => {
    window.healthOverride = { failed: 8, profileFailed: 4, lastError: 'read only', lastErrorAt: 1700000002000 };
  });
  await health.getByText('read only').waitFor();
  assert.equal(await health.locator('dd').nth(3).textContent(), '4');
  await page.evaluate(() => {
    Object.assign(window.healthOverride, { writeFailed: false, committed: 43, lastSuccess: 1700000003000 });
  });
  await health.getByText('写入已恢复，请确认上次错误。').waitFor();
  await btn('确认全局错误（保留计数）').click();
  await health.getByRole('status').filter({hasText:'归档积压'}).waitFor();
  assert.equal(await page.evaluate(() => window.acknowledged), 8);
  await page.evaluate(() => { window.healthOverride.backlogged = false; });
  await health.getByText('归档正常').waitFor();
  assert.equal(await health.locator('dd').nth(2).textContent(), '8');
  // B5: Focus mode hides the status bar while keeping archive failures visible beside connection status.
  await page.evaluate(() => {
    Object.assign(window.healthOverride, { enabled: true, writeFailed: true, backlogged: false });
  });
  await health.getByRole('status').filter({ hasText: '归档写入失败' }).waitFor();
  await page.keyboard.press('Escape');
  await page.locator('dialog[open]').waitFor({ state: 'detached' });
  await page.keyboard.press(`${process.platform === 'darwin' ? 'Meta' : 'Control'}+Shift+M`);
  await page.locator('.shell.focus-mode').waitFor();
  assert.equal(await page.locator('.workspace-status').count(), 0);
  await page.locator('.connection .archive-status [data-state="failed"]').waitFor();
  await page.keyboard.press('Escape');
  await page.locator('.shell.focus-mode').waitFor({ state: 'detached' });
  await page.evaluate(() => { window.healthOverride.enabled = false; });
  await page.locator('.connection .archive-status [data-state="off"]').waitFor({ state: 'attached' });
  await page.locator('.connection .archive-status button').evaluate(el => el.click());
  await health.waitFor();
  await health.getByText('归档已关闭').waitFor();
  assert.ok(await page.evaluate(() => window.healthReads.every((at, i, reads) => !i || at - reads[i-1] >= 999)));
  await health.getByRole('button', {name:'清空归档'}).click();
  await health.getByRole('alert').filter({hasText:'归档操作进行中，请稍后重试。'}).waitFor();
  assert.equal(await page.evaluate(() => window.cleared), undefined);
  await page.evaluate(() => window.finishExport());
  await page.locator('#clear-archive:enabled').waitFor();
  await health.getByRole('button', {name:'清空归档'}).click();
  await page.getByText(/确定永久删除「延迟测试」的全部归档消息/).waitFor();
  assert.equal(await page.evaluate(() => window.cleared), undefined);
  await page.keyboard.press('Escape');
  await page.locator('dialog[open]').waitFor({state:'detached'});
  await btn('清空归档').click();
  await btn('确认清空').click();
  await page.getByText('暂无匹配消息').waitFor();
  assert.equal(await page.evaluate(() => window.cleared), 'test');
  const testNav = page.locator('.nav').filter({ hasText: '延迟测试' });
  const unreadBadge = testNav.locator('.unread-nav-badge');
  assert.equal(await unreadBadge.count(), 0);
  await btn('第二连接').click();
  await page.evaluate(() => {
    window.emitMQTT({ message: { id: 'bg-tx', stamp: '12:02', topic: 'tx', text: 'out', sent: true, qos: 0 } });
  });
  assert.equal(await unreadBadge.count(), 0);
  await page.evaluate(() => {
    window.emitMQTT({ message: { id: 'bg-rx-1', stamp: '12:02', topic: 'rx', text: 'in', sent: false, qos: 0 } });
  });
  await unreadBadge.filter({ hasText: /^1$/ }).waitFor();
  assert.equal(await unreadBadge.getAttribute('title'), '1 条未读消息');
  await page.evaluate(() => {
    for (let i = 0; i < 998; i++) {
      window.emitMQTT({ message: { id: `bg-rx-${i + 2}`, stamp: '12:02', topic: 'rx', text: 'in', sent: false, qos: 0 } });
    }
  });
  await unreadBadge.filter({ hasText: /^999$/ }).waitFor();
  await page.evaluate(() => {
    window.emitMQTT({ message: { id: 'bg-rx-1000', stamp: '12:02', topic: 'rx', text: 'in', sent: false, qos: 0 } });
  });
  await unreadBadge.filter({ hasText: /^999\+$/ }).waitFor();
  assert.equal(await unreadBadge.getAttribute('title'), '999+ 条未读消息');
  await testNav.click();
  assert.equal(await unreadBadge.count(), 0);
  await btn('第二连接').click();
  assert.equal(await unreadBadge.count(), 0);
  // Keep both channel callbacks to exercise concurrent sessions and late events.
  await page.evaluate(() => { window.firstChannel = window.emitMQTT; });
  await btn('连接').click();
  await page.waitForFunction(() => window.emitMQTT !== window.firstChannel);
  await page.evaluate(() => window.emitMQTT({ state: 'online' }));
  await page.locator('.name i.green').waitFor();
  await btn('消息记录').click();
  await btn('更多消息操作').click();
  await btn('清空记录').click();
  await btn('确认清空').click();
  const liveCount = n => page.locator(`.messages[data-message-count="${n}"]`).waitFor();
  await liveCount(0);
  await btn('暂停滚动').click();
  await page.evaluate(() => {
    const packet = { stamp: '12:03', topic: 'same', text: 'ok', qos: 0 };
    window.firstChannel({ message: { ...packet, id: 'background', sent: false } });
    window.emitMQTT({ message: { ...packet, id: 'scheduled', sent: true } });
    window.emitMQTT({ message: { ...packet, id: 'echo', sent: false } });
  });
  await unreadBadge.filter({ hasText: /^1$/ }).waitFor();
  await liveCount(0);
  await btn('2 条新消息').click();
  await liveCount(2);
  assert.match(await page.locator('.stats').textContent(), /接收\s*1\s*2 B\s*发送\s*1\s*2 B/);
  await testNav.click();
  await btn('消息记录').click();
  await liveCount(500);
  await btn('第二连接').click();
  await liveCount(2);
  await page.evaluate(() => { window.oldSession = window.mqttChannel; });
  await btn('断开').click();
  assert.equal(await page.evaluate(() => window.oldSession.closes), 1);
  await page.evaluate(() => { window.closedChannel = window.emitMQTT; });
  await btn('连接').click();
  await page.waitForFunction(() => window.emitMQTT !== window.closedChannel);
  await page.evaluate(() => {
    window.emitMQTT({ state: 'online' });
    const message = { stamp: '12:04', topic: 'rx', text: 'ok', sent: false, qos: 0 };
    window.closedChannel({ message: { ...message, id: 'stale' } });
    window.emitMQTT({ message: { ...message, id: 'fresh' } });
  });
  await liveCount(3);
  assert.deepEqual(await page.evaluate(() => [window.oldSession.closes, window.mqttChannel.closes]), [1, 0]);
  assert.match(await page.locator('.stats').textContent(), /接收\s*2\s*4 B\s*发送\s*1\s*2 B/);

  // Pending counts survive switching, including regex matches received offscreen.
  const pendingSearch = page.getByPlaceholder('搜索主题或消息');
  const emitPending = (id, topic) => page.evaluate(({ id, topic }) => {
    window.emitMQTT({ message: { id, topic, text: 'ok', stamp: '12:05', sent: false, qos: 0 } });
  }, { id, topic });
  for (const regex of [false, true]) {
    if (regex) await btn('正则表达式').click();
    await pendingSearch.fill(regex ? '^pending/\\d+$' : 'pending/');
    await btn('暂停滚动').click();
    await emitPending(`active-${regex}`, 'pending/1');
    await btn('1 条新消息').waitFor();
    await testNav.click();
    await emitPending(`match-${regex}`, 'pending/2');
    await emitPending(`miss-${regex}`, regex ? 'pending/no' : 'other');
    await page.locator('.nav').filter({ hasText: '第二连接' })
      .locator('.unread-nav-badge').filter({ hasText: /^2$/ }).waitFor();
    await btn('第二连接').click();
    await btn('2 条新消息').waitFor();
    await pendingSearch.fill('other');
    await btn('2 条新消息').waitFor({ state: 'detached' });
    await btn('恢复跟随').click();
    await pendingSearch.fill('');
    if (regex) await btn('正则表达式').click();
  }

  // B4: Background eviction of anchored message jumps to nearest available row with notice.
  await testNav.click();
  await liveCount(500);
  const testList = page.locator('.messages');
  await page.waitForFunction(() => {
    const el = document.querySelector('.messages');
    return el.scrollTop > 0 && el.scrollHeight - el.clientHeight - el.scrollTop < 2;
  });
  // Let the virtualizer and the initial ResizeObserver callback finish following.
  await testList.evaluate(async el => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    el.scrollTop = 0;
  });
  await btn('恢复跟随').waitFor();
  await btn('第二连接').click();
  await page.evaluate(() => {
    const batch = [];
    for (let i = 0; i < 600; i++) {
      batch.push({
        id: `evict-${i}`,
        stamp: '12:05',
        topic: 'evict/topic',
        text: `payload-${i}`,
        sent: false,
        qos: 0,
        timestamp: 2_000_000 + i,
      });
    }
    for (const message of batch) window.firstChannel({ message });
  });
  await page.waitForTimeout(150);
  await testNav.click();
  await page.getByText('原定位消息已淘汰，已定位到最近可用消息').waitFor();
  assert.equal(await btn('恢复跟随').isVisible(), true);

  // B4: Per-connection workspace state round-trip, restart persistence, resize clamp, corrupt fallback & delete cleanup.
  const b4 = await browser.newPage({ viewport: { width: 1520, height: 870 } });
  b4.setDefaultTimeout(6000);
  const b4Errors = [];
  b4.on('pageerror', err => b4Errors.push(err.message));
  b4.on('console', msg => { if (msg.type() === 'error') b4Errors.push(msg.text()); });
  await b4.goto(new URL('./dist/index.html', import.meta.url).href);
  const b4Btn = name => b4.getByRole('button', { name, exact: true });
  const b4List = b4.locator('.messages');
  const b4Search = b4.getByPlaceholder('搜索主题或消息');
  const b4Encoding = b4.getByRole('combobox', { name: '接收消息默认编码' });
  const b4Detail = b4.locator('.side-detail');

  // Connection A (demo-0): pause, switch format, open compare then put it in background via Properties, resize detail & publish, scroll to middle row.
  await b4Btn('暂停滚动').click();
  await b4Encoding.selectOption('Hex');
  await b4.locator('.messages article .entry').last().press('Shift+F10');
  await b4.getByRole('menuitem', { name: '与上一条对比' }).click();
  await b4Detail.getByRole('tab', { name: '对比', exact: true }).waitFor();
  await b4Detail.getByRole('tab', { name: '属性', exact: true }).click();
  // Resize detail divider wider by 80px.
  const divider = b4.locator('.detail-divider');
  const divBox = await divider.boundingBox();
  await b4.mouse.move(divBox.x + divBox.width / 2, divBox.y + divBox.height / 2);
  await b4.mouse.down();
  await b4.mouse.move(divBox.x + divBox.width / 2 - 80, divBox.y + divBox.height / 2, { steps: 5 });
  await b4.mouse.up();
  const detailWidthA = Math.round((await b4Detail.boundingBox()).width);
  assert(detailWidthA >= 440, `expected detailWidthA >= 440, got ${detailWidthA}`);
  // Resize publish panel taller.
  const pubSplitter = b4.locator('.panel-splitter');
  const pubBox = await pubSplitter.boundingBox();
  const initialPubHeight = Math.round((await b4.locator('.publish').boundingBox()).height);
  await b4.mouse.move(pubBox.x + pubBox.width / 2, pubBox.y + pubBox.height / 2);
  await b4.mouse.down();
  await b4.mouse.move(pubBox.x + pubBox.width / 2, pubBox.y + pubBox.height / 2 - 48, { steps: 5 });
  await b4.mouse.up();
  const pubHeightA = Math.round((await b4.locator('.publish').boundingBox()).height);
  assert(Math.abs(pubHeightA - initialPubHeight - 48) < 4);
  const midTargetScroll = await b4List.evaluate(el => {
    el.scrollTop = Math.round((el.scrollHeight - el.clientHeight) / 2);
    return el.scrollTop;
  });
  await b4List.dispatchEvent('scroll');

  // Switch to Connection B (demo-1): stays following, independent format/search/layout, no leaked selection or compare tab.
  await b4.locator('.nav').filter({ hasText: '本地调试' }).click();
  await b4Btn('暂停滚动').waitFor();
  assert.equal(await b4Encoding.inputValue(), 'Text');
  assert.equal(await b4Search.inputValue(), '');
  assert.equal(await b4Detail.getByRole('tab', { name: '对比', exact: true }).count(), 0);
  await b4Detail.getByText('选择一条消息查看详情').waitFor();
  await b4Encoding.selectOption('GBK');
  await b4Btn('折叠发送区').click();
  await b4.locator('main[data-publish="folded"]').waitFor();
  const detailWidthB = Math.round((await b4Detail.boundingBox()).width);
  assert(detailWidthB < detailWidthA - 40, `expected B width (${detailWidthB}) < A width (${detailWidthA})`);

  // Switch back to Connection A: pause, scroll position, format, compare tab (kept in background), Properties, width & publish height all restored.
  await b4.locator('.nav').filter({ hasText: '工厂网关' }).click();
  await b4Btn('恢复跟随').waitFor();
  assert.equal(await b4Encoding.inputValue(), 'Hex');
  assert.equal(await b4.locator('main[data-publish="normal"]').count(), 1);
  assert(Math.abs((await b4Detail.boundingBox()).width - detailWidthA) < 3);
  assert(Math.abs((await b4.locator('.publish').boundingBox()).height - pubHeightA) < 3);
  await b4Detail.getByRole('tab', { name: '对比', exact: true }).waitFor();
  assert.equal(await b4Detail.getByRole('tab', { name: '属性', exact: true }).getAttribute('aria-selected'), 'true');
  const restoredScrollA = await b4List.evaluate(el => el.scrollTop);
  assert(Math.abs(restoredScrollA - midTargetScroll) < 8, `expected scroll ~${midTargetScroll}, got ${restoredScrollA}`);

  // Search text round-trip stays isolated per connection and resets on restart.
  await b4Search.fill('telemetry');
  await b4.locator('.nav').filter({ hasText: '本地调试' }).click();
  assert.equal(await b4Search.inputValue(), '');
  await b4.locator('.nav').filter({ hasText: '工厂网关' }).click();
  assert.equal(await b4Search.inputValue(), 'telemetry');

  // Narrow viewport clamps detail width without losing preferred width after expanding back.
  await b4.setViewportSize({ width: 820, height: 560 });
  await b4.waitForTimeout(100);
  assert(await b4Detail.evaluate(el => el.classList.contains('overlay')));
  await b4.setViewportSize({ width: 1520, height: 870 });
  await b4.waitForTimeout(100);
  assert(Math.abs((await b4Detail.boundingBox()).width - detailWidthA) < 3);

  // Restart (reload): persisted prefs (format, width, tab, publish height/fold) survive; runtime state (search, pause, selection, compare) resets.
  await b4.reload();
  await b4Btn('暂停滚动').waitFor();
  assert.equal(await b4Encoding.inputValue(), 'Hex');
  assert.equal(await b4Search.inputValue(), '');
  assert.equal(await b4Detail.getByRole('tab', { name: '对比', exact: true }).count(), 0);
  assert(Math.abs((await b4Detail.boundingBox()).width - detailWidthA) < 3);
  assert(Math.abs((await b4.locator('.publish').boundingBox()).height - pubHeightA) < 3);
  await b4.locator('.messages article .entry').first().click();
  assert.equal(await b4Detail.getByRole('tab', { name: '属性', exact: true }).getAttribute('aria-selected'), 'true');
  // B keeps GBK and folded publish panel across restart.
  await b4.locator('.nav').filter({ hasText: '本地调试' }).click();
  assert.equal(await b4Encoding.inputValue(), 'GBK');
  await b4.locator('main[data-publish="folded"]').waitFor();

  // Corrupt localStorage entries fall back per-item without blocking startup.
  await b4.evaluate(() => {
    localStorage.setItem('mqdesk.workspaceState.demo-0', '{broken-json');
    localStorage.setItem('mqdesk.workspaceState.demo-1', JSON.stringify({
      version: 1,
      detailWidth: 99,
      publishFolded: 'invalid',
      views: { 'live:list': { format: 'BAD' } },
    }));
  });
  await b4.reload();
  await b4Btn('暂停滚动').waitFor();
  assert.equal(await b4Encoding.inputValue(), 'Text');
  assert.equal(Math.round((await b4Detail.boundingBox()).width), 380);
  await b4.locator('.nav').filter({ hasText: '本地调试' }).click();
  assert.equal(await b4Encoding.inputValue(), 'Text');
  assert.equal(Math.round((await b4Detail.boundingBox()).width), 380);

  // Deleting a connection cleans up its persisted workspaceState entry.
  await b4Btn('新建').click();
  await b4Btn('新建连接').click();
  await b4.getByLabel('连接名称').fill('临时连接');
  await b4.getByLabel('主机地址').fill('127.0.0.1');
  await b4Btn('模拟连接').click();
  await b4Encoding.selectOption('Base64');
  const createdStateKey = await b4.evaluate(() =>
    Object.keys(localStorage).find(k => k.startsWith('mqdesk.workspaceState.') && !k.endsWith('demo-0') && !k.endsWith('demo-1'))
  );
  assert.ok(createdStateKey, 'expected persisted workspaceState key for new connection');
  await b4Btn('连接设置').click();
  await b4Btn('删除连接').click();
  await b4Btn('确认删除').click();
  assert.equal(await b4.evaluate(key => localStorage.getItem(key), createdStateKey), null);

  // Narrow viewport dark English smoke check.
  await b4.evaluate(() => {
    localStorage.setItem('mqdesk.language', 'en-US');
    localStorage.setItem('mqdesk.preferences', 'dark');
  });
  await b4.setViewportSize({ width: 390, height: 540 });
  await b4.reload();
  await b4.getByRole('button', { name: 'Pause scrolling' }).waitFor();
  assert.deepEqual(b4Errors, []);
  await b4.close();

  // B5: Focus mode entry (menu, palette > command, shortcut), Esc layering, layout/anchor/focus restore,
  // publish shortcut guard, Ctrl/Cmd+Shift+F JSON formatting, IME guard, cross-connection isolation, narrow dark English.
  const b5 = await browser.newPage({ viewport: { width: 1520, height: 870 } });
  b5.setDefaultTimeout(6000);
  const b5Errors = [];
  b5.on('pageerror', err => b5Errors.push(err.message));
  b5.on('console', msg => { if (msg.type() === 'error') b5Errors.push(msg.text()); });
  await b5.goto(new URL('./dist/index.html', import.meta.url).href);
  const b5Btn = name => b5.getByRole('button', { name, exact: true });
  const b5Mod = process.platform === 'darwin' ? 'Meta' : 'Control';
  const b5List = b5.locator('.messages');
  const b5Detail = b5.locator('.side-detail');
  const b5More = b5.locator('.message-panel .log > header button[popovertarget="message-actions"]');

  // Prepare custom layout on Connection A (demo-0): open compare (active), resize detail & publish, pause at middle row.
  await b5Btn('暂停滚动').click();
  await b5.locator('.messages article .entry').last().press('Shift+F10');
  await b5.getByRole('menuitem', { name: '与上一条对比' }).click();
  await b5Detail.getByRole('tab', { name: '对比', exact: true }).waitFor();
  const b5Div = await b5.locator('.detail-divider').boundingBox();
  await b5.mouse.move(b5Div.x + b5Div.width / 2, b5Div.y + b5Div.height / 2);
  await b5.mouse.down();
  await b5.mouse.move(b5Div.x + b5Div.width / 2 - 70, b5Div.y + b5Div.height / 2, { steps: 4 });
  await b5.mouse.up();
  const b5DetailWidthA = Math.round((await b5Detail.boundingBox()).width);
  const b5PubSplit = await b5.locator('.panel-splitter').boundingBox();
  const b5InitPubH = Math.round((await b5.locator('.publish').boundingBox()).height);
  await b5.mouse.move(b5PubSplit.x + b5PubSplit.width / 2, b5PubSplit.y + b5PubSplit.height / 2);
  await b5.mouse.down();
  await b5.mouse.move(b5PubSplit.x + b5PubSplit.width / 2, b5PubSplit.y + b5PubSplit.height / 2 - 42, { steps: 4 });
  await b5.mouse.up();
  const b5PubHeightA = Math.round((await b5.locator('.publish').boundingBox()).height);
  assert(Math.abs(b5PubHeightA - b5InitPubH - 42) < 4);
  const b5MidScroll = await b5List.evaluate(el => {
    el.scrollTop = Math.round((el.scrollHeight - el.clientHeight) / 2);
    return el.scrollTop;
  });
  await b5List.dispatchEvent('scroll');
  const b5PrefsBefore = await b5.evaluate(() => ({
    demo0: localStorage.getItem('mqdesk.workspaceState.demo-0'),
    demo1: localStorage.getItem('mqdesk.workspaceState.demo-1'),
    statusBar: localStorage.getItem('mqdesk.statusBar'),
  }));

  // 1) Enter focus mode from live "更多" menu; verify hidden chrome & kept elements, zero preference writes.
  await b5More.focus();
  await b5More.click();
  await b5.locator('#message-actions button', { hasText: '进入专注模式' }).click();
  await b5.locator('.shell.focus-mode').waitFor();
  assert.equal(await b5.locator('aside').isVisible(), false);
  assert.equal(await b5.locator('.publish').isVisible(), false);
  assert.equal(await b5.locator('.side-detail').count(), 0);
  assert.equal(await b5.locator('.workspace-status').count(), 0);
  assert.equal(await b5.locator('.connection h1').isVisible(), true);
  assert.equal(await b5.locator('.message-panel .log > header').isVisible(), true);
  assert.equal(await b5Btn('退出专注').isVisible(), true);
  assert.deepEqual(await b5.evaluate(() => ({
    demo0: localStorage.getItem('mqdesk.workspaceState.demo-0'),
    demo1: localStorage.getItem('mqdesk.workspaceState.demo-1'),
    statusBar: localStorage.getItem('mqdesk.statusBar'),
  })), b5PrefsBefore);

  // 2) Hidden publish shortcut (Ctrl/Cmd+Enter) must not send messages in focus mode.
  const b5CountBefore = Number(await b5List.getAttribute('data-message-count'));
  await b5.keyboard.press(`${b5Mod}+Enter`);
  await b5.waitForTimeout(80);
  assert.equal(Number(await b5List.getAttribute('data-message-count')), b5CountBefore);

  // 3) Esc closes open popover menu first, then second Esc exits focus mode.
  await b5More.click();
  await b5.locator('#message-actions:popover-open').waitFor();
  await b5.keyboard.press('Escape');
  await b5.locator('#message-actions:popover-open').waitFor({ state: 'detached' });
  assert.equal(await b5.locator('.shell.focus-mode').count(), 1);
  await b5.keyboard.press('Escape');
  await b5.locator('.shell.focus-mode').waitFor({ state: 'detached' });

  // 4) Restores panels, dimensions, compare tab, scroll anchor, and focus back to the "更多" button.
  assert.equal(await b5.locator('aside').isVisible(), true);
  assert.equal(await b5.locator('.publish').isVisible(), true);
  assert.equal(await b5.locator('.workspace-status').isVisible(), true);
  assert(Math.abs((await b5Detail.boundingBox()).width - b5DetailWidthA) < 3);
  assert(Math.abs((await b5.locator('.publish').boundingBox()).height - b5PubHeightA) < 3);
  await b5Detail.getByRole('tab', { name: '对比', exact: true }).waitFor();
  const b5RestoredScroll = await b5List.evaluate(el => el.scrollTop);
  assert(Math.abs(b5RestoredScroll - b5MidScroll) < 8, `expected scroll ~${b5MidScroll}, got ${b5RestoredScroll}`);
  await b5.waitForFunction(() => document.activeElement?.getAttribute('popovertarget') === 'message-actions');

  async function checkFocusMenu(row) {
    await row.press('Shift+F10');
    await b5.getByRole('menuitem', { name: '复制消息' }).waitFor();
    assert.equal(await b5.getByRole('menuitem', { name: /与(上一条|基准)对比/ }).count(), 0);
    await b5.keyboard.press('Escape');
    await b5.locator('.shell.focus-mode').waitFor();
  }
  await b5Btn('行内展开').waitFor();
  await b5.keyboard.press(`${b5Mod}+Shift+M`);
  const liveEntry = b5List.locator('article .entry').nth(10);
  await checkFocusMenu(liveEntry);
  await liveEntry.click();
  assert.equal(await liveEntry.getAttribute('aria-expanded'), 'true');
  await liveEntry.click();
  await b5Btn('退出专注').click();
  await b5Detail.getByRole('tab', { name: '对比', exact: true }).waitFor();

  // 5) IME composition must NOT trigger focus mode shortcut.
  await b5.evaluate((isMac) => {
    window.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'M',
      shiftKey: true,
      metaKey: isMac,
      ctrlKey: !isMac,
      isComposing: true,
      bubbles: true,
    }));
    window.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'M',
      shiftKey: true,
      metaKey: isMac,
      ctrlKey: !isMac,
      keyCode: 229,
      bubbles: true,
    }));
  }, process.platform === 'darwin');
  assert.equal(await b5.locator('.shell.focus-mode').count(), 0);

  // 6) Ctrl/Cmd+Shift+F still formats JSON in publish editor.
  const b5Editor = b5.locator('.publish .cm-content');
  await b5.getByRole('combobox', { name: '消息格式' }).selectOption('JSON');
  await b5Editor.click();
  await b5.keyboard.press(`${b5Mod}+a`);
  await b5.keyboard.type('{"a":1,"b":2}');
  await b5.keyboard.press(`${b5Mod}+Shift+F`);
  await b5.waitForFunction(() => document.querySelector('.publish .cm-content')?.textContent?.includes('\n') || document.querySelectorAll('.publish .cm-line').length >= 3);

  // 7) QuickPalette normal search stays connections/quick commands; `>` lists & runs focus mode command.
  await b5.keyboard.press(`${b5Mod}+k`);
  const b5PaletteInput = b5.locator('.palette-search-row input');
  await b5PaletteInput.waitFor();
  assert.equal(await b5.locator('.palette-group-title', { hasText: '命令' }).count(), 0);
  await b5PaletteInput.fill('>');
  await b5.locator('.palette-group-title', { hasText: '命令' }).waitFor();
  await b5.locator('.palette-item', { hasText: '切换专注模式' }).click();
  await b5.locator('.shell.focus-mode').waitFor();

  // 8) Switching connection while in focus mode must not overwrite either connection's layout.
  await b5.keyboard.press(`${b5Mod}+k`);
  await b5PaletteInput.fill('本地调试');
  await b5.locator('.palette-item', { hasText: '本地调试' }).first().click();
  await b5.locator('.connection h1', { hasText: '本地调试' }).waitFor();
  assert.equal(await b5.locator('.shell.focus-mode').count(), 1);
  // Exit focus mode on Connection B: B keeps its own layout; A's prefs remain unchanged.
  await b5Btn('退出专注').click();
  await b5.locator('.shell.focus-mode').waitFor({ state: 'detached' });
  assert.equal(await b5.evaluate(() => localStorage.getItem('mqdesk.workspaceState.demo-0')), b5PrefsBefore.demo0);
  assert.equal(await b5.evaluate(() => localStorage.getItem('mqdesk.workspaceState.demo-1')), b5PrefsBefore.demo1);

  // 9) Archive page "更多" menu enters focus mode; Esc exits focus without leaving Archive page.
  await b5.locator('.nav').filter({ hasText: '工厂网关' }).click();
  await b5Btn('历史消息').click();
  await b5Btn('行内展开').waitFor();
  const archiveList = b5.locator('.archive-results');
  const archiveRow = archiveList.locator('details').nth(8);
  await archiveRow.waitFor();
  const archiveTop = await archiveList.evaluate(el => {
    el.scrollTop = 120;
    el.dispatchEvent(new Event('scroll'));
    return el.scrollTop;
  });
  assert(archiveTop > 0);
  await b5.locator('.message-archive button[popovertarget="archive-actions"]').click();
  await b5.locator('#archive-actions button', { hasText: '进入专注模式' }).click();
  await b5.locator('.shell.focus-mode').waitFor();
  const b5Summary = archiveRow.locator('summary');
  await checkFocusMenu(b5Summary);
  await b5Summary.click();
  assert(await archiveRow.evaluate(row => row.open));
  await b5Summary.click();
  await b5.keyboard.press('Escape');
  await b5.locator('.shell.focus-mode').waitFor({ state: 'detached' });
  await b5.waitForFunction(top => Math.abs(document.querySelector('.archive-results').scrollTop - top) < 3, archiveTop);
  assert.equal(await b5.locator('.message-archive').isVisible(), true);
  assert(Math.abs((await b5Detail.boundingBox()).width - b5DetailWidthA) < 3);

  // 10) Entering focus mode from maximized publisher still reveals message panel, and restores maximized on exit.
  await b5Btn('消息记录').click();
  await b5Btn('最大化发送区').click();
  await b5.locator('main[data-publish="maximized"]').waitFor();
  await b5.keyboard.press(`${b5Mod}+Shift+M`);
  await b5.locator('.shell.focus-mode').waitFor();
  assert.equal(await b5.locator('.message-panel').isVisible(), true);
  assert.equal(await b5.locator('.publish').isVisible(), false);
  await b5.keyboard.press('Escape');
  await b5.locator('main[data-publish="maximized"]').waitFor();
  assert.equal(await b5.locator('.publish').isVisible(), true);
  await b5Btn('还原发送区').click();

  // 11) Narrow 390x540 dark English with long connection name does not overlap exit button.
  await b5.evaluate(() => {
    localStorage.setItem('mqdesk.language', 'en-US');
    localStorage.setItem('mqdesk.preferences', 'dark');
  });
  await b5.setViewportSize({ width: 390, height: 540 });
  await b5.reload();
  await b5.getByRole('button', { name: 'More message actions' }).click();
  await b5.locator('#message-actions button', { hasText: 'Enter focus mode' }).click();
  await b5.locator('.shell.focus-mode').waitFor();
  const exitBox = await b5.getByRole('button', { name: 'Exit focus', exact: true }).boundingBox();
  const titleBox = await b5.locator('.connection h1').boundingBox();
  assert(exitBox && titleBox && exitBox.x >= titleBox.x + titleBox.width - 1, 'exit button overlaps connection name');
  assert.deepEqual(b5Errors, []);
  await b5.close();

  assert.deepEqual(errors, []);
  console.log("Prototype smoke tests passed");
} finally {
  await browser.close();
}
