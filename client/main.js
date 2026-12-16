import { Game } from './game.js';
import { makeModal } from './modal-focus.js';

console.log('Juego de la Papa Online - Initializing...');

// FAQ Logic
const faqBtn = document.getElementById('faq-btn');
const faqScreen = document.getElementById('faq-screen');
const closeFaqBtn = document.getElementById('close-faq-btn');

faqBtn.addEventListener('click', () => {
    console.log('FAQ Button Clicked');
    lobbyScreen.classList.add('hidden');
    faqScreen.classList.remove('hidden');
});

closeFaqBtn.addEventListener('click', () => {
    console.log('Close FAQ Button Clicked');
    faqScreen.classList.add('hidden');
    lobbyScreen.classList.remove('hidden');
});

// Credits footer sits at the end of the active screen's content instead of
// floating fixed over everything. One element, re-parented on screen swaps.
const creditsFooter = document.getElementById('credits-footer');
function placeCreditsFooter() {
    const active = document.querySelector('.screen:not(.hidden)');
    if (active && creditsFooter.parentElement !== active) active.appendChild(creditsFooter);
}
new MutationObserver(placeCreditsFooter).observe(document.getElementById('app'), {
    subtree: true,
    attributes: true,
    attributeFilter: ['class'],
});
placeCreditsFooter();

// First-game tutorial overlay
const TUTORIAL_SEEN_KEY = 'has_seen_tutorial';
const inviteHint = document.getElementById('invite-hint');
let tutorialShownThisEntry = false;
let roomPlayerCount = 0;

function maybeShowTutorial() {
    tutorialShownThisEntry = !localStorage.getItem(TUTORIAL_SEEN_KEY);
    if (tutorialShownThisEntry) {
        document.getElementById('tutorial-overlay').classList.remove('hidden');
    }
}
document.getElementById('tutorial-dismiss-btn').addEventListener('click', () => {
    localStorage.setItem(TUTORIAL_SEEN_KEY, 'true');
    document.getElementById('tutorial-overlay').classList.add('hidden');
    // First-game creator still waiting for the rival: point at the share flow
    if (tutorialShownThisEntry && roomPlayerCount < 2) {
        inviteHint.classList.remove('hidden');
    }
    tutorialShownThisEntry = false;
});

// DOM Elements
const lobbyScreen = document.getElementById('lobby-screen');
const gameScreen = document.getElementById('game-screen');
const createRoomBtn = document.getElementById('create-room-btn');
const joinRoomBtn = document.getElementById('join-room-btn');
const usernameInput = document.getElementById('username-input');
const roomCodeInput = document.getElementById('room-code-input');
const roomCodeDisplay = document.getElementById('room-code-display');
const shareBtn = document.getElementById('share-btn');
const shareFeedback = document.getElementById('share-feedback');
const lobbyError = document.getElementById('lobby-error');

// The two overlays behave as modal dialogs (focus, inert background, Escape).
makeModal(document.getElementById('tutorial-overlay'), {
    onEscape: () => document.getElementById('tutorial-dismiss-btn').click(),
});
makeModal(document.getElementById('game-over-screen'));

// Join errors show next to the code field instead of in a system alert.
function showLobbyError(message) {
    lobbyError.textContent = message;
    lobbyError.classList.remove('hidden');
    roomCodeInput.setAttribute('aria-invalid', 'true');
    roomCodeInput.focus();
}

function clearLobbyError() {
    lobbyError.textContent = '';
    lobbyError.classList.add('hidden');
    roomCodeInput.removeAttribute('aria-invalid');
}

roomCodeInput.addEventListener('input', clearLobbyError);

// Result of the copy-link fallback, announced by the live region next to the
// share button; the button itself is never modified.
let shareFeedbackTimer;
function showShareFeedback(message) {
    shareFeedback.textContent = message;
    clearTimeout(shareFeedbackTimer);
    shareFeedbackTimer = setTimeout(() => {
        shareFeedback.textContent = '';
    }, 2000);
}

