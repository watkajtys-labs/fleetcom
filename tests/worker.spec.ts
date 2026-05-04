import { test, expect } from '@playwright/test';

test('App starts and runs', async ({ page }) => {
  await page.goto('http://localhost:3000');
  
  // Start game
  await page.click('button:has-text("ACKNOWLEDGE & INITIALIZE NODE")');

  // Wait 10 seconds
  await page.waitForTimeout(10000);
});
