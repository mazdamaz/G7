const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, 'public')));

// ── Data stores ──
const rooms = {};  // roomId -> room object

function generateRoomId() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let id = '';
  for (let i = 0; i < 6; i++) id += chars[Math.floor(Math.random() * chars.length)];
  return id;
}

function cardValue(rank) {
  if (rank === 'A') return 1;
  if (rank === 'J') return 11;
  if (rank === 'Q') return 12;
  if (rank === 'K') return 13;
  return parseInt(rank);
}

const SUIT_SYMBOLS = { hearts: '♥', diamonds: '♦', clubs: '♣', spades: '♠' };
const ALL_SUITS = ['hearts', 'diamonds', 'clubs', 'spades'];
const ALL_RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const RANK_ORDER = { 'A': 1, '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7, '8': 8, '9': 9, '10': 10, 'J': 11, 'Q': 12, 'K': 13 };

function defaultRules() {
  return {
    suits: { hearts: true, diamonds: true, clubs: true, spades: true },
    ranks: { 'A': true, '2': true, '3': true, '4': true, '5': true, '6': true, '7': true, '8': true, '9': true, '10': true, 'J': true, 'Q': true, 'K': true }
  };
}

function getActiveCards(rules) {
  const cards = [];
  for (const suit of ALL_SUITS) {
    if (!rules.suits[suit]) continue;
    for (const rank of ALL_RANKS) {
      if (!rules.ranks[rank]) continue;
      cards.push({ suit, rank });
    }
  }
  return cards;
}

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function cardId(card) {
  return `${card.suit}_${card.rank}`;
}

function canPlayCard(card, field, rules) {
  if (card.rank === '7') return true;
  const suitField = field[card.suit];
  if (!suitField) return false;
  const rankNum = RANK_ORDER[card.rank];
  // Need to check if this card is adjacent to already-placed cards
  // low direction: 6,5,4,3,2,A  — card rank must equal suitField.low
  // high direction: 8,9,10,J,Q,K — card rank must equal suitField.high
  if (rankNum < 7 && rankNum === suitField.low) return true;
  if (rankNum > 7 && rankNum === suitField.high) return true;
  return false;
}

function getPlayableCards(hand, field, rules) {
  return hand.filter(c => canPlayCard(c, field, rules));
}

function buildInitialField(rules) {
  // Field starts empty — 7s are in player hands, not on the field initially
  const field = {};
  for (const suit of ALL_SUITS) {
    if (!rules.suits[suit]) continue;
    // low = next rank that can be placed going down (6 = rank 6)
    // high = next rank that can be placed going up (8 = rank 8)
    // has7 = whether 7 has been placed
    field[suit] = { low: null, high: null, has7: false, placed: [] };
  }
  return field;
}

function placeCard(field, card) {
  const suitField = field[card.suit];
  const rankNum = RANK_ORDER[card.rank];
  if (rankNum === 7) {
    suitField.has7 = true;
    suitField.low = 6;
    suitField.high = 8;
    suitField.placed.push(7);
  } else if (rankNum < 7) {
    suitField.low = rankNum - 1 >= 1 ? rankNum - 1 : null;
    suitField.placed.push(rankNum);
  } else {
    suitField.high = rankNum + 1 <= 13 ? rankNum + 1 : null;
    suitField.placed.push(rankNum);
  }
}

function getRoomState(room) {
  return {
    roomId: room.id,
    players: room.players.map(p => ({
      id: p.id,
      name: p.name,
      isHost: p.id === room.hostId,
      handCount: p.hand ? p.hand.length : 0,
      facedownCount: p.facedown ? p.facedown.length : 0,
      finished: p.finished || false
    })),
    rules: room.rules,
    state: room.state, // 'waiting' | 'playing' | 'result'
    cardCount: getActiveCards(room.rules).length
  };
}

function getGameState(room, forPlayerId) {
  const player = room.players.find(p => p.id === forPlayerId);
  const playable = player && !player.finished && room.currentTurn === forPlayerId
    ? getPlayableCards(player.hand, room.field, room.rules)
    : [];

  // Check if it's first turn scenario
  let mustPlayHearts7 = false;
  let firstTurnPlayable = null;
  if (room.isFirstTurn && room.currentTurn === forPlayerId && player) {
    // Check if player has heart 7
    const hearts7 = player.hand.find(c => c.suit === 'hearts' && c.rank === '7');
    if (hearts7) {
      // Check if player has ALL sevens among active suits
      const activeSuits = ALL_SUITS.filter(s => room.rules.suits[s]);
      const playerSevens = player.hand.filter(c => c.rank === '7');
      const hasAllSevens = activeSuits.every(s => playerSevens.some(c => c.suit === s));
      if (hasAllSevens) {
        // Can play any 7
        firstTurnPlayable = playerSevens.map(c => cardId(c));
      } else {
        // Must play hearts 7
        mustPlayHearts7 = true;
        firstTurnPlayable = [cardId(hearts7)];
      }
    }
  }

  return {
    field: room.field,
    hand: player ? player.hand : [],
    playableIds: firstTurnPlayable || playable.map(c => cardId(c)),
    currentTurn: room.currentTurn,
    isFirstTurn: room.isFirstTurn,
    mustPlayHearts7,
    passMode: false,
    players: room.players.map(p => ({
      id: p.id,
      name: p.name,
      handCount: p.hand.length,
      facedownCount: p.facedown.length,
      finished: p.finished
    })),
    consecutivePasses: room.consecutivePasses
  };
}

function checkAllFinished(room) {
  return room.players.every(p => p.finished);
}

function getActivePlayers(room) {
  return room.players.filter(p => !p.finished);
}

function advanceTurn(room) {
  const activePlayers = getActivePlayers(room);
  if (activePlayers.length === 0) return null;
  const currentIdx = activePlayers.findIndex(p => p.id === room.currentTurn);
  const nextIdx = (currentIdx + 1) % activePlayers.length;
  room.currentTurn = activePlayers[nextIdx].id;
  return room.currentTurn;
}

function calculateResults(room) {
  // Calculate facedown totals
  const results = room.players.map(p => {
    const facedownTotal = p.facedown.reduce((sum, c) => sum + cardValue(c.rank), 0);
    return {
      id: p.id,
      name: p.name,
      facedown: p.facedown,
      facedownTotal,
      seatIndex: room.players.indexOf(p)
    };
  });

  // Sort by facedown total (lower is better), then by seat order
  results.sort((a, b) => a.facedownTotal - b.facedownTotal || a.seatIndex - b.seatIndex);

  // Assign rankings
  for (let i = 0; i < results.length; i++) {
    results[i].rank = i + 1;
    results[i].baseScore = i; // 1st=0, 2nd=1, 3rd=2, 4th=3
  }

  // Bonus: if 1st place has facedown total 0
  const firstPlacePerfect = results[0].facedownTotal === 0;
  if (firstPlacePerfect) {
    for (let i = 1; i < results.length; i++) {
      results[i].baseScore *= 2;
    }
  }

  // Penalty: facedown total > 50 → own score doubled
  for (const r of results) {
    if (r.facedownTotal > 50) {
      r.baseScore *= 2;
    }
    r.score = r.baseScore;
  }

  // Update cumulative scores
  for (const r of results) {
    const player = room.players.find(p => p.id === r.id);
    if (!player.cumulativeScore) player.cumulativeScore = 0;
    player.cumulativeScore += r.score;
    r.cumulativeScore = player.cumulativeScore;
  }

  return { results, firstPlacePerfect, allPassed: room.endedByAllPass };
}

function startGame(room) {
  const cards = getActiveCards(room.rules);
  shuffle(cards);

  // Shuffle seat order
  shuffle(room.players);

  const playerCount = room.players.length;
  const perPlayer = cards.length / playerCount;

  for (let i = 0; i < room.players.length; i++) {
    room.players[i].hand = cards.slice(i * perPlayer, (i + 1) * perPlayer);
    room.players[i].facedown = [];
    room.players[i].finished = false;
  }

  room.field = buildInitialField(room.rules);
  room.state = 'playing';
  room.isFirstTurn = true;
  room.consecutivePasses = 0;
  room.endedByAllPass = false;

  // Find who has hearts 7 — they go first
  // If hearts is not active, find who has the first active suit's 7
  let firstPlayer = null;
  const activeSuits = ALL_SUITS.filter(s => room.rules.suits[s]);

  // Prefer hearts 7
  if (room.rules.suits.hearts) {
    firstPlayer = room.players.find(p => p.hand.some(c => c.suit === 'hearts' && c.rank === '7'));
  }
  if (!firstPlayer) {
    // Find first suit's 7 holder
    for (const suit of activeSuits) {
      firstPlayer = room.players.find(p => p.hand.some(c => c.suit === suit && c.rank === '7'));
      if (firstPlayer) break;
    }
  }

  room.currentTurn = firstPlayer ? firstPlayer.id : room.players[0].id;
}

function endGame(room) {
  room.state = 'result';
  const resultData = calculateResults(room);

  // Build cumulative ranking
  const cumulativeRanking = room.players
    .map(p => ({ id: p.id, name: p.name, cumulativeScore: p.cumulativeScore || 0 }))
    .sort((a, b) => a.cumulativeScore - b.cumulativeScore);

  resultData.cumulativeRanking = cumulativeRanking;
  room.lastResult = resultData;
  room.readyForRematch = new Set();

  return resultData;
}

// ── Socket.io ──
io.on('connection', (socket) => {
  let currentRoom = null;
  let playerName = '';

  socket.on('createRoom', (name) => {
    playerName = name || 'Player';
    let roomId;
    do { roomId = generateRoomId(); } while (rooms[roomId]);

    const room = {
      id: roomId,
      hostId: socket.id,
      players: [{ id: socket.id, name: playerName, hand: [], facedown: [], finished: false, cumulativeScore: 0 }],
      rules: defaultRules(),
      state: 'waiting',
      field: {},
      currentTurn: null,
      isFirstTurn: false,
      consecutivePasses: 0,
      endedByAllPass: false,
      readyForRematch: new Set(),
      lastResult: null
    };
    rooms[roomId] = room;
    currentRoom = roomId;
    socket.join(roomId);
    socket.emit('roomCreated', getRoomState(room));
  });

  socket.on('joinRoom', ({ name, roomId }) => {
    playerName = name || 'Player';
    roomId = roomId.toUpperCase();
    const room = rooms[roomId];
    if (!room) return socket.emit('error', 'ルームが見つかりません');
    if (room.state !== 'waiting') return socket.emit('error', 'ゲームが進行中です');
    if (room.players.length >= 4) return socket.emit('error', 'ルームが満員です');
    if (room.players.some(p => p.id === socket.id)) return socket.emit('error', '既に参加しています');

    room.players.push({ id: socket.id, name: playerName, hand: [], facedown: [], finished: false, cumulativeScore: 0 });
    currentRoom = roomId;
    socket.join(roomId);
    io.to(roomId).emit('roomUpdated', getRoomState(room));
    io.to(roomId).emit('chatMessage', { type: 'system', text: `${playerName} が参加しました` });
  });

  socket.on('updateRules', (rules) => {
    if (!currentRoom) return;
    const room = rooms[currentRoom];
    if (!room || room.hostId !== socket.id) return;
    // Always ensure 7 is enabled
    rules.ranks['7'] = true;
    room.rules = rules;
    io.to(currentRoom).emit('roomUpdated', getRoomState(room));
  });

  socket.on('startGame', () => {
    if (!currentRoom) return;
    const room = rooms[currentRoom];
    if (!room || room.hostId !== socket.id) return;
    if (room.players.length < 2) return socket.emit('error', '2人以上必要です');

    const cardCount = getActiveCards(room.rules).length;
    if (cardCount % room.players.length !== 0) {
      return socket.emit('error', `カード${cardCount}枚は${room.players.length}人で割り切れません`);
    }

    startGame(room);

    // Send game state to each player individually
    for (const p of room.players) {
      io.to(p.id).emit('gameStarted', getGameState(room, p.id));
    }
    io.to(currentRoom).emit('chatMessage', { type: 'system', text: 'ゲーム開始！' });

    const firstPlayer = room.players.find(p => p.id === room.currentTurn);
    if (firstPlayer) {
      io.to(currentRoom).emit('chatMessage', { type: 'system', text: `${firstPlayer.name} の番です` });
    }
  });

  socket.on('playCard', (cardData) => {
    if (!currentRoom) return;
    const room = rooms[currentRoom];
    if (!room || room.state !== 'playing') return;
    if (room.currentTurn !== socket.id) return;

    const player = room.players.find(p => p.id === socket.id);
    if (!player || player.finished) return;

    const cardIndex = player.hand.findIndex(c => c.suit === cardData.suit && c.rank === cardData.rank);
    if (cardIndex === -1) return;

    const card = player.hand[cardIndex];

    // Validate first turn
    if (room.isFirstTurn) {
      if (card.rank !== '7') return socket.emit('error', '最初は7を出してください');
      // Check if must play hearts 7
      const hearts7 = player.hand.find(c => c.suit === 'hearts' && c.rank === '7');
      const activeSuits = ALL_SUITS.filter(s => room.rules.suits[s]);
      const playerSevens = player.hand.filter(c => c.rank === '7');
      const hasAllSevens = activeSuits.every(s => playerSevens.some(c => c.suit === s));
      if (hearts7 && !hasAllSevens && card.suit !== 'hearts') {
        return socket.emit('error', '♥の7を出してください');
      }
      room.isFirstTurn = false;
    } else {
      if (!canPlayCard(card, room.field, room.rules)) {
        return socket.emit('error', 'そのカードは出せません');
      }
    }

    // Play the card
    player.hand.splice(cardIndex, 1);
    placeCard(room.field, card);
    room.consecutivePasses = 0;

    const suitSym = SUIT_SYMBOLS[card.suit];
    io.to(currentRoom).emit('chatMessage', {
      type: 'system',
      text: `${player.name} が ${suitSym}${card.rank} を出しました`
    });

    io.to(currentRoom).emit('cardPlayed', {
      playerId: socket.id,
      playerName: player.name,
      card
    });

    // Check if player finished
    if (player.hand.length === 0) {
      player.finished = true;
      io.to(currentRoom).emit('chatMessage', { type: 'system', text: `${player.name} が上がりました！` });
      io.to(currentRoom).emit('playerFinished', { playerId: socket.id, playerName: player.name });
    }

    // Check if all finished
    if (checkAllFinished(room)) {
      const resultData = endGame(room);
      io.to(currentRoom).emit('gameEnded', resultData);
      return;
    }

    // Advance turn
    advanceTurn(room);
    broadcastGameState(room);
  });

  socket.on('pass', (facedownCard) => {
    if (!currentRoom) return;
    const room = rooms[currentRoom];
    if (!room || room.state !== 'playing') return;
    if (room.currentTurn !== socket.id) return;

    const player = room.players.find(p => p.id === socket.id);
    if (!player || player.finished) return;

    // Verify player cannot play
    const playable = getPlayableCards(player.hand, room.field, room.rules);
    if (playable.length > 0) return socket.emit('error', '出せるカードがあります');

    // Find and remove the facedown card from hand
    const cardIndex = player.hand.findIndex(c => c.suit === facedownCard.suit && c.rank === facedownCard.rank);
    if (cardIndex === -1) return;

    const card = player.hand.splice(cardIndex, 1)[0];
    player.facedown.push(card);

    room.consecutivePasses++;

    const suitSym = SUIT_SYMBOLS[card.suit];
    io.to(currentRoom).emit('chatMessage', {
      type: 'system',
      text: `${player.name} がパスしました`
    });

    io.to(currentRoom).emit('playerPassed', {
      playerId: socket.id,
      playerName: player.name
    });

    // Check if player finished (hand empty after pass)
    if (player.hand.length === 0) {
      player.finished = true;
      io.to(currentRoom).emit('chatMessage', { type: 'system', text: `${player.name} が上がりました！` });
      io.to(currentRoom).emit('playerFinished', { playerId: socket.id, playerName: player.name });
    }

    // Check if all finished
    if (checkAllFinished(room)) {
      const resultData = endGame(room);
      io.to(currentRoom).emit('gameEnded', resultData);
      return;
    }

    // Check if all active players have consecutively passed
    const activePlayers = getActivePlayers(room);
    if (room.consecutivePasses >= activePlayers.length) {
      // All remaining cards become facedown
      room.endedByAllPass = true;
      for (const p of activePlayers) {
        p.facedown.push(...p.hand);
        p.hand = [];
        p.finished = true;
      }
      const resultData = endGame(room);
      io.to(currentRoom).emit('gameEnded', resultData);
      return;
    }

    // Advance turn
    advanceTurn(room);
    broadcastGameState(room);
  });

  socket.on('chatMessage', (text) => {
    if (!currentRoom) return;
    const room = rooms[currentRoom];
    if (!room) return;
    const player = room.players.find(p => p.id === socket.id);
    if (!player) return;
    io.to(currentRoom).emit('chatMessage', { type: 'player', name: player.name, text });
  });

  socket.on('rematch', () => {
    if (!currentRoom) return;
    const room = rooms[currentRoom];
    if (!room || room.state !== 'result') return;

    room.readyForRematch.add(socket.id);

    const playerName2 = room.players.find(p => p.id === socket.id)?.name;
    io.to(currentRoom).emit('chatMessage', { type: 'system', text: `${playerName2} が再戦に投票しました` });
    io.to(currentRoom).emit('rematchVote', {
      ready: room.readyForRematch.size,
      total: room.players.length
    });

    if (room.readyForRematch.size === room.players.length) {
      // Start new game with same rules
      startGame(room);
      for (const p of room.players) {
        io.to(p.id).emit('gameStarted', getGameState(room, p.id));
      }
      io.to(currentRoom).emit('chatMessage', { type: 'system', text: '再戦開始！' });
    }
  });

  socket.on('returnToLobby', () => {
    if (!currentRoom) return;
    const room = rooms[currentRoom];
    socket.leave(currentRoom);
    if (room) {
      room.players = room.players.filter(p => p.id !== socket.id);
      // Dissolve room
      io.to(currentRoom).emit('roomDissolved', { message: `${playerName} が退出したため、部屋が解散されました` });
      // Remove all players from room
      for (const p of room.players) {
        const s = io.sockets.sockets.get(p.id);
        if (s) s.leave(currentRoom);
      }
      delete rooms[currentRoom];
    }
    currentRoom = null;
  });

  socket.on('disconnect', () => {
    if (!currentRoom) return;
    const room = rooms[currentRoom];
    if (!room) return;

    io.to(currentRoom).emit('roomDissolved', { message: `${playerName} が退出したため、部屋が解散されました` });
    // Clean up all players
    for (const p of room.players) {
      const s = io.sockets.sockets.get(p.id);
      if (s) s.leave(currentRoom);
    }
    delete rooms[currentRoom];
    currentRoom = null;
  });

  function broadcastGameState(room) {
    for (const p of room.players) {
      io.to(p.id).emit('gameStateUpdate', getGameState(room, p.id));
    }
    const currentPlayer = room.players.find(p => p.id === room.currentTurn);
    if (currentPlayer) {
      io.to(currentRoom).emit('chatMessage', { type: 'system', text: `${currentPlayer.name} の番です` });
    }
  }
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => {
  console.log(`G7 server running on port ${PORT}`);
});
