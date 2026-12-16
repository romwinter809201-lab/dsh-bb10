import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const htmlUrl = new URL('./deepseek-lite.html', import.meta.url).href;
const tinyPng = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4//8/AwAI/AL+XwQvGAAAAABJRU5ErkJggg==',
  'base64'
);

let browser;
before(async () => {
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
    headless: true,
  });
});
after(async () => { if (browser) await browser.close(); });

async function openPage() {
  const page = await browser.newPage({ viewport: { width: 360, height: 360 } });
  page.setDefaultTimeout(5000);
  await page.addInitScript(() => {
    window.__requests = [];
    window.__statuses = [];
    function FakeXHR() {
      this.readyState = 0;
      this.status = 0;
      this.responseText = '';
    }
    FakeXHR.prototype.open = function () {};
    FakeXHR.prototype.setRequestHeader = function () {};
    FakeXHR.prototype.send = function (body) {
      window.__requests.push(JSON.parse(body));
      const status = window.__statuses.length ? window.__statuses.shift() : 200;
      setTimeout(() => {
        this.status = status;
        this.responseText = status === 200
          ? JSON.stringify({ choices: [{ message: { role: 'assistant', content: '图片中有一只猫。' } }] })
          : JSON.stringify({ error: { message: 'Temporary failure' } });
        this.readyState = 4;
        if (this.onreadystatechange) this.onreadystatechange();
      }, 0);
    };
    window.XMLHttpRequest = FakeXHR;
  });
  await page.route(/^https?:/, route => route.abort());
  await page.goto(htmlUrl);
  await page.locator('#settingsButton').click();
  await page.locator('#key').fill('test-key');
  await page.locator('#save').click();
  return page;
}

async function selectImage(page, name = 'photo.png', buffer = tinyPng) {
  await page.locator('#photo').setInputFiles({ name, mimeType: 'image/png', buffer });
  await page.waitForFunction(() => document.querySelector('#status').textContent.includes('图片已就绪'));
}

async function waitForRequest(page, count) {
  await page.waitForFunction(n => window.__requests.length >= n, count);
  return page.evaluate(() => window.__requests);
}

test('text-only request keeps string content and current model', async () => {
  const page = await openPage();
  try {
    await page.locator('#prompt').fill('你好');
    await page.locator('#send').click();
    const requests = await waitForRequest(page, 1);
    assert.equal(requests[0].model, 'deepseek-flash');
    assert.equal(requests[0].messages.at(-1).content, '你好');
    assert.deepEqual(requests[0].tools, [{ type: 'deepseek_web_search' }]);
  } finally { await page.close(); }
});

test('image and text are sent as content blocks only after Send', async () => {
  const page = await openPage();
  try {
    assert.equal(await page.locator('#photo').getAttribute('accept'), 'image/*');
    await selectImage(page);
    assert.equal(await page.evaluate(() => window.__requests.length), 0);
    await page.locator('#prompt').fill('图中有什么？');
    await page.locator('#send').click();
    const requests = await waitForRequest(page, 1);
    const content = requests[0].messages.at(-1).content;
    assert.equal(content[0].type, 'text');
    assert.equal(content[0].text, '图中有什么？');
    assert.equal(content[1].type, 'image_url');
    assert.match(content[1].image_url.url, /^data:image\/(png|jpeg);base64,/);
  } finally { await page.close(); }
});

test('image alone uses a default question', async () => {
  const page = await openPage();
  try {
    await selectImage(page);
    await page.locator('#send').click();
    const requests = await waitForRequest(page, 1);
    const content = requests[0].messages.at(-1).content;
    assert.match(content[0].text, /图片/);
    assert.equal(content[1].type, 'image_url');
  } finally { await page.close(); }
});

