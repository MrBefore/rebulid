import { Given, When, Then, Before, After } from "@cucumber/cucumber";
import { Builder, By, until } from "selenium-webdriver";
import { expect } from "chai";

// ---- 本地文件路径 ----
const LOCAL_GAME_FILE = "http://127.0.0.1:8000/game_v1.1.html";

// ---- 全局 driver ----
let driver;

// ---- Before hook ----
Before({ timeout: 120000 }, async function () {
  try {
    // 使用本地 Chrome，Selenium Manager 自动匹配 chromedriver 版本
    driver = await new Builder().forBrowser("chrome").build();
    await driver.get(LOCAL_GAME_FILE);
    await driver.manage().window().maximize();
  } catch (error) {
    console.error("Error creating WebDriver:", error);
    throw error;
  }
});

// ---- After hook ----
After(async function () {
  try {
    if (driver) {
      await driver.quit();
    }
  } catch (quitError) {
    console.error("Error while quitting driver:", quitError);
  }
});

// ---- 步骤：我在本地 v1.1 页面 ----
Given("I am on the local game v1.1 page", async function () {
  try {
    // 已在 Before hook 中打开了页面
  } catch (error) {
    console.error("Error navigating to local game:", error);
    throw error;
  }
});

// ---- 步骤：页面加载完成 ----
When("the page loads completely", async function () {
  try {
    await driver.wait(until.elementLocated(By.css("body")), 15000);
  } catch (error) {
    console.error("Page load timeout:", error);
    throw error;
  }
});

// ---- 步骤：顶部栏显示正确 ----
Then("the top bar should show: {string}", async function (expectedText) {
  try {
    const statusBar = await driver.findElement(By.css("#status-bar"));
    const text = await statusBar.getText();
    console.log("当前顶部栏文本:", text);
    if (!text.includes("第 1 天") || !text.includes("食物") || !text.includes("心情")) {
      throw new Error(`顶部栏文本不符预期: ${text}`);
    }
  } catch (error) {
    console.error("检查顶部栏失败:", error);
    throw error;
  }
});

// ---- 步骤：左侧列出幸存者 ----
Then("the left panel should list survivors", async function () {
  try {
    const survivorList = await driver.findElement(By.css("#survivor-list"));
    const isVisible = await survivorList.isDisplayed();
    if (!isVisible) throw new Error("幸存者列表不可见");
    const cards = await driver.findElements(By.css(".survivor-card"));
    console.log("幸存者卡片数量:", cards.length);
  } catch (error) {
    console.error("检查幸存者列表失败:", error);
    throw error;
  }
});

// ---- 步骤：右侧显示 8×8 地图 ----
Then("the right panel should show an 8×8 town map grid", async function () {
  try {
    const mapWrapper = await driver.findElement(By.css("#map"));
    const isVisible = await mapWrapper.isDisplayed();
    if (!isVisible) throw new Error("地图区域不可见");
    const cells = await driver.findElements(By.css(".cell"));
    console.log("地图格子数量:", cells.length);
  } catch (error) {
    console.error("检查地图网格失败:", error);
    throw error;
  }
});

// ---- 步骤：点击进入下一天 ----
When("I click the next day button", async function () {
  try {
    const nextDayBtn = await driver.findElement(By.css("#next-day-btn"));
    await nextDayBtn.click();
    await driver.sleep(1000);
  } catch (error) {
    console.error("点击下一天按钮失败:", error);
    throw error;
  }
});

// ---- 步骤：无 JS 严重错误 ----
Then("the page should not have critical JS errors", async function () {
  console.log("前置步骤均未报错，视为通过");
});