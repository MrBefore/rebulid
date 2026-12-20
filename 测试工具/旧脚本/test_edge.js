import { Builder, By, until } from 'selenium-webdriver';

(async function example() {
  // Use Edge WebDriver instead of Chrome
  let driver = await new Builder().forBrowser('MicrosoftEdge').build();
  await driver.get('http://127.0.0.1:8000/game_v1.1.html');
  await driver.manage().window().maximize();
  
  // Check if page loaded
  await driver.wait(until.elementLocated(By.css('body')), 10000);
  console.log('Page loaded successfully');
  
  // Find status bar
  const statusBar = await driver.findElement(By.css('#status-bar'));
  const text = await statusBar.getText();
  console.log('Status bar text:', text);
  
  // Find survivor list
  const survivorList = await driver.findElement(By.css('#survivor-list'));
  console.log('Survivor list visible:', await survivorList.isDisplayed());
  
  // Find map
  const map = await driver.findElement(By.css('#map'));
  console.log('Map visible:', await map.isDisplayed());
  
  // Find next day button
  const nextDayBtn = await driver.findElement(By.css('#next-day-btn'));
  console.log('Next day button found');
  
  await driver.quit();
})().catch(err => {
  console.error('Error:', err);
  process.exit(1);
});