import { Server, Socket } from 'socket.io';
import { v4 as uuidv4 } from 'uuid';
import { GameStateMachine } from '../services/GameStateMachine';
import { roomManager, IRoom } from '../services/RoomManager';
import { chatService } from '../services/ChatService';
import { matchmakingService, MatchResult } from '../services/MatchmakingService';
import { ActionType, ClientToServerEvents, GamePhase, PlayerStatus, Role, ServerToClientEvents, Team } from '../types';

type GameServer = Server<ClientToServerEvents, ServerToClientEvents>;
interface SeatSocket extends Socket<ClientToServerEvents, ServerToClientEvents> {
  oderId: string;
  username: string;
  sessionKey: string;
  currentRoom?: string;
}

function teamMates(game: GameStateMachine, id: string) {
  const state = game.getState()!;
  if (state.teamAssignments.get(id) !== Team.MAFIA) return undefined;
  return [...state.teamAssignments].filter(([other, team]) => other !== id && team === Team.MAFIA).map(([other]) => other);
}

function publicState(game: GameStateMachine, room: IRoom) {
  const state = game.getState()!;
  return {
    phase: state.phase, dayNumber: state.dayNumber, currentTimer: state.currentTimer,
    alivePlayers: state.alivePlayers,
    deadPlayers: room.players.filter(p => state.deadPlayers.includes(p.oderId)).map(p => roomManager.toPublicPlayer(p, room)),
    votes: game.voteCounts()
  };
}

function ending(game: GameStateMachine, room: IRoom) {
  const state = game.getState()!;
  const allPlayers = roomManager.toPublicRoom(room).players;
  return { winner: state.winner!, winningTeam: state.winningTeam!,
    winningPlayers: allPlayers.filter(p => state.winningPlayers.includes(p.oderId)), allPlayers };
}

function sendRole(socket: SeatSocket, engine: GameStateMachine) {
  const id = socket.oderId;
  const state = engine.getState()!;
  const role = state.roleAssignments.get(id);
  if (role) socket.emit('game:roleReveal', { role, team: state.teamAssignments.get(id)!, teammates: teamMates(engine, id) });
}

function sendInvestigation(socket: SeatSocket, game: GameStateMachine) {
  const result = game.getInvestigation(socket.oderId);
  if (!result) return;
  if ('isGuilty' in result) socket.emit('night:detectiveResult', result);
  else socket.emit('night:donResult', result);
}

function restoreSeat(socket: SeatSocket, room: IRoom) {
  const game = roomManager.getGameEngine(room.code);
  const state = game?.getState();
  if (game && state) {
    socket.emit('game:stateUpdate', publicState(game, room));
    sendRole(socket, game);
    const prompt = game.getActionPrompt(socket.oderId);
    if (prompt) socket.emit('night:actionRequired', prompt);
    sendInvestigation(socket, game);
    if (state.phase === GamePhase.VOTING) {
      socket.emit('vote:started', { timer: state.currentTimer, candidates: state.candidates });
      socket.emit('vote:update', { votes: game.voteCounts(), hasVoted: [...state.votes.keys()] });
    }
    const verdict = game.voteResult();
    if (state.phase === GamePhase.RESOLUTION && verdict) socket.emit('vote:result', verdict);
    if (state.phase === GamePhase.DAY_DISCUSSION && state.lastNightResult) socket.emit('night:result', state.lastNightResult);
    if (state.phase === GamePhase.GAME_OVER) socket.emit('game:end', ending(game, room));
  }
  for (const msg of chatService.getHistory(room.code)) {
    if (msg.type !== 'mafia') socket.emit('day:chat', msg);
    else if (state?.teamAssignments.get(socket.oderId) === Team.MAFIA) socket.emit('mafia:chat', msg);
  }
}