// Share Button Logic
shareBtn.addEventListener('click', async () => {
    const roomCode = roomCodeDisplay.innerText;
    if (!roomCode) return;

    const shareData = {
        title: 'Juego de la Papa Online',
        text: `¡Únete a mi partida! Código: ${roomCode}`,
        url: `${window.location.origin}/?room=${roomCode}`,
    };

    if (navigator.share) {
        try {
            await navigator.share(shareData);
        } catch (err) {
            console.log('Error sharing:', err);
        }
    } else {
        // Fallback to clipboard (the API is missing outside secure contexts)
        try {
            await navigator.clipboard.writeText(shareData.url);
            showShareFeedback('¡Copiado!');
        } catch (err) {
            console.error('Error copying link:', err);
            showShareFeedback('No se pudo copiar el link');
        }
    }
});

// Helper for UUID generation (fallback for non-secure contexts)
function generateUUID() {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) {
        return crypto.randomUUID();
    }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        var r = (Math.random() * 16) | 0,
            v = c === 'x' ? r : (r & 0x3) | 0x8;
        return v.toString(16);
    });
}

// Session Management
let sessionToken = localStorage.getItem('session_token');
if (!sessionToken) {
    sessionToken = generateUUID();
    localStorage.setItem('session_token', sessionToken);
}

// Socket.io
const socket = io({
    auth: {
        token: sessionToken,
    },
});

// Check for Room in URL (Auto-join / Pre-fill)
const urlParams = new URLSearchParams(window.location.search);
const roomFromUrl = urlParams.get('room');

if (roomFromUrl) {
    console.log('Room found in URL:', roomFromUrl);
    roomCodeInput.value = roomFromUrl;

    // Check if we have a username
    const savedUsername = localStorage.getItem('username');
    if (savedUsername) {
        usernameInput.value = savedUsername;
        // Auto-join
        console.log('Auto-joining room:', roomFromUrl);
        socket.emit('join_room', { roomCode: roomFromUrl, username: savedUsername });
    } else {
        // Focus username input
        usernameInput.focus();
        // Visual hint: Pulse the join button
        joinRoomBtn.classList.add('pulse-btn');
        // Optional: Show a message
        // alert(`Ingresa tu nombre para unirte a la sala ${roomFromUrl}`);
    }
}

// Remove pulse effect when button is clicked
joinRoomBtn.addEventListener('mousedown', () => {
    joinRoomBtn.classList.remove('pulse-btn');
});

// Notification Logic
const enableNotificationsBtn = document.getElementById('enable-notifications-btn');

// Resolves to the registration, or null when SW is unsupported/broken.
const swReady =
    'serviceWorker' in navigator
        ? navigator.serviceWorker.register('/sw.js').catch(() => null)
        : null;

function updateNotificationButton() {
    // Only offer the prompt while the browser can still ask ('default'):
    // with 'denied' it would never re-prompt, with 'granted' there's nothing to do.
    if (!('Notification' in window) || Notification.permission !== 'default') {
        enableNotificationsBtn.classList.add('hidden');
        return;
    }
    enableNotificationsBtn.classList.remove('hidden');
}

enableNotificationsBtn.addEventListener('click', () => {
    Notification.requestPermission().then((permission) => {
        if (permission === 'granted') {
            enablePush().catch(console.error);
        }
        updateNotificationButton();
    });
});

// Check initially
updateNotificationButton();

// Silent re-subscription on load: covers endpoint rotation without needing a
// pushsubscriptionchange handler.
if ('Notification' in window && Notification.permission === 'granted') {
    enablePush().catch(console.error);
}

// Helper to check if page is visible
function isPageVisible() {
    return !document.hidden;
}

// Helper to send notification through the service worker: `new Notification()`
// is not supported on Android Chrome; SW notifications persist until tapped
// (desired for turn pings, so the old 5s auto-close is gone).
async function sendNotification(title, body, roomCode = null) {
    if (!('Notification' in window) || Notification.permission !== 'granted' || isPageVisible()) {
        return;
    }
    const registration = await swReady;
    if (!registration) return;
    await registration.showNotification(title, {
        body,
        icon: '/icon-192.png',
        badge: '/icon-192.png',
        tag: roomCode || 'papa-online',
        data: { url: roomCode ? `/?room=${roomCode}` : '/' },
    });
}