test('clearing a selected image returns to text-only requests', async () => {
  const page = await openPage();
  try {
    await selectImage(page);
    await page.locator('#removePhoto').click();
    await page.locator('#prompt').fill('你好');
    await page.locator('#send').click();
    const requests = await waitForRequest(page, 1);
    assert.equal(requests[0].messages.at(-1).content, '你好');
  } finally { await page.close(); }
});

test('oversized files are rejected before any API call', async () => {
  const page = await openPage();
  try {
    await page.locator('#photo').setInputFiles({
      name: 'large.png', mimeType: 'image/png', buffer: Buffer.alloc(8 * 1024 * 1024 + 1),
    });
    await page.locator('#prompt').fill('这是什么？');
    await page.locator('#send').click();
    assert.equal(await page.evaluate(() => window.__requests.length), 0);
    assert.match(await page.locator('#status').textContent(), /图片|文件/);
  } finally { await page.close(); }
});

test('API failure keeps the photo and prompt ready for retry', async () => {
  const page = await openPage();
  try {
    await selectImage(page);
    await page.evaluate(() => window.__statuses.push(500));
    await page.locator('#prompt').fill('这是什么？');
    await page.locator('#send').click();
    await waitForRequest(page, 1);
    await page.waitForFunction(() => document.querySelector('#status').textContent === '失败');
    assert.equal(await page.locator('#prompt').inputValue(), '这是什么？');
    await page.locator('#send').click();
    const requests = await waitForRequest(page, 2);
    assert.equal(requests[1].messages.at(-1).content[1].type, 'image_url');
  } finally { await page.close(); }
});

test('new photo replaces the old photo in conversation context', async () => {
  const page = await openPage();
  try {
    await selectImage(page, 'first.png');
    await page.locator('#send').click();
    await waitForRequest(page, 1);
    await page.waitForFunction(() => document.querySelector('#status').textContent.includes('已完成'));
    await selectImage(page, 'second.png');
    await page.locator('#send').click();
    const requests = await waitForRequest(page, 2);
    const images = requests[1].messages.flatMap(message => Array.isArray(message.content)
      ? message.content.filter(block => block.type === 'image_url') : []);
    assert.equal(images.length, 1);
  } finally { await page.close(); }
});

test('a follow-up keeps the photo until a new conversation is started', async () => {
  const page = await openPage();
  try {
    await selectImage(page);
    await page.locator('#send').click();
    await page.waitForFunction(() => document.querySelector('#status').textContent.includes('已完成'));
    await page.locator('#prompt').fill('它是什么颜色？');
    await page.locator('#send').click();
    const requests = await waitForRequest(page, 2);
    assert.equal(requests[1].messages[1].content[1].type, 'image_url');
    await page.waitForFunction(() => document.querySelector('#status').textContent.includes('已完成'));
    await page.locator('#clear').click();
    await page.locator('#prompt').fill('新话题');
    await page.locator('#send').click();
    const fresh = (await waitForRequest(page, 3))[2].messages;
    assert.deepEqual(fresh.map(m => m.role), ['system', 'user']);
    assert.equal(fresh[1].content, '新话题');
    assert.equal(await page.locator('.attached').count(), 0);
  } finally { await page.close(); }
});

test('the API key is not saved by default and can be forgotten after opt-in', async () => {
  const page = await openPage();
  try {
    const stored = () => page.evaluate(() => localStorage.getItem('deepseek_lite_key'));
    assert.equal(await stored(), null);
    await page.locator('#settingsButton').click();
    await page.locator('#remember').check();
    await page.locator('#save').click();
    assert.equal(await stored(), 'test-key');
    await page.locator('#settingsButton').click();
    await page.locator('#remember').uncheck();
    await page.locator('#key').fill('');
    await page.locator('#save').click();
    assert.equal(await stored(), null);
    await page.locator('#prompt').fill('你好');
    await page.locator('#send').click();
    assert.equal(await page.evaluate(() => window.__requests.length), 0);
    assert.equal(await page.locator('#settings').isVisible(), true);
  } finally { await page.close(); }
});
