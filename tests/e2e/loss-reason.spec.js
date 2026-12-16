const { test, expect } = require('@playwright/test');
const { installBoard, makeMove, setupGame } = require('./utils');

// Known layout: 1 left, 2 top, 3 right (all far apart), plus a spare number
// well away from every path used here.
const NUMBERS = [
    { value: 1, x: 100, y: 400 },
    { value: 2, x: 300, y: 120 },
    { value: 3, x: 500, y: 400 },
    { value: 4, x: 300, y: 700 },
];

test.describe('Loss reason', () => {
    test('touching a wrong number names it', async ({ browser }) => {
        const { page1, page2, context1, context2 } = await setupGame(browser);
        await installBoard(page1, NUMBERS);

        // 1 -> 3 skips 2: the head lands on number 3 (a line is never crossed).
        await makeMove(page1, 1, 3);

        await expect(page1.locator('#game-over-message')).toHaveText(
            '¡Perdiste! Tocaste el número 3, que no era el siguiente.',
        );
        await expect(page2.locator('#game-over-message')).toContainText('Ganaste');

        await context1.close();
        await context2.close();
    });

    test('crossing a line says so', async ({ browser }) => {
        const { page1, page2, context1, context2 } = await setupGame(browser);
        // A vertical line at x=300 sits between 1 and 2 (placed at 100,400 and
        // 500,400 so the straight drag crosses it far from any number).
        await installBoard(
            page1,
            [
                { value: 1, x: 100, y: 400 },
                { value: 2, x: 500, y: 400 },
                { value: 3, x: 300, y: 700 },
                { value: 4, x: 300, y: 80 },
            ],
            [
                [
                    { x: 300, y: 300 },
                    { x: 300, y: 500 },
                ],
            ],
        );

        await makeMove(page1, 1, 2);

        await expect(page1.locator('#game-over-message')).toHaveText(
            '¡Perdiste! Cruzaste una línea.',
        );
        await expect(page2.locator('#game-over-message')).toContainText('Ganaste');

        await context1.close();
        await context2.close();
    });
});