function urlBase64ToUint8Array(base64String) {
    const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    const raw = atob(base64);
    return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

// Web Push subscription: server-side pings for when the tab is closed.
// Without VAPID keys on the server (/api/push/config returns null publicKey)
// only local notifications remain.
async function enablePush() {
    if (!swReady) return;
    const { publicKey } = await (await fetch('/api/push/config')).json();
    if (!publicKey) return;
    const registration = await swReady;
    const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey),
    });
    await fetch('/api/push/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: sessionToken, subscription }),
    });
}

// Confetti animation for winners
function createConfetti() {
    const duration = 3000;
    const animationEnd = Date.now() + duration;
    const colors = ['#ff6b6b', '#4ecdc4', '#45b7d1', '#f9ca24', '#6c5ce7', '#a29bfe'];

    function randomInRange(min, max) {
        return Math.random() * (max - min) + min;
    }

    const interval = setInterval(() => {
        const timeLeft = animationEnd - Date.now();

        if (timeLeft <= 0) {
            return clearInterval(interval);
        }

        const particleCount = 3;

        for (let i = 0; i < particleCount; i++) {
            const confetti = document.createElement('div');
            confetti.style.position = 'fixed';
            confetti.style.width = '10px';
            confetti.style.height = '10px';
            confetti.style.backgroundColor = colors[Math.floor(Math.random() * colors.length)];
            confetti.style.left = Math.random() * window.innerWidth + 'px';
            confetti.style.top = '-10px';
            confetti.style.opacity = '1';
            confetti.style.transform = 'rotate(' + Math.random() * 360 + 'deg)';
            confetti.style.transition = 'all ' + (2 + Math.random() * 2) + 's ease-out';
            confetti.style.zIndex = '10000';
            confetti.style.pointerEvents = 'none';
            confetti.style.borderRadius = Math.random() > 0.5 ? '50%' : '0';

            document.body.appendChild(confetti);

            setTimeout(() => {
                confetti.style.top = window.innerHeight + 'px';
                confetti.style.opacity = '0';
                confetti.style.transform = 'rotate(' + Math.random() * 720 + 'deg)';
            }, 50);

            setTimeout(() => {
                confetti.remove();
            }, 4000);
        }
    }, 50);
}

// Game Instance
let game;

// Socket Events
socket.on('connect', () => {
    console.log('Connected to server with ID:', socket.id);
    // After a reconnect the socket id is new: re-sync so the turn is ours again.
    if (game) {
        game.myPlayerId = socket.id;
        socket.emit('request_game_sync', { roomCode: game.roomCode });
    }
});

socket.on('connect_error', (err) => {
    console.error('Connection error:', err.message);
});

socket.on('room_created', ({ roomCode }) => {
    console.log('Room created:', roomCode);
    enterGame(roomCode);
});

socket.on('room_joined', ({ roomCode }) => {
    console.log('Joined room:', roomCode);
    clearLobbyError();
    roomCodeInput.value = '';
    enterGame(roomCode);
});

socket.on('player_joined', ({ username }) => {
    console.log('Player joined:', username);
    roomPlayerCount = Math.max(roomPlayerCount, 2);
    inviteHint.classList.add('hidden');

    // Store opponent name for stats (the joining player is the opponent for room creator)
    if (game && username && username !== usernameInput.value.trim()) {
        game.opponentName = username;
        console.log('Opponent name set to:', game.opponentName);
    }

    sendNotification('¡Tu rival se unió!', `${username} ya está en la sala.`, game?.roomCode);
});

socket.on('game_start', ({ numbers, currentTurn }) => {
    console.log('Game Starting!', numbers);
    if (game) {
        game.startGame(numbers, currentTurn);
    }
});

// Listen for move_made to send notifications
socket.on('move_made', ({ line, nextNumber, currentTurn }) => {
    // Check if it's now my turn and send notification
    if (game && currentTurn === game.myPlayerId) {
        const opponentName = game.opponentName || 'Tu oponente';
        sendNotification(
            'Papa Online - ¡Es tu turno!',
            `${opponentName} hizo su jugada. Ahora te toca a ti.`,
            game.roomCode,
        );
    }
});

