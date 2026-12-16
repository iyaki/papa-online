const { test, expect } = require('@playwright/test');
const { installBoard, makeMove, setupGame } = require('./utils');

// 1 and 2 far apart on a clear horizontal line; 3 well away from it.
const CLEAR_BOARD = [
    { value: 1, x: 100, y: 400 },
    { value: 2, x: 500, y: 400 },
    { value: 3, x: 300, y: 120 },
    { value: 4, x: 300, y: 700 },
];

const activeElementIsInside = (page, selector) =>
    page.evaluate((sel) => !!document.activeElement?.closest(sel), selector);

test.describe('Board and turn status for assistive technology', () => {
    test('exposes the board and the turn status', async ({ browser }) => {
        const { page1, page2, context1, context2 } = await setupGame(browser);

        for (const page of [page1, page2]) {
            await expect(page.locator('#current-player-display')).toHaveAttribute('role', 'status');
            await expect(page.locator('#game-canvas')).toHaveAttribute('role', 'img');
        }
        await expect(page1.locator('#game-canvas')).toHaveAttribute(
            'aria-label',
            /Siguiente número: 2\. Tu turno\./,
        );
        await expect(page2.locator('#game-canvas')).toHaveAttribute(
            'aria-label',
            /Siguiente número: 2\. Turno del oponente\./,
        );

        // The label follows the game: after P1 connects 1 -> 2 it is P2's turn.
        await installBoard(page1, CLEAR_BOARD);
        await makeMove(page1, 1, 2);
        await expect(page2.locator('#game-canvas')).toHaveAttribute(
            'aria-label',
            /Siguiente número: 3\. Tu turno\./,
        );

        await context1.close();
        await context2.close();
    });

    test('a touch drag plays a move', async ({ browser }) => {
        const phone = { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true };
        const { page1, page2, context1, context2 } = await setupGame(browser, {
            context1Options: phone,
        });
        await installBoard(page1, CLEAR_BOARD);

        const { from, to } = await page1.evaluate(() => ({
            from: window.game.numbers.find((n) => n.value === 1),
            to: window.game.numbers.find((n) => n.value === 2),
        }));
        const box = await page1.locator('#game-canvas').boundingBox();
        const at = (n) => ({
            x: box.x + (n.x * box.width) / 600,
            y: box.y + (n.y * box.height) / 800,
        });
        const start = at(from);
        const end = at(to);

        // Real touch input (CDP), so the browser synthesises touch pointer events.
        const cdp = await context1.newCDPSession(page1);
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] });
        for (let i = 1; i <= 8; i++) {
            const t = i / 8;
            await cdp.send('Input.dispatchTouchEvent', {
                type: 'touchMove',
                touchPoints: [
                    { x: start.x + (end.x - start.x) * t, y: start.y + (end.y - start.y) * t },
                ],
            });
        }
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });

        await expect(page2.locator('#current-player-display')).toHaveClass(/my-turn/);
        await expect(page1.locator('#current-player-display')).toHaveClass(/opponent-turn/);

        await context1.close();
        await context2.close();
    });
});

test.describe('Focus ring', () => {
    test('form controls show the app focus ring when reached by keyboard', async ({ page }) => {
        await page.goto('/');
        const targets = ['#username-input', '#point-count-select', '#room-code-input'];

        for (const target of targets) {
            await page.locator('body').click({ position: { x: 1, y: 1 } });
            await page.evaluate(() => document.activeElement?.blur());
            // Tab until the target has focus (bounded: the lobby has few controls).
            for (let i = 0; i < 12; i++) {
                await page.keyboard.press('Tab');
                if (await page.locator(target).evaluate((el) => el === document.activeElement))
                    break;
            }
            await expect(page.locator(target)).toBeFocused();
            const ring = await page.locator(target).evaluate((el) => {
                const s = getComputedStyle(el);
                return { style: s.outlineStyle, width: s.outlineWidth };
            });
            expect({ target, ...ring }).toEqual({ target, style: 'solid', width: '3px' });
        }
    });
});

test.describe('Tutorial dialog', () => {
    test('is modal: focus in, background inert, Tab contained, Escape dismisses', async ({
        browser,
    }) => {
        // A fresh browser context (no has_seen_tutorial flag) shows the tutorial.
        const context = await browser.newContext();
        const page = await context.newPage();
        await page.goto('/');
        await page.fill('#username-input', 'P1');
        await page.click('#create-room-btn');

        const overlay = page.locator('#tutorial-overlay');
        await expect(overlay).toBeVisible();
        await expect(overlay).toHaveAttribute('role', 'dialog');
        await expect(overlay).toHaveAttribute('aria-modal', 'true');
        await expect(overlay.locator('[data-autofocus]')).toBeFocused();
        await expect(page.locator('#game-info')).toHaveJSProperty('inert', true);

        // Tab never reaches the covered header controls (home, share).
        for (let i = 0; i < 5; i++) {
            await page.keyboard.press('Tab');
            expect(await activeElementIsInside(page, '#game-info')).toBe(false);
        }

        await page.keyboard.press('Escape');

        await expect(overlay).toBeHidden();
        await expect(page.locator('#game-info')).toHaveJSProperty('inert', false);
        // The create button is gone with the lobby, so focus lands on the first
        // control of the screen that is now visible.
        await expect(page.locator('#back-to-menu-btn')).toBeFocused();

        await context.close();
    });
});

test.describe('Game-over dialog', () => {
    test('is modal: focus in the card, background inert, Escape ignored', async ({ browser }) => {
        const { page1, page2, context1, context2 } = await setupGame(browser);

        await makeMove(page1, 1, 3); // skips 2: P1 loses

        for (const page of [page1, page2]) {
            const card = page.locator('#game-over-screen');
            await expect(card).toBeVisible();
            await expect(card).toHaveAttribute('role', 'dialog');
            await expect(card).toHaveAttribute('aria-modal', 'true');
            await expect(page.locator('#game-over-message')).toBeFocused();
            await expect(page.locator('#game-screen')).toHaveJSProperty('inert', true);

            await page.keyboard.press('Escape');
            await expect(card).toBeVisible();

            for (let i = 0; i < 5; i++) {
                await page.keyboard.press('Tab');
                expect(await activeElementIsInside(page, '#game-screen')).toBe(false);
            }
        }

        await context1.close();
        await context2.close();
    });
});
