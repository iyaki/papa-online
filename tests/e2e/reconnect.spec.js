const { test, expect } = require('@playwright/test');
const { makeMove, setupGame } = require('./utils');

test('a reconnecting player keeps their turn', async ({ browser }) => {
    const { page1, page2, context1, context2 } = await setupGame(browser);
    await makeMove(page1, 1, 2);
    await expect(page2.locator('#current-player-display')).toHaveClass(/my-turn/);

    // A server restart looks like this to the client: a new socket id on reconnect.
    await page2.evaluate(() => window.game.socket.disconnect().connect());
    await page2.waitForFunction(() => window.game.socket.connected);
    await expect(page2.locator('#current-player-display')).toHaveClass(/my-turn/);

    await makeMove(page2, 2, 3);
    await expect(page1.locator('#current-player-display')).toHaveClass(/my-turn/);

    await context1.close();
    await context2.close();
});