// Reconnection / Sync Event
socket.on(
    'game_sync',
    ({
        roomCode,
        numbers,
        lines,
        currentNumber,
        currentTurn,
        isGameOver,
        winner,
        loser,
        players,
        rematchRequestedBy,
    }) => {
        console.log('Reconnected to game:', roomCode);

        // Restore UI
        lobbyScreen.classList.add('hidden');
        gameScreen.classList.remove('hidden');
        maybeShowTutorial();
        roomCodeDisplay.innerText = roomCode;
        roomPlayerCount = players ? players.length : roomPlayerCount;
        if (roomPlayerCount >= 2) inviteHint.classList.add('hidden');

        const canvas = document.getElementById('game-canvas');
        const username = usernameInput.value.trim();

        // Initialize Game if not already
        if (!game) {
            game = new Game(canvas, username, roomCode, socket, sessionToken);
        } else {
            game.roomCode = roomCode; // Update game room code
            game.username = username; // Update username if new game
        }

        // Restore Game State
        game.syncState(numbers, lines, currentNumber, currentTurn, isGameOver);

        // Store metadata for export
        game.winner = winner;
        game.loser = loser;

        if (players && players.length > 0) {
            const opponent = players.find((p) => p.token !== sessionToken);
            game.opponentName = opponent ? opponent.username : 'Oponente';
        } else {
            game.opponentName = 'Oponente';
        }

        // Handle Rematch State
        if (isGameOver) {
            // Show Game Over Screen
            document.getElementById('game-over-screen').classList.remove('hidden');

            // Update message
            const message = document.getElementById('game-over-message');
            if (winner === sessionToken) {
                message.innerText = '¡GANASTE! 🏆';
                message.style.color = '#4caf50';
                createConfetti();
            } else {
                message.innerText = 'Juego Terminado 🥔';
                message.style.color = 'var(--accent-color)';
            }

            // Check Rematch Status
            const requestContainer = document.getElementById('rematch-request-container');
            const rematchBtn = document.getElementById('rematch-btn');
            const statusText = document.getElementById('rematch-status');

            // Reset UI first
            requestContainer.classList.add('hidden');
            rematchBtn.classList.remove('hidden');
            rematchBtn.disabled = false;
            rematchBtn.innerText = '🔄 Pedir Revancha';
            statusText.classList.add('hidden');

            if (rematchRequestedBy) {
                if (rematchRequestedBy === sessionToken) {
                    // I requested it
                    rematchBtn.disabled = true;
                    rematchBtn.innerText = 'Esperando respuesta...';
                    statusText.innerText = 'Esperando a que el oponente acepte...';
                    statusText.classList.remove('hidden');
                    statusText.style.color = '#666';
                } else {
                    // Opponent requested it
                    requestContainer.classList.remove('hidden');
                    rematchBtn.classList.add('hidden');
                }
            }
        } else {
            document.getElementById('game-over-screen').classList.add('hidden');
        }

        // Update Local Stats
        if (isGameOver && winner) {
            const isWin = winner === sessionToken;
            updateStats(game.opponentName, isWin, roomCode);
        }
    },
);

// Update stats when game ends in real-time
socket.on('game_over', ({ reason, loser, winner }) => {
    if (game && game.roomCode) {
        const isWin = winner === sessionToken;
        const opponentName = game.opponentName || 'Oponente';
        updateStats(opponentName, isWin, game.roomCode);
        sendNotification(
            'Partida terminada',
            isWin ? '¡Ganaste! 🏆' : 'Perdiste esta vez 🥔',
            game.roomCode,
        );
    }
});

socket.on('error', (err) => {
    const msg = err.message || err || 'Ocurrió un error desconocido.';
    // Every server error today answers a join attempt made from the lobby.
    if (!lobbyScreen.classList.contains('hidden')) {
        showLobbyError(msg);
        return;
    }
    alert(msg);
});

