const { test, expect } = require('@playwright/test');
const { createPlayerContext } = require('./utils');

// Layout size, unaffected by the button's own hover transform.
const layoutSize = (locator) => locator.evaluate((el) => [el.offsetWidth, el.offsetHeight]);

// Without the Web Share API the button copies the invite link. The icon must
// survive, and the result must be announced.
async function openRoom(browser, clipboardStub) {
    const context = await createPlayerContext(browser);
    await context.addInitScript(clipboardStub);
    const page = await context.newPage();
    await page.goto('/');
    await page.fill('#username-input', 'P1');
    await page.click('#create-room-btn');
    await page.waitForSelector('#game-screen', { state: 'visible' });
    return { context, page };
}

const WORKING_CLIPBOARD = () => {
    Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
    window.__copied = [];
    Object.defineProperty(navigator, 'clipboard', {
        value: {
            writeText: (text) => {
                window.__copied.push(text);
                return Promise.resolve();
            },
        },
        configurable: true,
    });
};

const FAILING_CLIPBOARD = () => {
    Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
    Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: () => Promise.reject(new Error('denied')) },
        configurable: true,
    });
};

const MISSING_CLIPBOARD = () => {
    Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
};

test.describe('Share button', () => {
    test('copy fallback keeps the icon and announces the copy', async ({ browser }) => {
        const { context, page } = await openRoom(browser, WORKING_CLIPBOARD);
        const button = page.locator('#share-btn');
        const feedback = page.locator('#share-feedback');

        await expect(feedback).toHaveAttribute('role', 'status');
        const before = await layoutSize(button);
        await expect(button.locator('svg')).toHaveCount(1);

        await button.click();

        await expect(feedback).toHaveText('¡Copiado!');
        await expect(button.locator('svg')).toHaveCount(1);
        expect(await layoutSize(button)).toEqual(before);
        const copied = await page.evaluate(() => window.__copied);
        expect(copied).toHaveLength(1);
        expect(copied[0]).toMatch(/\/\?room=[A-Z0-9]{6}$/);

        // The message clears itself and the button is still intact.
        await expect(feedback).toHaveText('', { timeout: 4000 });
        await expect(button.locator('svg')).toHaveCount(1);
        expect(await layoutSize(button)).toEqual(before);

        await context.close();
    });

    for (const [label, stub] of [
        ['a rejected clipboard write', FAILING_CLIPBOARD],
        ['a missing clipboard API', MISSING_CLIPBOARD],
    ]) {
        test(`failed copy is announced (${label})`, async ({ browser }) => {
            const { context, page } = await openRoom(browser, stub);
            const button = page.locator('#share-btn');

            await button.click();

            await expect(page.locator('#share-feedback')).toHaveText('No se pudo copiar el link');
            await expect(button.locator('svg')).toHaveCount(1);

            await context.close();
        });
    }
});