function setupGameEvents(io: GameServer, room: IRoom, game: GameStateMachine) {
  const channel = io.to(room.code);
  const announce = (message: string) => channel.emit('day:chat', chatService.createSystemMessage(room.code, message));
  const name = (id: string) => room.players.find(p => p.oderId === id)?.username ?? 'A player';
  game.on('phase:change', (phase: GamePhase, data) => {
    channel.emit('game:phaseChange', { phase, ...data });
  });
  game.on('timer:tick', (remaining, phase) => channel.emit('timer:update', { remaining, phase }));
  game.on('action:required', (id: string, prompt) => {
    const player = room.players.find(p => p.oderId === id);
    if (player?.isConnected) io.to(player.socketId).emit('night:actionRequired', prompt);
  });
  game.on('mafia:votes', votes => {
    for (const player of room.players.filter(p => p.team === Team.MAFIA && p.isConnected && p.status === PlayerStatus.ALIVE)) {
      io.to(player.socketId).emit('mafia:voteUpdate', votes);
    }
  });
  game.on('night:result', result => {
    channel.emit('night:result', result);
    if (!result.deaths.length) announce(result.wasSaved ? 'Someone survived an attack last night.' : 'Everyone survived the night.');
  });
  game.on('player:eliminated', (id: string, role: Role | undefined, reason: 'kill' | 'vote' | 'leave') => {
    channel.emit('player:eliminated', { playerId: id, role, reason });
    announce(name(id) + ({ vote: ' was voted out.', kill: ' was lost in the night.', leave: ' left the match.' })[reason] +
      (role ? ' Their role was ' + role.toLowerCase().replace(/_/g, ' ') + '.' : ''));
  });
  game.on('bot:chat', (id: string, text: string) => {
    const msg = chatService.processMessage(room.code, id, name(id), text);
    if (msg) channel.emit('day:chat', msg);
  });
  game.on('vote:started', data => channel.emit('vote:started', data));
  game.on('vote:update', votes => channel.emit('vote:update', { votes, hasVoted: [...game.getState()!.votes.keys()] }));
  game.on('vote:tie', () => announce('The vote was tied. Vote again between the tied choices.'));
  game.on('vote:result', data => {
    channel.emit('vote:result', data);
    if (data.outcome === 'skip') announce('The town voted to spare everyone.');
    if (data.outcome === 'tie') announce('The ballot was tied. The town spared everyone.');
    if (data.outcome === 'no_votes') announce('The ballot closed without any votes.');
  });
  game.on('game:end', () => {
    channel.emit('room:updated', roomManager.toPublicRoom(room));
    channel.emit('game:end', ending(game, room));
  });
}

