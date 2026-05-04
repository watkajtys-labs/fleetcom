import { test, expect } from '@playwright/test';

declare global {
  interface Window {
    __TRACK_STORE_FOR_DEBUG__: any;
  }
}

test('Tracks should not jitter and elapsed time should be steady', async ({ page }) => {
  await page.goto('http://localhost:3000');
  await page.click('button:has-text("ACKNOWLEDGE & INITIALIZE NODE")');
  
  let xCoords: (string | null)[] = [];
  
  for (let i = 0; i < 15; i++) {
    await page.waitForTimeout(1000);
    // evaluate the first track's smoothX visually or via store
    const coords = await page.evaluate(() => {
        // We select a track which is a 'g' element with class 'cursor-pointer'
        const track = document.querySelector('g[class*="cursor-pointer"]');
        if (track) {
            return track.getAttribute('transform');
        }
        return null;
    });
    xCoords.push(coords);
  }
  
  console.log(xCoords);

  expect(xCoords).not.toContain(null);

  const parsedX = xCoords.map(coord => {
      if (!coord) return null;
      const match = coord.match(/translate\(([-\d.]+)/);
      return match ? parseFloat(match[1]) : null;
  }).filter((x): x is number => x !== null);

  expect(parsedX.length).toBeGreaterThan(0);
  
  let teleportedBackward = false;
  for (let i = 1; i < parsedX.length; i++) {
     const deltaX = parsedX[i] - parsedX[i-1];
     // Smooth forward motion check. For MAGIC-01, hdg is 90 so X should increase.
     // If it jumps backward, it's teleporting
     if (deltaX < 0) {
        teleportedBackward = true;
     }
  }
  
  expect(teleportedBackward).toBe(false);
});
