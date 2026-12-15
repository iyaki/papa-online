/**
 * Papa Online Server - Integration Tests
 *
 * These tests use the actual server and test real Socket.IO communication
 */

const { spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');

const { io: Client } = require('socket.io-client');
const { server, io, rooms, playerSessions, saveState, loadState } = require('./server');

describe('Papa Online Server - Integration Tests', () => {
    let clientSocket1, clientSocket2;
    let httpServerAddr;

    beforeAll((done) => {
        server.listen(() => {
            const port = server.address().port;
            console.log(`Test server running on port ${port}`);
            httpServerAddr = { port };
            done();
        });
    });

    afterAll((done) => {
        io.close();
        server.close(done);
    });

    afterEach(() => {
        if (clientSocket1) {
            clientSocket1.close();
        }
        if (clientSocket2) {
            clientSocket2.close();
        }
        // Cleanup rooms
        for (const key in rooms) {
            delete rooms[key];
        }
    });

    test('should connect client with authentication token', (done) => {
        clientSocket1 = Client(`http://localhost:${httpServerAddr.port}`, {
            auth: { token: 'test-token-1' },
        });

        clientSocket1.on('connect', () => {
            expect(clientSocket1.connected).toBe(true);
            done();
        });
    });

    test('should create a room and receive game_start event', (done) => {
        clientSocket1 = Client(`http://localhost:${httpServerAddr.port}`, {
            auth: { token: 'test-token-create' },
        });

        clientSocket1.on('connect', () => {
            clientSocket1.emit('create_room', {
                username: 'TestPlayer1',
                pointCount: 20,
            });
        });

        clientSocket1.on('room_created', (data) => {
            expect(data).toHaveProperty('roomCode');
            expect(data.roomCode).toHaveLength(6);
        });

        clientSocket1.on('game_start', (data) => {
            expect(data).toHaveProperty('numbers');
            expect(data).toHaveProperty('currentTurn');
            expect(data.numbers).toHaveLength(20);
            done();
        });
    }, 10000);

    test('should allow second player to join room', (done) => {
        let roomCode;
        let readyCount = 0;

        clientSocket1 = Client(`http://localhost:${httpServerAddr.port}`, {
            auth: { token: 'test-token-join-1' },
            autoConnect: false,
        });

        clientSocket2 = Client(`http://localhost:${httpServerAddr.port}`, {
            auth: { token: 'test-token-join-2' },
            autoConnect: false,
        });

        const checkReady = () => {
            readyCount++;
            if (readyCount === 2) {
                done();
            }
        };

        // Player 1 gets game_start when creating
        clientSocket1.on('game_start', () => {
            checkReady();
        });

        // Player 2 gets game_sync when joining
        clientSocket2.on('game_sync', (data) => {
            expect(data).toHaveProperty('numbers');
            expect(data).toHaveProperty('currentTurn');
            checkReady();
        });

        clientSocket1.on('room_created', (data) => {
            roomCode = data.roomCode;
            // Connect second client only after room is created
            clientSocket2.connect();
        });

        clientSocket2.on('connect', () => {
            if (roomCode) {
                clientSocket2.emit('join_room', {
                    roomCode,
                    username: 'Player2',
                });
            }
        });

        clientSocket1.on('connect', () => {
            clientSocket1.emit('create_room', {
                username: 'Player1',
                pointCount: 10,
            });
        });

        // Now connect the first client
        clientSocket1.connect();
    }, 10000);

    test('should handle turn-based moves correctly', (done) => {
        let roomCode;
        let bothReady = false;

        clientSocket1 = Client(`http://localhost:${httpServerAddr.port}`, {
            auth: { token: 'test-token-turn-1' },
            autoConnect: false,
        });

        clientSocket2 = Client(`http://localhost:${httpServerAddr.port}`, {
            auth: { token: 'test-token-turn-2' },
            autoConnect: false,
        });

        let receivedMoves = 0;
        const handleMove = (data) => {
            // Ignore the initial move_made with null line sent when player 2 joins
            if (!data.line) return;

            expect(data).toHaveProperty('line');
            expect(data).toHaveProperty('nextNumber', 2);
            receivedMoves++;
            if (receivedMoves === 2) done();
        };

        clientSocket1.on('move_made', handleMove);
        clientSocket2.on('move_made', handleMove);

        clientSocket1.on('room_created', (data) => {
            roomCode = data.roomCode;
            clientSocket2.connect();
        });

        // Player 1 gets game_start when creating
        clientSocket1.on('game_start', () => {
            if (bothReady) {
                // Both ready, make a move
                setTimeout(() => {
                    clientSocket1.emit('submit_move', {
                        roomCode,
                        line: [
                            { x: 100, y: 100 },
                            { x: 150, y: 150 },
                        ],
                    });
                }, 100);
            }
        });

        // Player 2 gets game_sync when joining
        clientSocket2.on('game_sync', () => {
            bothReady = true;
            // Trigger the move from player 1
            setTimeout(() => {
                clientSocket1.emit('submit_move', {
                    roomCode,
                    line: [
                        { x: 100, y: 100 },
                        { x: 150, y: 150 },
                    ],
                });
            }, 100);
        });

        clientSocket2.on('connect', () => {
            if (roomCode) {
                clientSocket2.emit('join_room', {
                    roomCode,
                    username: 'TurnPlayer2',
                });
            }
        });

        clientSocket1.on('connect', () => {
            clientSocket1.emit('create_room', {
                username: 'TurnPlayer1',
                pointCount: 5,
            });
        });

        clientSocket1.connect();
    }, 10000);

    test('should handle game over correctly', (done) => {
        let roomCode;

        clientSocket1 = Client(`http://localhost:${httpServerAddr.port}`, {
            auth: { token: 'test-token-gameover-1' },
            autoConnect: false,
        });

        clientSocket2 = Client(`http://localhost:${httpServerAddr.port}`, {
            auth: { token: 'test-token-gameover-2' },
            autoConnect: false,
        });

        let gameOverCount = 0;
        const handleGameOver = (data) => {
            expect(data).toHaveProperty('reason', 'Línea cruzada');
            expect(data).toHaveProperty('loser');
            expect(data).toHaveProperty('winner');
            gameOverCount++;
            if (gameOverCount === 2) done();
        };

        clientSocket1.on('game_over', handleGameOver);
        clientSocket2.on('game_over', handleGameOver);

        clientSocket1.on('room_created', (data) => {
            roomCode = data.roomCode;
            clientSocket2.connect();
        });

        // Player 1 gets game_start
        clientSocket1.on('game_start', () => {
            // Wait for player 2 to be ready
        });

        // Player 2 gets game_sync, trigger game over
        clientSocket2.on('game_sync', () => {
            setTimeout(() => {
                clientSocket1.emit('game_over', {
                    roomCode,
                    reason: 'Línea cruzada',
                });
            }, 100);
        });

        clientSocket2.on('connect', () => {
            if (roomCode) {
                clientSocket2.emit('join_room', {
                    roomCode,
                    username: 'GameOverPlayer2',
                });
            }
        });

        clientSocket1.on('connect', () => {
            clientSocket1.emit('create_room', {
                username: 'GameOverPlayer1',
                pointCount: 5,
            });
        });

        clientSocket1.connect();
    }, 10000);

    test('should handle surrender (leave_room)', (done) => {
        let roomCode;

        clientSocket1 = Client(`http://localhost:${httpServerAddr.port}`, {
            auth: { token: 'test-token-surrender-1' },
            autoConnect: false,
        });

        clientSocket2 = Client(`http://localhost:${httpServerAddr.port}`, {
            auth: { token: 'test-token-surrender-2' },
            autoConnect: false,
        });

        clientSocket1.on('room_created', (data) => {
            roomCode = data.roomCode;
            clientSocket2.connect();
        });

        clientSocket2.on('player_left', (data) => {
            expect(data).toHaveProperty('playerId');
            done();
        });

        // Player 2 gets game_sync, then player 1 leaves
        clientSocket2.on('game_sync', () => {
            // Player 1 leaves
            clientSocket1.emit('leave_room', { roomCode });
        });

        clientSocket2.on('connect', () => {
            if (roomCode) {
                clientSocket2.emit('join_room', {
                    roomCode,
                    username: 'SurrenderPlayer2',
                });
            }
        });

        clientSocket1.on('connect', () => {
            clientSocket1.emit('create_room', {
                username: 'SurrenderPlayer1',
                pointCount: 5,
            });
        });

        clientSocket1.connect();
    }, 10000);

    test('should return my games list', (done) => {
        clientSocket1 = Client(`http://localhost:${httpServerAddr.port}`, {
            auth: { token: 'test-token-mygames' },
            autoConnect: false,
        });

        // Server pushes my_games_list on create_room AND on get_my_games;
        // resolve on the first non-empty list only (CI-timing dependent otherwise)
        let resolved = false;
        clientSocket1.on('my_games_list', (games) => {
            if (resolved || games.length === 0) return;
            resolved = true;
            expect(games[0]).toHaveProperty('roomCode');
            expect(games[0]).toHaveProperty('opponentName');
            done();
        });

        clientSocket1.on('room_created', () => {
            // Request games list
            clientSocket1.emit('get_my_games');
        });

        clientSocket1.on('connect', () => {
            clientSocket1.emit('create_room', {
                username: 'MyGamesPlayer',
                pointCount: 5,
            });
        });

        clientSocket1.connect();
    }, 10000);

    test('rematch > emits game_restarted with roomCode, regenerated numbers, and currentTurn set to the accepting player', (done) => {
        let roomCode;
        let originalNumbersLength = 0;

        clientSocket1 = Client(`http://localhost:${httpServerAddr.port}`, {
            auth: { token: 'test-token-rematch-1' },
            autoConnect: false,
        });

        clientSocket2 = Client(`http://localhost:${httpServerAddr.port}`, {
            auth: { token: 'test-token-rematch-2' },
            autoConnect: false,
        });

        clientSocket1.on('game_start', (data) => {
            originalNumbersLength = data.numbers.length;
        });

        // Once the game is over, P1 requests a rematch
        clientSocket1.on('game_over', () => {
            clientSocket1.emit('request_rematch', { roomCode });
        });

        // P2 accepts
        clientSocket2.on('rematch_requested', () => {
            clientSocket2.emit('respond_rematch', { roomCode, accept: true });
        });

        let restartCount = 0;
        const handleRestart = (data) => {
            expect(data).toHaveProperty('roomCode', roomCode);
            expect(Array.isArray(data.numbers)).toBe(true);
            expect(data.numbers).toHaveLength(originalNumbersLength);
            expect(data).toHaveProperty('currentTurn', clientSocket2.id);
            restartCount++;
            if (restartCount === 2) done();
        };

        clientSocket1.on('game_restarted', handleRestart);
        clientSocket2.on('game_restarted', handleRestart);

        clientSocket1.on('room_created', (data) => {
            roomCode = data.roomCode;
            clientSocket2.connect();
        });

        // Player 2 gets game_sync, then trigger game over
        clientSocket2.on('game_sync', () => {
            setTimeout(() => {
                clientSocket1.emit('game_over', {
                    roomCode,
                    reason: 'Línea cruzada',
                });
            }, 100);
        });

        clientSocket2.on('connect', () => {
            if (roomCode) {
                clientSocket2.emit('join_room', {
                    roomCode,
                    username: 'RematchPlayer2',
                });
            }
        });

        clientSocket1.on('connect', () => {
            clientSocket1.emit('create_room', {
                username: 'RematchPlayer1',
                pointCount: 5,
            });
        });

        clientSocket1.connect();
    }, 10000);
    describe('Versioning and cache headers', () => {
        test('GET /api/version returns version identity JSON', async () => {
            const res = await fetch(`http://localhost:${httpServerAddr.port}/api/version`);
            expect(res.status).toBe(200);
            const body = await res.json();
            expect(typeof body.version).toBe('string');
            expect(body.version.length).toBeGreaterThan(0);
            expect('builtAt' in body).toBe(true);
        });

        test('GET /api/version reflects APP_VERSION/APP_BUILT_AT set at request time', async () => {
            process.env.APP_VERSION = 'testsha';
            process.env.APP_BUILT_AT = '2026-09-14T21:05:00Z';
            try {
                const res = await fetch(`http://localhost:${httpServerAddr.port}/api/version`);
                expect(await res.json()).toEqual({
                    version: 'testsha',
                    builtAt: '2026-09-14T21:05:00Z',
                });
            } finally {
                delete process.env.APP_VERSION;
                delete process.env.APP_BUILT_AT;
            }
        });

        test('GET / serves HTML with substituted version, no-cache, and versioned asset URLs', async () => {
            process.env.APP_VERSION = 'testsha';
            try {
                const res = await fetch(`http://localhost:${httpServerAddr.port}/`);
                expect(res.status).toBe(200);
                expect(res.headers.get('cache-control')).toBe('no-cache');
                const html = await res.text();
                expect(html).toContain('/v/testsha/main.js');
                expect(html).toContain('/v/testsha/style.css');
                expect(html).toContain('Versión: testsha');
                expect(html).not.toContain('__APP_VERSION__');
            } finally {
                delete process.env.APP_VERSION;
            }
        });

        test('GET /v/<version>/ assets serve with immutable caching', async () => {
            for (const asset of ['main.js', 'style.css', 'game.js', 'collision.js']) {
                const res = await fetch(
                    `http://localhost:${httpServerAddr.port}/v/testsha/${asset}`,
                );
                expect(res.status).toBe(200);
                expect(res.headers.get('cache-control')).toBe(
                    'public, max-age=31536000, immutable',
                );
            }
        });

        test('root /main.js legacy path still serves with no-cache', async () => {
            const res = await fetch(`http://localhost:${httpServerAddr.port}/main.js`);
            expect(res.status).toBe(200);
            expect(res.headers.get('cache-control')).toBe('no-cache');
        });

        test('GET /v/<version>/unknown.js returns 404', async () => {
            const res = await fetch(`http://localhost:${httpServerAddr.port}/v/testsha/nope.js`);
            expect(res.status).toBe(404);
        });
    });

    describe('state persistence', () => {
        test('saveState then loadState restores rooms and sessions in place and consumes the file', () => {
            const file = path.join(os.tmpdir(), 'papa-state-roundtrip.json');
            rooms.ZZZ999 = {
                players: [{ id: 's1', username: 'P1', token: 't1' }],
                numbers: [],
                lines: [],
                currentNumber: 3,
                currentTurn: 's1',
                lastActivity: Date.now(), // recent, or scheduleCleanup deletes it on load
            };
            playerSessions.t1 = { username: 'P1', rooms: ['ZZZ999'] };
            saveState(file);
            delete rooms.ZZZ999;
            delete playerSessions.t1;

            loadState(file);

            expect(rooms.ZZZ999.currentNumber).toBe(3);
            expect(rooms.ZZZ999.players[0].token).toBe('t1');
            expect(playerSessions.t1.rooms).toEqual(['ZZZ999']);
            expect(fs.existsSync(file)).toBe(false);
            delete playerSessions.t1;
        });

        test('loadState ignores a missing or unreadable state file', () => {
            const file = path.join(os.tmpdir(), 'papa-state-unreadable.json');
            loadState(file);
            fs.writeFileSync(file, '{not json');

            expect(() => loadState(file)).not.toThrow();
            expect(rooms).toEqual({});
            expect(fs.existsSync(file)).toBe(false);
        });

        test('games survive a SIGTERM restart', async () => {
            const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'papa-state-'));
            const stateFile = path.join(dir, 'state.json');
            const port = await new Promise((resolve) => {
                const probe = net.createServer();
                probe.listen(0, () => {
                    const { port: free } = probe.address();
                    probe.close(() => resolve(free));
                });
            });
            const boot = () =>
                spawn(process.execPath, ['server.js'], {
                    cwd: __dirname,
                    env: { ...process.env, PORT: String(port), STATE_FILE: stateFile },
                    stdio: 'inherit',
                });
            const waitUp = () =>
                new Promise((resolve, reject) => {
                    const attempt = (tries) =>
                        http
                            .get(`http://localhost:${port}/api/version`, (res) => {
                                res.resume();
                                resolve();
                            })
                            .on('error', () =>
                                tries > 50
                                    ? reject(new Error('server did not start'))
                                    : setTimeout(() => attempt(tries + 1), 100),
                            );
                    attempt(0);
                });
            const stopped = (child) => new Promise((resolve) => child.on('exit', resolve));

            // First life: create a game, then stop the process the way Docker does.
            let child = boot();
            await waitUp();
            const first = Client(`http://localhost:${port}`, { auth: { token: 'restart-token' } });
            const roomCode = await new Promise((resolve) => {
                first.on('connect', () =>
                    first.emit('create_room', { username: 'P1', pointCount: 10 }),
                );
                first.on('room_created', ({ roomCode }) => resolve(roomCode));
            });
            first.close();
            const firstExit = stopped(child);
            child.kill('SIGTERM');
            expect(await firstExit).toBe(0);
            const saved = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
            expect(saved.rooms[roomCode].players[0].token).toBe('restart-token');

            // Second life: same token re-attaches and can still move.
            child = boot();
            try {
                await waitUp();
                const second = Client(`http://localhost:${port}`, {
                    auth: { token: 'restart-token' },
                    autoConnect: false,
                });
                const games = await new Promise((resolve) => {
                    second.on('my_games_list', resolve);
                    second.connect();
                });
                expect(games.map((g) => g.roomCode)).toEqual([roomCode]);
                const move = await new Promise((resolve) => {
                    second.on('move_made', resolve);
                    second.emit('submit_move', {
                        roomCode,
                        line: [
                            [0, 0],
                            [1, 1],
                        ],
                    });
                });
                expect(move.nextNumber).toBe(2);
                second.close();
            } finally {
                const secondExit = stopped(child);
                child.kill('SIGTERM');
                await secondExit;
                fs.rmSync(dir, { recursive: true, force: true });
            }
        });
    });
});
