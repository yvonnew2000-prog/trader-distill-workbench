// 端到端：后端模式下打开项目 → 第 7 步翻译策略（Claude 用路由模拟）→ 运行真实回测
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const BASE = process.env.BASE || 'http://127.0.0.1:8765';
const put = (p, d) => fetch(BASE + '/api/doc?path=' + encodeURIComponent(p), { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(d) });
(async () => {
  const root = 'data/users/owner/ptest';
  await put(root, { name: '测试交易员', aliases: [], step: 5, files: [], ver: 1, createdAt: Date.now(), updatedAt: Date.now(), hl: [{ address: '0xb317', from: Date.parse('2025-10-20'), to: Date.parse('2026-01-31') }] });
  await put(root + '/misc/rules', { at: Date.now(), basedOn: 3, rules: [{ id: 'r1', if: 'ETH 7 日跌超 10% 且距 20 日高点超 15%', then: '分 3 批做多', asset: 'ETH', evidence: [], sub: 'A1', kind: '开仓', gates: { observable: true, executable: true, no_future: true, no_conflict: true }, weakness: false, verify: '不适用' }, { id: 'r2', if: 'CPI 公布前', then: '不开新仓', asset: 'ETH', evidence: [], sub: 'D1', kind: '回避', gates: { observable: true, executable: true, no_future: true, no_conflict: true }, weakness: false, verify: '不适用' }] });
  await put(root + '/skills/v1', { v: 1, md: '# 测试 Skill\n规则略', report: '', at: Date.now(), cutoff: '2026-01-31', nRules: 2, nWatch: 0, pct: 20 });
  const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome' });
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errs = []; page.on('pageerror', e => errs.push(String(e)));
  let seenPrompt = '';
  await page.route('**/api/claude', async route => {
    const body = JSON.parse(route.request().postData()); seenPrompt = body.prompt;
    const out = JSON.stringify({ strategy: { asset: 'ETH', timeframe: '1d', long: { enabled: true, entry: { all: [{ feature: 'ret_7', op: '<', value: -0.1 }, { feature: 'dd_20', op: '<', value: -0.15 }] }, tranches: 3, tranche_gap_bars: 2, size_per_tranche: 0.5 }, short: { enabled: false }, exit: { take_profit: 0.12, stop_loss: 0.08, max_hold_bars: 20 }, risk: { max_leverage: 3, cooldown_after_stop_bars: 3 } }, mapped: [{ rule: 'R1', how: 'ret_7<-10% 且 dd_20<-15% 时开多，最多 3 批' }], untranslatable: [{ rule: 'R2', why: '需要宏观日历' }], notes: '止损 8% 为保守假设' });
    const chunks = [out.slice(0, 200), out.slice(200)].map(d => JSON.stringify({ d }) + '\n').join('') + JSON.stringify({ done: true, truncated: false }) + '\n';
    await route.fulfill({ status: 200, contentType: 'application/x-ndjson', body: chunks });
  });
  await page.goto(BASE + '/');
  await page.waitForSelector('#psel, [data-act=open]', { timeout: 15000 });
  if (await page.$('#psel')) await page.selectOption('#psel', 'ptest'); else await page.click('[data-act=open][data-id=ptest]');
  await page.waitForTimeout(800);
  await page.click('[data-act=go][data-v=later]');
  await page.waitForSelector('[data-act=btconvert]');
  await page.screenshot({ path: '/tmp/bt0.png', fullPage: true });
  await page.click('[data-act=btconvert]');
  await page.waitForTimeout(3000); await page.screenshot({ path: '/tmp/bt0b.png', fullPage: true }); console.log((await page.textContent('#notice').catch(()=>''))||''); await page.waitForSelector('#btjson', { timeout: 20000 });
  if (!seenPrompt.includes('R1')) throw new Error('prompt missing rules');
  await page.click('[data-act=btrun]'); await page.waitForTimeout(4000); await page.screenshot({ path: '/tmp/bt0c.png', fullPage: true });
  await page.waitForSelector('svg[aria-label="策略权益与买入持有对比"]', { timeout: 240000 });
  await page.screenshot({ path: '/tmp/bt1.png', fullPage: true });
  const txt = await page.textContent('#view');
  console.log(['全周期', '记录期间', '记录期外', '无法回测 1'].map(k => k + ':' + txt.includes(k)).join(' '));
  // 刷新后结果仍在
  await page.reload(); await page.waitForTimeout(1500);
  if (await page.$('#psel')) { await page.selectOption('#psel', 'ptest'); await page.waitForTimeout(800); }
  await page.click('[data-act=go][data-v=later]');
  await page.waitForSelector('svg[aria-label="策略权益与买入持有对比"]', { timeout: 10000 });
  console.log('persisted ok; page errors:', errs.length ? errs : 'none');
  await browser.close();
})().catch(e => { console.error('FAIL', e); process.exit(1); });