socket.on('room_deleted', ({ roomCode }) => {
    console.log(`Room ${roomCode} was deleted by server.`);

    // If we are currently in this room, go back to lobby
    if (game && game.roomCode === roomCode) {
        alert('La sala ha expirado por inactividad.');
        gameScreen.classList.add('hidden');
        document.getElementById('game-over-screen').classList.add('hidden');
        lobbyScreen.classList.remove('hidden');
        game = null;

        // Clear URL params
        const url = new URL(window.location);
        url.searchParams.delete('room');
        window.history.pushState({}, '', url);
    } else {
        // Just show a toast/notification if we are in lobby
        // Simple alert for now, or a custom toast if we had one.
        // Since my_games_update will remove it from the list, maybe just a log is enough?
        // Let's use a non-intrusive notification if possible.
        // For now, let's rely on the list update visual cue, but log it.
        // Or if we want to be explicit:
        // sendNotification('Sala Expirada', `La sala ${roomCode} ha sido eliminada por inactividad.`);
    }

    socket.emit('get_my_games');
});

// Rematch Logic
socket.on('rematch_requested', () => {
    const requestContainer = document.getElementById('rematch-request-container');
    const rematchBtn = document.getElementById('rematch-btn');
    const statusText = document.getElementById('rematch-status');

    requestContainer.classList.remove('hidden');
    rematchBtn.classList.add('hidden'); // Hide "Ask for rematch" since opponent already asked
    statusText.classList.add('hidden');

    if (game) game.rematchRequestedBy = 'opponent'; // Mark as active

    sendNotification(
        '¡Revancha pedida!',
        `${game?.opponentName || 'Tu rival'} quiere la revancha.`,
        game?.roomCode,
    );
});

socket.on('rematch_rejected', () => {
    const statusText = document.getElementById('rematch-status');
    statusText.innerText = 'El oponente rechazó la revancha.';
    statusText.classList.remove('hidden');
    statusText.style.color = '#f44336';

    // Re-enable button? Or just leave it.
    document.getElementById('rematch-btn').disabled = false;
    document.getElementById('rematch-btn').innerText = 'Pedir Revancha';

    if (game) game.rematchRequestedBy = null;
});

socket.on('game_restarted', ({ roomCode, numbers, currentTurn }) => {
    // Ignore restarts for rooms other than the one on screen
    if (game && roomCode && game.roomCode !== roomCode) return;
    console.log('Game Restarted!', numbers);

    // Hide Game Over Screen
    document.getElementById('game-over-screen').classList.add('hidden');

    // Reset UI elements
    document.getElementById('rematch-request-container').classList.add('hidden');
    document.getElementById('rematch-status').classList.add('hidden');
    document.getElementById('rematch-btn').classList.remove('hidden');
    document.getElementById('rematch-btn').disabled = false;
    document.getElementById('rematch-btn').innerText = '🔄 Pedir Revancha';

    if (game) {
        // Reset local game state
        game.lines = [];
        game.numbers = [];
        game.winner = null;
        game.loser = null;
        game.rematchRequestedBy = null;
        game.startGame(numbers, currentTurn);
    }

    sendNotification('¡Revancha aceptada!', 'La partida vuelve a empezar.', game?.roomCode);
});

// UI Events
const restartBtn = document.getElementById('restart-btn');
restartBtn.addEventListener('click', () => {
    // Always soft leave: Just go back to lobby, don't leave the room so it stays in "My Games"
    // This allows accepting rematches later from the lobby.

    gameScreen.classList.add('hidden');
    document.getElementById('game-over-screen').classList.add('hidden');
    lobbyScreen.classList.remove('hidden');

    // Refresh list
    socket.emit('get_my_games');

    // Clear URL params
    const url = new URL(window.location);
    url.searchParams.delete('room');
    window.history.pushState({}, '', url);
});

const rematchBtn = document.getElementById('rematch-btn');
rematchBtn.addEventListener('click', () => {
    if (game && game.roomCode) {
        socket.emit('request_rematch', { roomCode: game.roomCode });
        rematchBtn.disabled = true;
        rematchBtn.innerText = 'Esperando respuesta...';

        if (game) game.rematchRequestedBy = sessionToken; // I requested it

        const statusText = document.getElementById('rematch-status');
        statusText.innerText = 'Esperando a que el oponente acepte...';
        statusText.classList.remove('hidden');
        statusText.style.color = '#666';
    }
});

