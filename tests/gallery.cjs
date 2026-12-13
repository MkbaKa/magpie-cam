const { chromium } = require(process.env.PLAYWRIGHT_CORE || "playwright-core");
const assert = require("node:assert/strict");
(async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(process.argv[2]);
    await page.locator("article").first().waitFor();
    await page.locator("#threads button").last().click();
    await page.getByText("red roof").first().waitFor();
    await page.waitForFunction(
      () => document.querySelector("article img")?.naturalWidth === 1,
    );
    await page.locator("article img").first().click();
    await page.locator("dialog[open]").waitFor();
    await page.keyboard.press("Escape");
    for (const [button, expected] of [
      ["固定原图", "取消固定"],
      ["手动选择", "取消选中"],
      ["取消选中", "选中原图"],
      ["重置选择", "取消选中"],
      ["暂停处理", "恢复处理"],
      ["恢复处理", "暂停处理"],
    ]) {
      await page
        .getByRole("button", { name: button, exact: true })
        .first()
        .click();
      await page
        .getByRole("button", { name: expected, exact: true })
        .first()
        .waitFor();
    }
    await page.fill("#search", "not-a-feature");
    assert.equal(await page.locator("article").count(), 0);
    await page.fill("#search", "roof");
    assert.equal(await page.locator("article").count(), 1);
    assert.deepEqual(errors, []);
    console.log("PASS browser selection, preview, search, pause");
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
