const { test, expect } = require('@playwright/test');

// Exercises the shipped client/collision.js inside the page, so the module the
// players load is the one under test.
async function inPage(page, fn, arg) {
    await page.goto('/');
    return page.evaluate(
        async ({ source, arg }) => {
            const src = document.querySelector('script[type="module"]').src;
            const mod = await import(new URL('./collision.js', src).href);
            return new Function('mod', 'arg', `return (${source})(mod, arg)`)(mod, arg);
        },
        { source: fn.toString(), arg },
    );
}

test.describe('Collision geometry', () => {
    test('a nearly straight stroke never intersects itself, whatever the float noise', async ({
        page,
    }) => {
        const result = await inPage(page, ({ doPolylineIntersection }) => {
            // Small deterministic generator so a failure is reproducible.
            let seed = 12345;
            const rand = () => {
                seed = (seed * 1664525 + 1013904223) % 4294967296;
                return seed / 4294967296;
            };
            const hits = [];
            for (let trial = 0; trial < 400; trial++) {
                // Noise from exact up to ~1e-3 px: the band around the 0.001
                // collinearity tolerance, which Pointer Events coordinates hit.
                const noise = 10 ** (-7 + rand() * 4);
                const angle = rand() * Math.PI * 2;
                const step = 6 + rand() * 4;
                const sx = 100 + rand() * 300;
                const sy = 100 + rand() * 300;
                const length = 4 + Math.floor(rand() * 10);
                const path = [];
                for (let k = 0; k < length; k++) {
                    path.push({
                        x: sx + Math.cos(angle) * step * k + (rand() - 0.5) * noise,
                        y: sy + Math.sin(angle) * step * k + (rand() - 0.5) * noise,
                    });
                }
                const last = path.length - 1;
                for (let i = 0; i < last - 2; i++) {
                    if (
                        doPolylineIntersection(
                            [path[i], path[i + 1]],
                            [path[last - 1], path[last]],
                            null,
                        )
                    ) {
                        hits.push({ trial, i, noise });
                        break;
                    }
                }
            }
            return hits;
        });

        expect(result).toEqual([]);
    });

    test('real crossings and touches are still detected', async ({ page }) => {
        const r = await inPage(page, ({ doLinesIntersect }) => {
            const P = (x, y) => ({ x, y });
            return {
                // An X.
                cross: doLinesIntersect(P(0, 0), P(10, 10), P(0, 10), P(10, 0)),
                // Endpoint of one segment lies on the middle of the other (a T).
                touch: doLinesIntersect(P(0, 0), P(10, 0), P(5, 0), P(5, 8)),
                touchOffAxis: doLinesIntersect(P(0, 0), P(10, 10), P(5, 5), P(9, 1)),
                // Overlapping collinear segments.
                overlap: doLinesIntersect(P(0, 0), P(10, 0), P(6, 0), P(14, 0)),
                // Collinear but disjoint.
                disjoint: doLinesIntersect(P(0, 0), P(10, 0), P(12, 0), P(20, 0)),
                // Only a shared endpoint.
                sharedEnd: doLinesIntersect(P(0, 0), P(10, 0), P(10, 0), P(10, 8)),
                // Parallel, apart.
                parallel: doLinesIntersect(P(0, 0), P(10, 0), P(0, 3), P(10, 3)),
            };
        });

        expect(r).toEqual({
            cross: true,
            touch: true,
            touchOffAxis: true,
            overlap: true,
            disjoint: false,
            sharedEnd: false,
            parallel: false,
        });
    });
});