document.getElementById('accept-rematch-btn').addEventListener('click', () => {
    if (game && game.roomCode) {
        socket.emit('respond_rematch', { roomCode: game.roomCode, accept: true });
    }
});

document.getElementById('reject-rematch-btn').addEventListener('click', () => {
    if (game && game.roomCode) {
        socket.emit('respond_rematch', { roomCode: game.roomCode, accept: false });
        document.getElementById('rematch-request-container').classList.add('hidden');
        document.getElementById('rematch-btn').classList.remove('hidden'); // Show request button again
        if (game) game.rematchRequestedBy = null;
    }
});

const exportBtn = document.getElementById('export-btn');

exportBtn.addEventListener('click', () => {
    if (game) {
        // Calculate Metadata
        const myName = usernameInput.value.trim() || 'Yo';
        const opponentName = game.opponentName || 'Oponente';

        let resultText = 'Juego Terminado';
        let resultColor = '#333';

        if (game.winner) {
            if (game.winner === sessionToken) {
                resultText = '¡GANASTE!';
                resultColor = '#27ae60'; // Green
            } else {
                resultText = 'PERDISTE';
                resultColor = '#c0392b'; // Red
            }
        }

        const footerUrl = window.location.href;

        // Prepare Player Objects
        const player1 = {
            name: myName,
            isWinner: game.winner ? game.winner === sessionToken : null,
        };

        const player2 = {
            name: opponentName,
            isWinner: game.winner ? game.winner !== sessionToken : null,
        };

        const dataUrl = game.exportToImage(player1, player2, resultText, resultColor, footerUrl);
        const link = document.createElement('a');
        link.download = `juego-papa-${new Date().toISOString().split('T')[0]}.png`;
        link.href = dataUrl;
        link.click();
    }
});

// Load Username
const savedUsername = localStorage.getItem('username');
if (savedUsername) {
    usernameInput.value = savedUsername;
}

createRoomBtn.addEventListener('click', () => {
    const username = usernameInput.value.trim();
    if (!username) {
        alert('Por favor ingresa un nombre');
        return;
    }
    const pointCount = parseInt(document.getElementById('point-count-select').value);
    localStorage.setItem('username', username);
    socket.emit('create_room', { username, pointCount });
});

joinRoomBtn.addEventListener('click', () => {
    const username = usernameInput.value.trim();
    const roomCode = roomCodeInput.value.trim();
    if (!username || !roomCode) {
        alert('Ingresa nombre y código de sala');
        return;
    }
    localStorage.setItem('username', username);
    clearLobbyError();
    // The game screen opens on `room_joined`; a refusal arrives as `error`.
    socket.emit('join_room', { username, roomCode });
});

const backToMenuBtn = document.getElementById('back-to-menu-btn');
const myGamesList = document.getElementById('my-games-list');

