const { test, expect } = require('@playwright/test');
const { createPlayerContext } = require('./utils');

// The board is 600x800 (3:4). A short viewport must scroll the screen, never
// squash the board.
const VIEWPORTS = [
    { name: 'a landscape phone', width: 812, height: 375 },
    { name: 'a short desktop window', width: 1280, height: 450 },
    { name: 'a 200% zoomed window', width: 640, height: 400 },
];

test.describe('Board geometry', () => {
    for (const { name, width, height } of VIEWPORTS) {
        test(`keeps the 3:4 board ratio on ${name}`, async ({ browser }) => {
            const context = await createPlayerContext(browser, { viewport: { width, height } });
            const page = await context.newPage();
            await page.goto('/');
            await page.fill('#username-input', 'P1');
            await page.click('#create-room-btn');
            await page.waitForSelector('#game-screen', { state: 'visible' });

            const canvas = page.locator('#game-canvas');
            await expect
                .poll(async () => {
                    const box = await canvas.boundingBox();
                    return box.width / box.height;
                })
                .toBeCloseTo(0.75, 1);

            await context.close();
        });
    }
});
