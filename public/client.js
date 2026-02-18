(() => {
    const socket = io();

    // ── DOM Elements ──
    const $ = id => document.getElementById(id);

    const lobbyScreen = $('lobbyScreen');
    const waitingScreen = $('waitingScreen');
    const gameScreen = $('gameScreen');
    const resultScreen = $('resultScreen');

    const playerNameInput = $('playerNameInput');
    const createRoomBtn = $('createRoomBtn');
    const roomIdInput = $('roomIdInput');
    const joinRoomBtn = $('joinRoomBtn');

    const roomIdDisplay = $('roomIdDisplay');
    const copyRoomIdBtn = $('copyRoomIdBtn');
    const playersList = $('playersList');
    const rulesSection = $('rulesSection');
    const cardCountInfo = $('cardCountInfo');
    const startGameBtn = $('startGameBtn');
    const leaveRoomBtn = $('leaveRoomBtn');

    const playersBar = $('playersBar');
    const fieldSuits = $('fieldSuits');
    const handCards = $('handCards');
    const handCountLabel = $('handCountLabel');
    const passBtn = $('passBtn');
    const cancelPassBtn = $('cancelPassBtn');
    const passModeInfo = $('passModeInfo');
    const yourTurnNotify = $('yourTurnNotify');
    const passOverlay = $('passOverlay');
    const passText = $('passText');

    const resultNotices = $('resultNotices');
    const resultBoxes = $('resultBoxes');
    const cumulativeBody = $('cumulativeBody');
    const rematchBtn = $('rematchBtn');
    const backToLobbyBtn = $('backToLobbyBtn');
    const rematchStatus = $('rematchStatus');

    const chatBox = $('chatBox');
    const chatHeader = $('chatHeader');
    const chatMinBtn = $('chatMinBtn');
    const chatMessages = $('chatMessages');
    const chatInput = $('chatInput');
    const chatSendBtn = $('chatSendBtn');

    // ── State ──
    let myId = null;
    let currentRoomId = null;
    let isHost = false;
    let gameState = null;
    let passMode = false;
    let playerCount = 0;

    const SUIT_SYMBOLS = { hearts: '♥', diamonds: '♦', clubs: '♣', spades: '♠' };
    const SUIT_NAMES = { hearts: 'ハート', diamonds: 'ダイヤ', clubs: 'クラブ', spades: 'スペード' };
    const ALL_SUITS = ['hearts', 'diamonds', 'clubs', 'spades'];
    const ALL_RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
    const RANK_ORDER = { 'A': 1, '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7, '8': 8, '9': 9, '10': 10, 'J': 11, 'Q': 12, 'K': 13 };

    function isRed(suit) { return suit === 'hearts' || suit === 'diamonds'; }
    function cardId(card) { return `${card.suit}_${card.rank}`; }

    // ── Screen Management ──
    function showScreen(screen) {
        [lobbyScreen, waitingScreen, gameScreen, resultScreen].forEach(s => s.classList.add('hidden'));
        screen.classList.remove('hidden');

        // Show/hide chat
        if (screen === gameScreen || screen === resultScreen) {
            chatBox.classList.remove('hidden');
        } else {
            chatBox.classList.add('hidden');
        }
    }

    // ── Lobby ──
    createRoomBtn.addEventListener('click', () => {
        const name = playerNameInput.value.trim();
        if (!name) return playerNameInput.focus();
        socket.emit('createRoom', name);
    });

    joinRoomBtn.addEventListener('click', () => {
        const name = playerNameInput.value.trim();
        const roomId = roomIdInput.value.trim().toUpperCase();
        if (!name) return playerNameInput.focus();
        if (!roomId) return roomIdInput.focus();
        socket.emit('joinRoom', { name, roomId });
    });

    roomIdInput.addEventListener('keypress', e => {
        if (e.key === 'Enter') joinRoomBtn.click();
    });
    playerNameInput.addEventListener('keypress', e => {
        if (e.key === 'Enter') createRoomBtn.click();
    });

    // ── Room Created ──
    socket.on('roomCreated', (state) => {
        myId = socket.id;
        currentRoomId = state.roomId;
        isHost = true;
        showScreen(waitingScreen);
        updateWaitingRoom(state);
    });

    // ── Room Updated ──
    socket.on('roomUpdated', (state) => {
        myId = socket.id;
        if (!currentRoomId) currentRoomId = state.roomId;
        const me = state.players.find(p => p.id === myId);
        isHost = me && me.isHost;
        playerCount = state.players.length;
        showScreen(waitingScreen);
        updateWaitingRoom(state);
    });

    // ── Copy Room ID ──
    copyRoomIdBtn.addEventListener('click', () => {
        navigator.clipboard.writeText(currentRoomId).then(() => {
            copyRoomIdBtn.textContent = '✓ コピー済み';
            setTimeout(() => { copyRoomIdBtn.textContent = '📋 コピー'; }, 2000);
        });
    });

    // ── Update Waiting Room ──
    function updateWaitingRoom(state) {
        roomIdDisplay.textContent = state.roomId;
        playerCount = state.players.length;

        playersList.innerHTML = state.players.map(p => `
      <li>
        <span class="player-name">${escapeHtml(p.name)}</span>
        ${p.isHost ? '<span class="host-badge">HOST</span>' : ''}
      </li>
    `).join('');

        // Rules section (only host can edit, but all see)
        updateRulesDisplay(state.rules, state.cardCount);

        // Enable/disable checkboxes based on host
        const checkboxes = rulesSection.querySelectorAll('input[type="checkbox"]');
        checkboxes.forEach(cb => cb.disabled = !isHost);

        // Start button
        if (isHost && state.players.length >= 2) {
            startGameBtn.style.display = '';
        } else {
            startGameBtn.style.display = 'none';
        }
    }

    function updateRulesDisplay(rules, cardCount) {
        // Sync checkboxes
        document.querySelectorAll('#suitCheckboxes input').forEach(cb => {
            cb.checked = rules.suits[cb.dataset.suit];
        });
        document.querySelectorAll('#rankCheckboxes input').forEach(cb => {
            cb.checked = rules.ranks[cb.dataset.rank];
        });

        // Card count info
        const divisible = playerCount > 0 && cardCount % playerCount === 0;
        cardCountInfo.className = 'card-count-info ' + (divisible ? 'valid' : 'invalid');
        if (playerCount > 0) {
            cardCountInfo.textContent = divisible
                ? `✓ カード${cardCount}枚 ÷ ${playerCount}人 = ${cardCount / playerCount}枚ずつ`
                : `✗ 開始不可（カード${cardCount}枚 → ${playerCount}人で割り切れません）`;
        } else {
            cardCountInfo.textContent = `カード${cardCount}枚`;
        }

        // Disable start button if not divisible
        startGameBtn.disabled = !divisible;
    }

    // ── Rules Change (host) ──
    rulesSection.addEventListener('change', () => {
        if (!isHost) return;
        const rules = {
            suits: {},
            ranks: { '7': true }
        };
        document.querySelectorAll('#suitCheckboxes input').forEach(cb => {
            rules.suits[cb.dataset.suit] = cb.checked;
        });
        document.querySelectorAll('#rankCheckboxes input').forEach(cb => {
            rules.ranks[cb.dataset.rank] = cb.checked;
        });
        rules.ranks['7'] = true;
        socket.emit('updateRules', rules);
    });

    // ── Start Game ──
    startGameBtn.addEventListener('click', () => {
        socket.emit('startGame');
    });

    // ── Leave Room ──
    leaveRoomBtn.addEventListener('click', () => {
        socket.emit('returnToLobby');
        currentRoomId = null;
        isHost = false;
        showScreen(lobbyScreen);
    });

    // ── Game Started ──
    socket.on('gameStarted', (state) => {
        gameState = state;
        passMode = false;
        showScreen(gameScreen);
        renderGame();
    });

    // ── Game State Update ──
    socket.on('gameStateUpdate', (state) => {
        gameState = state;
        if (passMode && gameState.currentTurn !== socket.id) {
            passMode = false;
        }
        renderGame();
    });

    // ── Card Played ──
    socket.on('cardPlayed', (data) => {
        // Re-render triggered by gameStateUpdate
    });

    // ── Player Passed ──
    socket.on('playerPassed', (data) => {
        showPassOverlay(data.playerName);
    });

    // ── Player Finished ──
    socket.on('playerFinished', (data) => {
        // Handled via state update
    });

    // ── Render Game ──
    function renderGame() {
        if (!gameState) return;
        const isMyTurn = gameState.currentTurn === socket.id;

        // Players bar
        playersBar.innerHTML = gameState.players.map(p => {
            const isCurrent = p.id === gameState.currentTurn;
            const classes = ['player-box'];
            if (isCurrent) classes.push('current-turn');
            if (p.finished) classes.push('finished-player');
            return `
        <div class="${classes.join(' ')}">
          <div class="pb-name">${escapeHtml(p.name)}${p.id === socket.id ? ' (あなた)' : ''}</div>
          <div class="pb-info">
            手札: ${p.handCount} | 
            <span class="facedown-count">伏せ: ${p.facedownCount}</span>
            ${p.finished ? ' ✓上がり' : ''}
          </div>
        </div>
      `;
        }).join('');

        // Your turn notification
        if (isMyTurn && !gameState.players.find(p => p.id === socket.id)?.finished) {
            yourTurnNotify.classList.remove('hidden');
        } else {
            yourTurnNotify.classList.add('hidden');
        }

        // Field
        renderField();

        // Hand
        renderHand(isMyTurn);

        // Pass button
        const myPlayable = gameState.playableIds || [];
        const mePlayer = gameState.players.find(p => p.id === socket.id);
        const canPass = isMyTurn && myPlayable.length === 0 && mePlayer && !mePlayer.finished;

        if (passMode) {
            passBtn.style.display = 'none';
            cancelPassBtn.style.display = '';
            passModeInfo.classList.remove('hidden');
        } else {
            passBtn.style.display = '';
            cancelPassBtn.style.display = 'none';
            passModeInfo.classList.add('hidden');
            passBtn.disabled = !canPass;
        }
    }

    function renderField() {
        const field = gameState.field;
        fieldSuits.innerHTML = '';

        for (const suit of ALL_SUITS) {
            if (!field[suit]) continue;
            const suitData = field[suit];
            const row = document.createElement('div');
            row.className = 'field-suit-row';

            const label = document.createElement('div');
            label.className = 'suit-label ' + (isRed(suit) ? 'red' : 'black');
            label.textContent = SUIT_SYMBOLS[suit];
            row.appendChild(label);

            const cardsDiv = document.createElement('div');
            cardsDiv.className = 'field-cards';

            // Show all 13 positions (A through K)
            for (let i = 1; i <= 13; i++) {
                const placed = suitData.placed.includes(i);
                const rankLabel = ALL_RANKS[i - 1];
                const fc = document.createElement('div');
                fc.className = 'field-card ' + (placed ? 'placed ' + (isRed(suit) ? 'red' : 'black') : 'empty');
                fc.textContent = placed ? rankLabel : '';
                cardsDiv.appendChild(fc);
            }

            row.appendChild(cardsDiv);
            fieldSuits.appendChild(row);
        }
    }

    function renderHand(isMyTurn) {
        const hand = gameState.hand || [];
        const playableIds = gameState.playableIds || [];
        handCountLabel.textContent = `(${hand.length}枚)`;

        handCards.innerHTML = '';
        // Sort hand by suit then rank
        const sorted = [...hand].sort((a, b) => {
            const suitOrder = ALL_SUITS.indexOf(a.suit) - ALL_SUITS.indexOf(b.suit);
            if (suitOrder !== 0) return suitOrder;
            return RANK_ORDER[a.rank] - RANK_ORDER[b.rank];
        });

        for (const card of sorted) {
            const cid = cardId(card);
            const isPlayable = isMyTurn && playableIds.includes(cid);
            const div = document.createElement('div');

            let classes = 'hand-card ' + (isRed(card.suit) ? 'red' : 'black');
            if (passMode) {
                classes += ' pass-select';
            } else if (isPlayable) {
                classes += ' playable';
            } else if (!isMyTurn || !isPlayable) {
                classes += ' disabled';
            }
            div.className = classes;

            div.innerHTML = `
        <div class="card-rank">${card.rank}</div>
        <div class="card-suit">${SUIT_SYMBOLS[card.suit]}</div>
      `;

            div.addEventListener('click', () => {
                if (passMode) {
                    // Select this card as facedown
                    socket.emit('pass', { suit: card.suit, rank: card.rank });
                    passMode = false;
                    return;
                }
                if (isPlayable && isMyTurn) {
                    socket.emit('playCard', { suit: card.suit, rank: card.rank });
                }
            });

            handCards.appendChild(div);
        }
    }

    // ── Pass Button ──
    passBtn.addEventListener('click', () => {
        passMode = true;
        renderGame();
    });
    cancelPassBtn.addEventListener('click', () => {
        passMode = false;
        renderGame();
    });

    // ── Pass Overlay ──
    function showPassOverlay(name) {
        passText.textContent = `${name} パス！`;
        passOverlay.classList.remove('hidden');
        setTimeout(() => {
            passOverlay.classList.add('hidden');
        }, 1500);
    }

    // ── Game Ended ──
    socket.on('gameEnded', (data) => {
        showScreen(resultScreen);
        renderResult(data);
    });

    function renderResult(data) {
        // Notices
        let notices = '';
        if (data.allPassed) {
            notices += '<div class="result-notice">全員がパスしたため残り手札は全て伏せカードになりました</div>';
        }
        if (data.firstPlacePerfect) {
            notices += '<div class="result-notice">🏆 1位が伏せ0 → 他の得点2倍！</div>';
        }
        resultNotices.innerHTML = notices;

        // Result boxes
        resultBoxes.innerHTML = data.results.map(r => {
            const rankClass = r.rank <= 3 ? `rank-${r.rank}` : '';
            const facedownHtml = r.facedown.length > 0
                ? r.facedown.map(c => `
            <div class="mini-card ${isRed(c.suit) ? 'red' : 'black'}">
              <span>${c.rank}</span>
              <span>${SUIT_SYMBOLS[c.suit]}</span>
            </div>
          `).join('')
                : '<span style="color:var(--green);font-size:13px;">伏せカードなし！</span>';

            const penaltyNote = r.facedownTotal > 50 ? ' <span style="color:var(--red);">(50超ペナルティ: 得点2倍)</span>' : '';

            return `
        <div class="result-box ${rankClass}" style="animation-delay:${r.rank * 0.1}s">
          <div class="rb-header">
            <div><span class="rb-rank">${r.rank}位</span> <span class="rb-name">${escapeHtml(r.name)}</span></div>
            <div class="rb-score">+${r.score}点${penaltyNote}</div>
          </div>
          <div class="rb-facedown-cards">${facedownHtml}</div>
          <div class="rb-details">伏せカード合計: ${r.facedownTotal}点</div>
        </div>
      `;
        }).join('');

        // Cumulative ranking
        cumulativeBody.innerHTML = data.cumulativeRanking.map((r, i) => `
      <tr>
        <td>${i + 1}</td>
        <td>${escapeHtml(r.name)}</td>
        <td>${r.cumulativeScore}点</td>
      </tr>
    `).join('');

        rematchStatus.textContent = '';
    }

    // ── Rematch ──
    rematchBtn.addEventListener('click', () => {
        socket.emit('rematch');
        rematchBtn.disabled = true;
    });

    socket.on('rematchVote', (data) => {
        rematchStatus.textContent = `再戦投票: ${data.ready}/${data.total}`;
    });

    // ── Back to Lobby ──
    backToLobbyBtn.addEventListener('click', () => {
        socket.emit('returnToLobby');
        currentRoomId = null;
        isHost = false;
        showScreen(lobbyScreen);
        rematchBtn.disabled = false;
    });

    // ── Room Dissolved ──
    socket.on('roomDissolved', (data) => {
        alert(data.message);
        currentRoomId = null;
        isHost = false;
        gameState = null;
        passMode = false;
        showScreen(lobbyScreen);
        rematchBtn.disabled = false;
    });

    // ── Error ──
    socket.on('error', (msg) => {
        alert(msg);
    });

    // ── Chat ──
    socket.on('chatMessage', (msg) => {
        const div = document.createElement('div');
        div.className = 'chat-msg ' + msg.type;
        if (msg.type === 'system') {
            div.textContent = `[システム] ${msg.text}`;
        } else {
            div.innerHTML = `<span class="msg-name">${escapeHtml(msg.name)}</span>: ${escapeHtml(msg.text)}`;
        }
        chatMessages.appendChild(div);
        chatMessages.scrollTop = chatMessages.scrollHeight;
    });

    chatSendBtn.addEventListener('click', sendChat);
    chatInput.addEventListener('keypress', e => { if (e.key === 'Enter') sendChat(); });
    function sendChat() {
        const text = chatInput.value.trim();
        if (!text) return;
        socket.emit('chatMessage', text);
        chatInput.value = '';
    }

    // ── Chat Minimize ──
    chatMinBtn.addEventListener('click', () => {
        chatBox.classList.toggle('minimized');
        chatMinBtn.textContent = chatBox.classList.contains('minimized') ? '+' : '−';
    });

    // ── Chat Drag ──
    let isDragging = false, dragOffsetX = 0, dragOffsetY = 0;
    chatHeader.addEventListener('mousedown', (e) => {
        isDragging = true;
        const rect = chatBox.getBoundingClientRect();
        dragOffsetX = e.clientX - rect.left;
        dragOffsetY = e.clientY - rect.top;
        chatBox.style.transition = 'none';
    });
    document.addEventListener('mousemove', (e) => {
        if (!isDragging) return;
        const x = e.clientX - dragOffsetX;
        const y = e.clientY - dragOffsetY;
        chatBox.style.left = x + 'px';
        chatBox.style.top = y + 'px';
        chatBox.style.right = 'auto';
        chatBox.style.bottom = 'auto';
    });
    document.addEventListener('mouseup', () => {
        isDragging = false;
        chatBox.style.transition = '';
    });

    // ── Helpers ──
    function escapeHtml(str) {
        const div = document.createElement('div');
        div.textContent = str;
        return div.innerHTML;
    }
})();
