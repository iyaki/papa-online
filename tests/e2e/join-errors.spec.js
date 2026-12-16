const { test, expect } = require('@playwright/test');
const { createPlayerContext, setupGame } = require('./utils');

// A join the server refuses must leave the player in the lobby, with the typed
// code kept and the reason shown next to it (no alert, no phantom game screen).
async function tryToJoin(browser, code) {
    const context = await createPlayerContext(browser);
    const page = await context.newPage();
    let alerts = 0;
    page.on('dialog', (dialog) => {
        alerts += 1;
        dialog.dismiss();
    });
    await page.goto('/');
    await page.fill('#username-input', 'Guest');
    await page.fill('#room-code-input', code);
    await page.click('#join-room-btn');
    return { context, page, alertCount: () => alerts };
}

async function expectStillInLobby(page, message) {
    const error = page.locator('#lobby-error');
    await expect(error).toBeVisible();
    await expect(error).toHaveAttribute('role', 'alert');
    await expect(error).toContainText(message);
    await expect(page.locator('#lobby-screen')).toBeVisible();
    await expect(page.locator('#game-screen')).toBeHidden();
    const code = page.locator('#room-code-input');
    await expect(code).toBeFocused();
    await expect(code).toHaveAttribute('aria-invalid', 'true');
}

test.describe('Join errors', () => {
    test('unknown room code keeps the player in the lobby', async ({ browser }) => {
        const { context, page, alertCount } = await tryToJoin(browser, 'ZZZZZZ');

        await expectStillInLobby(page, 'No se encontró la sala');
        await expect(page.locator('#room-code-input')).toHaveValue('ZZZZZZ');
        expect(alertCount()).toBe(0);

        // Editing the code clears the error (the field is full at 6 characters).
        await page.locator('#room-code-input').press('Backspace');
        await expect(page.locator('#lobby-error')).toBeHidden();
        await expect(page.locator('#room-code-input')).not.toHaveAttribute('aria-invalid', 'true');

        await context.close();
    });

    test('full room keeps the third player in the lobby', async ({ browser }) => {
        const { roomCode, context1, context2 } = await setupGame(browser);
        const { context, page, alertCount } = await tryToJoin(browser, roomCode);

        await expectStillInLobby(page, 'La sala está llena');
        expect(alertCount()).toBe(0);

        await context.close();
        await context1.close();
        await context2.close();
    });

    test('a valid code still enters the game and clears the field', async ({ browser }) => {
        const { roomCode, page2, context1, context2 } = await setupGame(browser);

        await expect(page2.locator('#game-screen')).toBeVisible();
        await expect(page2.locator('#room-code-display')).toHaveText(roomCode);
        await expect(page2.locator('#lobby-error')).toBeHidden();
        await expect(page2.locator('#room-code-input')).toHaveValue('');

        await context1.close();
        await context2.close();
    });
});