export function setupSocketHandlers(io: GameServer) {
  io.on('connection', (rawSocket) => {
    const socket = rawSocket as SeatSocket;
    const auth = socket.handshake.auth;
    socket.oderId = typeof auth.oderId === 'string' && auth.oderId ? auth.oderId : uuidv4();
    socket.username = String(auth.username || 'Player').trim().slice(0, 40);
    socket.sessionKey = typeof auth.sessionKey === 'string' && auth.sessionKey.length >= 16 ? auth.sessionKey : socket.id;

    function member(code: string) {
      const room = roomManager.getRoom(code);
      if (socket.currentRoom !== code || !room?.players.some(p => p.socketId === socket.id && !p.left && p.oderId === socket.oderId)) {
        throw new Error('Join this room first');
      }
      return room;
    }
    function notifyRoom(room: IRoom) { io.to(room.code).emit('room:updated', roomManager.toPublicRoom(room)); }
    function fail(message: string, code: string) { socket.emit('error', { message, code }); }
    function requireLobbyExit(code?: string) {
      if (socket.currentRoom && socket.currentRoom !== code) throw new Error('Leave your current table first');
    }
    async function join(code: string) {
      code = String(code ?? '').trim().toUpperCase();
      requireLobbyExit(code);
      const previous = roomManager.getRoom(code)?.players.find(p => p.oderId === socket.oderId)?.socketId;
      const { room, isReconnect } = await roomManager.joinRoom(code, socket.oderId, socket.username, socket.id, socket.sessionKey);
      if (isReconnect && previous && previous !== socket.id) {
        const replaced = io.sockets.sockets.get(previous) as SeatSocket | undefined;
        if (replaced) {
          replaced.leave(code);
          replaced.currentRoom = undefined;
          replaced.emit('room:error', { code: 'SEAT_MOVED', message: 'Your seat is open in another connection.' });
        }
      }
      socket.currentRoom = code;
      await socket.join(code);
      return { room, isReconnect };
    }
    socket.on('room:list', async cb => cb({ success: true, rooms: await roomManager.getPublicRooms() }));
    socket.on('room:create', async (payload, cb) => {
      try {
        requireLobbyExit();
        const room = await roomManager.createRoom(socket.oderId, socket.username, socket.id, String(payload.name ?? '').slice(0, 80),
          payload.visibility, payload.settings, socket.sessionKey);
        socket.currentRoom = room.code;
        await socket.join(room.code);
        cb({ success: true, room: roomManager.toPublicRoom(room) });
      } catch (err: any) { cb({ success: false, error: err.message }); }
    });
    socket.on('room:join', async ({ roomCode }, cb) => {
      try {
        const { room, isReconnect } = await join(roomCode);
        cb({ success: true, room: roomManager.toPublicRoom(room) });
        if (isReconnect) socket.to(room.code).emit('player:reconnected', socket.oderId);
        else {
          const player = room.players.find(p => p.oderId === socket.oderId);
          socket.to(room.code).emit('room:playerJoined', roomManager.toPublicPlayer(player, room));
        }
        notifyRoom(room);
        restoreSeat(socket, room);
      } catch (err: any) { cb({ success: false, error: err.message }); }
    });
    socket.on('player:reconnect', async ({ roomId }) => {
      try {
        if (!roomManager.getRoom(roomId)?.players.some(p => p.oderId === socket.oderId)) throw new Error('Seat no longer available');
        const { room } = await join(roomId);
        notifyRoom(room);
        restoreSeat(socket, room);
      } catch (err: any) { fail(err.message, 'RECONNECT_FAILED'); }
    });
    socket.on('room:leave', async code => {
      try {
        const room = member(code);
        await socket.leave(code);
        socket.currentRoom = undefined;
        await roomManager.leaveRoom(code, socket.oderId);
        if (roomManager.getRoom(code)) {
          if (!room.gameId) io.to(code).emit('room:playerLeft', socket.oderId);
          notifyRoom(room);
        }
      } catch (err: any) { fail(err.message, 'LEAVE_FAILED'); }
    });
    socket.on('room:kick', async ({ roomId, targetId }) => {
      try {
        const room = member(roomId);
        const target = room.players.find(p => p.oderId === targetId);
        await roomManager.kickPlayer(roomId, socket.oderId, targetId);
        io.to(roomId).emit('room:playerKicked', targetId);
        const other = io.sockets.sockets.get(target?.socketId) as SeatSocket | undefined;
        if (other) {
          other.currentRoom = undefined;
          await other.leave(roomId);
          other.emit('room:error', { message: 'The host removed you from the table.', code: 'KICKED' });
        }
        notifyRoom(room);
      } catch (err: any) { fail(err.message, 'KICK_FAILED'); }
    });
    socket.on('room:addBots', async (code, cb) => {
      try {
        member(code);
        const room = await roomManager.addBots(code, socket.oderId);
        notifyRoom(room);
        cb({ success: true, room: roomManager.toPublicRoom(room) });
      } catch (err: any) { cb({ success: false, error: err.message }); }
    });
    socket.on('room:updateSettings', async ({ roomId, settings }, cb) => {
      try {
        member(roomId);
        notifyRoom(await roomManager.updateSettings(roomId, socket.oderId, settings));
        cb?.({ success: true });
      } catch (err: any) { cb?.({ success: false, error: err.message }); fail(err.message, 'SETTINGS_UPDATE_FAILED'); }
    });
    socket.on('room:updateVisibility', async ({ roomId, visibility }, cb) => {
      try {
        member(roomId);
        notifyRoom(await roomManager.updateVisibility(roomId, socket.oderId, visibility));
        cb?.({ success: true });
      } catch (err: any) { cb?.({ success: false, error: err.message }); fail(err.message, 'VISIBILITY_UPDATE_FAILED'); }
    });
    socket.on('room:rematch', (code, cb) => {
      try {
        member(code);
        const room = roomManager.toPublicRoom(roomManager.rematch(code, socket.oderId));
        io.to(code).emit('room:lobby', room);
        cb({ success: true, room });
      } catch (err: any) { cb({ success: false, error: err.message }); }
    });
    socket.on('game:start', async (code, cb) => {
      try {
        const room = member(code);
        const game = await roomManager.startGame(code, socket.oderId);
        setupGameEvents(io, room, game);
        notifyRoom(room);
        io.to(code).emit('game:started', publicState(game, room));
        for (const player of room.players) {
          const peer = io.sockets.sockets.get(player.socketId) as SeatSocket | undefined;
          if (peer) sendRole(peer, game);
        }
        game.startGame();
        cb({ success: true });
      } catch (err: any) { cb({ success: false, error: err.message }); }
    });
    socket.on('night:action', ({ roomId, targetId }) => {
      try {
        member(roomId);
        const game = roomManager.getGameEngine(roomId);
        const phase = game?.getState()?.phase;
        const prompt = game?.getActionPrompt(socket.oderId);
        if (!targetId || !game || !prompt || !game.processNightAction(socket.oderId, targetId, prompt.action, () => {
          socket.emit('night:actionConfirmed', { actionType: prompt.action, phase });
          if (prompt.action === ActionType.DETECTIVE_INVESTIGATE || prompt.action === ActionType.DON_INVESTIGATE) sendInvestigation(socket, game);
        })) fail('That action is no longer available.', 'ACTION_FAILED');
      } catch (err: any) { fail(err.message, 'ACTION_FAILED'); }
    });
    function chat(roomId: string, content: string, mafia: boolean) {
      const room = member(roomId);
      const state = roomManager.getGameEngine(roomId)?.getState();
      if (typeof content !== 'string' || !content.trim()) return;
      if (state && !state.alivePlayers.includes(socket.oderId)) return;
      if (mafia) {
        if (!state || ![GamePhase.NIGHT, GamePhase.MAFIA_ACTION].includes(state.phase) || state.teamAssignments.get(socket.oderId) !== Team.MAFIA) return;
      } else if (state && ![GamePhase.DAY_DISCUSSION, GamePhase.VOTING].includes(state.phase)) return;
      const sender = room.players.find(player => player.oderId === socket.oderId)!;
      const msg = chatService.processMessage(roomId, socket.oderId, sender.username, content, mafia ? 'mafia' : 'player');
      if (!msg) return;
      if (!mafia) io.to(roomId).emit('day:chat', msg);
      else for (const p of room.players.filter(p => p.team === Team.MAFIA && p.status === PlayerStatus.ALIVE)) io.to(p.socketId).emit('mafia:chat', msg);
    }
    socket.on('mafia:chat', ({ roomId, content }) => { try { chat(roomId, content, true); } catch (err: any) { fail(err.message, 'CHAT_FAILED'); } });
    socket.on('day:chat', ({ roomId, content }) => { try { chat(roomId, content, false); } catch (err: any) { fail(err.message, 'CHAT_FAILED'); } });
    socket.on('vote:cast', ({ roomId, targetId }) => {
      try {
        member(roomId);
        if (!roomManager.getGameEngine(roomId)?.processVote(socket.oderId, targetId)) fail('This ballot is no longer available.', 'VOTE_FAILED');
      } catch (err: any) { fail(err.message, 'VOTE_FAILED'); }
    });
    socket.on('vote:requestRemoval', ({ roomId, targetId }) => {
      try {
        const room = member(roomId);
        const game = roomManager.getGameEngine(roomId);
        const state = game?.getState();
        if (!game || !state || state.phase !== GamePhase.DAY_DISCUSSION || state.winner ||
            !state.alivePlayers.includes(socket.oderId) || !state.alivePlayers.includes(targetId)) throw new Error('Only living players may call a vote during discussion.');
        const target = room.players.find(p => p.oderId === targetId);
        const caller = room.players.find(player => player.oderId === socket.oderId)!;
        io.to(roomId).emit('day:chat', chatService.createSystemMessage(roomId, caller.username + ' called a vote on ' + target.username + '.'));
        game.forceTransitionToVoting();
      } catch (err: any) { fail(err.message, 'REMOVAL_FAILED'); }
    });

    socket.on('matchmaking:join', (payload, cb) => {
      try {
        requireLobbyExit();
        const result = matchmakingService.joinQueue({
          oderId: socket.oderId, username: socket.username, socketId: socket.id, sessionKey: socket.sessionKey,
          mode: payload.type === 'quick' ? 'QUICK_PLAY' : 'PUBLIC', isGuest: payload.type === 'guest',
          joinedAt: new Date(), friendIds: payload.friendIds
        });
        cb({ ...result, queueId: socket.oderId });
      } catch (err: any) { cb({ success: false, error: err.message }); }
    });
    socket.on('matchmaking:leave', (cb) => { matchmakingService.leaveQueue(socket.oderId); cb?.({ success: true }); });
    socket.on('matchmaking:status', (cb) => cb({ inQueue: matchmakingService.isInAnyQueue(socket.oderId), position: matchmakingService.getQueuePosition(socket.oderId) }));
    socket.on('matchmaking:createPrivate', async (payload, cb) => {
      try {
        requireLobbyExit();
        const roomCode = await matchmakingService.createFriendsOnlyRoom(socket.oderId, socket.username, socket.id,
          payload.invitedFriends, undefined, socket.sessionKey);
        socket.currentRoom = roomCode;
        await socket.join(roomCode);
        cb({ success: true, roomCode });
      } catch (err: any) { cb({ success: false, error: err.message }); }
    });
    socket.on('disconnect', async () => {
      matchmakingService.leaveQueue(socket.oderId);
      const result = await roomManager.handleDisconnect(socket.id);
      if (result) {
        const room = roomManager.getRoom(result.roomCode);
        if (room) {
          io.to(room.code).emit('player:disconnected', result.oderId);
          notifyRoom(room);
          setTimeout(async () => {
            const updated = await roomManager.releaseDisconnectedLobbySeat(room.code, socket.id);
            if (updated) notifyRoom(updated);
          }, 60_000).unref();
        }
      }
    });
  });
  matchmakingService.on('match:created', (match: MatchResult) => {
    for (const player of match.players) {
      io.to(player.socketId).emit('matchmaking:found' as any, {
        roomCode: match.roomCode, players: match.players.map(p => ({ oderId: p.oderId, username: p.username }))
      });
    }
  });
  matchmakingService.on('queue:position', ({ socketId, position }) => io.to(socketId).emit('matchmaking:position' as any, position));
}