// Multi-game Events
socket.on('my_games_list', (games) => {
    myGamesList.innerHTML = '';
    if (games.length === 0) {
        myGamesList.innerHTML = '<p style="opacity: 0.6;">No tienes partidas activas.</p>';
        return;
    }

    // Sort games:
    // 1. My Turn
    // 2. Rematch Requested (by me or opponent)
    // 3. Waiting for Opponent
    // 4. Game Over (Completed)
    games.sort((a, b) => {
        const scoreA = getGameSortScore(a);
        const scoreB = getGameSortScore(b);
        return scoreB - scoreA; // Descending order
    });

    games.forEach((g) => {
        const div = document.createElement('div');
        div.className = 'game-item';
        div.style.cssText = `
            background: rgba(255,255,255,0.5); 
            padding: 10px; 
            border: 1px solid var(--text-color); 
            border-radius: 5px; 
            cursor: pointer; 
            display: flex; 
            justify-content: space-between; 
            align-items: center;
        `;

        let statusHtml = '';
        if (g.isGameOver) {
            if (g.rematchRequestedBy) {
                if (g.rematchRequestedBy === sessionToken) {
                    statusHtml =
                        '<span style="color: #666; font-style: italic;">Esperando revancha...</span>';
                } else {
                    statusHtml =
                        '<span style="color: var(--accent-color); font-weight: bold;">¡Revancha pedida!</span>';
                }
            } else {
                if (g.winner === sessionToken) {
                    statusHtml =
                        '<span style="color: #4caf50; font-weight: bold;">¡Ganaste!</span>';
                } else {
                    statusHtml = '<span style="color: #f44336; font-weight: bold;">Perdiste</span>';
                }
            }
        } else {
            statusHtml = g.isMyTurn
                ? '<span style="color: var(--accent-color); font-weight: bold;">¡Tu Turno!</span>'
                : 'Esperando...';
        }

        const rematchControls =
            g.isGameOver && g.rematchRequestedBy && g.rematchRequestedBy !== sessionToken
                ? `<button class="accept-rematch-btn primary-btn" style="font-size: 0.85rem; padding: 5px 10px;">✓ Aceptar</button>
                <button class="reject-rematch-btn secondary-btn" style="font-size: 0.85rem; padding: 5px 10px;">✗ Rechazar</button>`
                : '';
        div.innerHTML = `
            <div style="flex-grow: 1;">
                <span>Sala: <b>${g.roomCode}</b> vs ${g.opponentName}</span>
                <br>
                ${statusHtml}
            </div>
            ${rematchControls}
            <button class="delete-btn icon-btn" title="Abandonar Partida" style="margin-left: 10px; color: #999; padding: 5px;">
                <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path><line x1="10" y1="11" x2="10" y2="17"></line><line x1="14" y1="11" x2="14" y2="17"></line></svg>
            </button>
        `;

        // Click on item -> Enter Game
        div.addEventListener('click', (e) => {
            enterGame(g.roomCode, g.opponentName);
        });

        // Click on Delete -> Abandon Game
        const deleteBtn = div.querySelector('.delete-btn');
        deleteBtn.addEventListener('click', (e) => {
            e.stopPropagation(); // Don't trigger enterGame
            if (
                confirm(
                    `¿Estás seguro que quieres abandonar la sala ${g.roomCode}? Se borrará de tu lista.`,
                )
            ) {
                socket.emit('leave_room', { roomCode: g.roomCode });
                // Optimistic removal
                div.remove();
                if (myGamesList.children.length === 0) {
                    myGamesList.innerHTML =
                        '<p style="opacity: 0.6;">No tienes partidas activas.</p>';
                }
            }
        });

        // Inline rematch response (pending request from the opponent)
        const acceptRematchBtn = div.querySelector('.accept-rematch-btn');
        if (acceptRematchBtn) {
            acceptRematchBtn.addEventListener('click', (e) => {
                e.stopPropagation(); // Don't trigger enterGame
                socket.emit('respond_rematch', { roomCode: g.roomCode, accept: true });
                enterGame(g.roomCode, g.opponentName);
            });
        }

        const rejectRematchBtn = div.querySelector('.reject-rematch-btn');
        if (rejectRematchBtn) {
            rejectRematchBtn.addEventListener('click', (e) => {
                e.stopPropagation(); // Don't trigger enterGame
                socket.emit('respond_rematch', { roomCode: g.roomCode, accept: false });
            });
        }

        myGamesList.appendChild(div);
    });
});

socket.on('my_games_update', () => {
    socket.emit('get_my_games');
});

backToMenuBtn.addEventListener('click', () => {
    gameScreen.classList.add('hidden');
    lobbyScreen.classList.remove('hidden');

    // Clear URL params to prevent auto-join on refresh
    const url = new URL(window.location);
    url.searchParams.delete('room');
    window.history.pushState({}, '', url);

    game = null; // Clear current game instance to avoid conflicts? Or keep it?
    // Better to clear it or pause it.
    inviteHint.classList.add('hidden');
    roomPlayerCount = 0;
    socket.emit('get_my_games'); // Refresh list
});

