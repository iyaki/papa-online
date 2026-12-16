// Modal behaviour for an overlay that other code shows and hides by toggling
// its `hidden` class (specs/critical-ux-fixes.md, W5). While open: focus moves
// into the overlay, the rest of the page is inert (so Tab cannot leave it and
// assistive technology ignores it), and Escape is routed to `onEscape`. On
// close: focus goes back to where it was, or to the visible screen.

const FOCUSABLE =
    'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

// Two overlays can be open at once; an element stays inert until both let go.
const inertHolds = new WeakMap();

function holdInert(element) {
    inertHolds.set(element, (inertHolds.get(element) ?? 0) + 1);
    element.inert = true;
}

function releaseInert(element) {
    const holds = (inertHolds.get(element) ?? 1) - 1;
    inertHolds.set(element, holds);
    if (holds === 0) element.inert = false;
}

// Every sibling of the overlay and of each of its ancestors, up to <body>.
function backgroundOf(overlay) {
    const background = [];
    for (let node = overlay; node !== document.body; node = node.parentElement) {
        for (const sibling of node.parentElement.children) {
            if (sibling !== node) background.push(sibling);
        }
    }
    return background;
}

const isRendered = (element) => element.isConnected && element.getClientRects().length > 0;

function restoreFocus(opener) {
    if (opener && opener !== document.body && isRendered(opener)) {
        opener.focus();
        return;
    }
    const screen = [...document.querySelectorAll('.screen')].find(
        (candidate) => !candidate.classList.contains('hidden') && isRendered(candidate),
    );
    const first = [...(screen?.querySelectorAll(FOCUSABLE) ?? [])].find(isRendered);
    first?.focus();
}

export function makeModal(overlay, { onEscape } = {}) {
    let session = null;

    const onKeydown = (event) => {
        if (event.key === 'Escape' && onEscape) {
            event.preventDefault();
            onEscape();
        }
    };

    const open = () => {
        if (session) return;
        session = { opener: document.activeElement, background: backgroundOf(overlay) };
        for (const element of session.background) holdInert(element);
        document.addEventListener('keydown', onKeydown);
        (overlay.querySelector('[data-autofocus]') ?? overlay.querySelector(FOCUSABLE))?.focus();
    };

    const close = () => {
        if (!session) return;
        const { opener, background } = session;
        session = null;
        for (const element of background) releaseInert(element);
        document.removeEventListener('keydown', onKeydown);
        restoreFocus(opener);
    };

    const sync = () => (overlay.classList.contains('hidden') ? close() : open());

    new MutationObserver(sync).observe(overlay, { attributes: true, attributeFilter: ['class'] });
    sync();
}