function enterGame(roomCode, opponentName = null) {
    lobbyScreen.classList.add('hidden');
    gameScreen.classList.remove('hidden');
    maybeShowTutorial();
    roomCodeDisplay.innerText = roomCode;

    const canvas = document.getElementById('game-canvas');
    const username = usernameInput.value.trim();

    // Request full state for this game
    socket.emit('request_game_sync', { roomCode });

    // Initialize Game with Socket (Wait for sync to populate data)
    if (!game) {
        game = new Game(canvas, username, roomCode, socket, sessionToken);
    } else {
        game.roomCode = roomCode;
        game.username = username;
        game.socket = socket;
    }

    window.game = game; // Expose for E2E

    // Only clear if it's a DIFFERENT room (or if we want to force reset)
    // If it's the same room, we might be reconnecting, so keep data until sync arrives
    if (game.roomCode !== roomCode) {
        game.lines = [];
        game.numbers = [];
    }
    requestAnimationFrame(() => game.resizeCanvas());

    if (opponentName) {
        game.opponentName = opponentName;
    }

    setTimeout(() => {
        if (game) game.resizeCanvas();
    }, 100);
}

function getGameSortScore(g) {
    if (g.isGameOver) {
        if (g.rematchRequestedBy) {
            if (g.rematchRequestedBy !== sessionToken) return 3; // Opponent asked for rematch (High priority!)
            return 2; // I asked for rematch
        }
        return 0; // Just finished
    }
    if (g.isMyTurn) return 4; // My turn (Highest priority for active games)
    return 1; // Waiting for opponent
}

// --- Local Statistics ---

function loadStats() {
    const stored = localStorage.getItem('papa_online_stats');
    if (stored) {
        return JSON.parse(stored);
    }
    return {
        totalWins: 0,
        totalLosses: 0,
        opponents: {}, // { "Name": { wins: 0, losses: 0 } }
        processedGames: [], // List of roomCodes
    };
}

function saveStats(stats) {
    localStorage.setItem('papa_online_stats', JSON.stringify(stats));
}

function updateStats(opponentName, isWin, roomCode) {
    const stats = loadStats();

    // Prevent double counting
    if (stats.processedGames.includes(roomCode)) {
        return;
    }

    // Ignore invalid opponents (single player sessions that ended/reset)
    if (!opponentName || opponentName === 'Oponente' || opponentName === 'Esperando...') {
        console.log('Stats ignored: No valid opponent joined');
        return;
    }

    stats.processedGames.push(roomCode);

    // Update Totals
    if (isWin) {
        stats.totalWins++;
    } else {
        stats.totalLosses++;
    }

    // Update Opponent Stats
    if (!opponentName) opponentName = 'Desconocido';

    if (!stats.opponents[opponentName]) {
        stats.opponents[opponentName] = { wins: 0, losses: 0 };
    }

    if (isWin) {
        stats.opponents[opponentName].wins++;
    } else {
        stats.opponents[opponentName].losses++;
    }

    saveStats(stats);
    console.log('Stats updated:', stats);
}

function showStats() {
    const stats = loadStats();
    const statsScreen = document.getElementById('stats-screen');
    const list = document.getElementById('stats-list');

    document.getElementById('total-wins').innerText = stats.totalWins;
    document.getElementById('total-losses').innerText = stats.totalLosses;

    list.innerHTML = '';

    // Sort opponents by total games played
    const sortedOpponents = Object.entries(stats.opponents).sort((a, b) => {
        const totalA = a[1].wins + a[1].losses;
        const totalB = b[1].wins + b[1].losses;
        return totalB - totalA;
    });

    if (sortedOpponents.length === 0) {
        list.innerHTML =
            '<div style="text-align: center; padding: 20px; color: #666;">Aún no hay estadísticas.</div>';
    } else {
        sortedOpponents.forEach(([name, data]) => {
            const item = document.createElement('div');
            item.className = 'stats-item';
            item.innerHTML = `
                <span class="stats-name">${name}</span>
                <span class="stats-score">
                    <span style="color: #4caf50;">${data.wins} 🏆</span> - 
                    <span style="color: #f44336;">${data.losses} 💔</span>
                </span>
            `;
            list.appendChild(item);
        });
    }

    lobbyScreen.classList.add('hidden');
    statsScreen.classList.remove('hidden');
}

document.getElementById('stats-btn').addEventListener('click', showStats);
document.getElementById('close-stats-btn').addEventListener('click', () => {
    document.getElementById('stats-screen').classList.add('hidden');
    lobbyScreen.classList.remove('hidden');
});
