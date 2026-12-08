import { io, Socket } from 'socket.io-client';
import { useGameStore } from '@/store/gameStore';
import { GamePhase, IChatMessage, IGameState, INightResult, IRoom, IRoomSettings } from '@/types';

const SOCKET_URL = import.meta.env.VITE_SOCKET_URL || import.meta.env.VITE_API_URL?.replace(/\/api\/?$/, '') || window.location.origin;
const SEAT_KEY = 'mafia-room-seat';

interface RoomReply {
  success: boolean;
  error?: string;
  room?: IRoom;
  rooms?: IRoom[];
}

class SocketService {
  private socket: Socket | null = null;
  private identity = '';
  private connecting: Promise<void> | null = null;

  getSocket() { return this.socket; }
  isConnected() { return this.socket?.connected === true; }

  hasSeat(code: string, userId: string) {
    return sessionStorage.getItem(SEAT_KEY) === JSON.stringify([code, userId]);
  }

  private rememberRoom(room: IRoom, userId: string) {
    sessionStorage.setItem(SEAT_KEY, JSON.stringify([room.code, userId]));
    useGameStore.getState().setRoom(room);
  }

  connect(oderId: string, username: string): Promise<void> {
    const identity = JSON.stringify([oderId, username]);
    if (this.identity === identity) {
      if (this.socket?.connected) return Promise.resolve();
      if (this.connecting) return this.connecting;
    }
    this.disconnect();
    this.identity = identity;
    const key = `mafia-seat-key:${oderId}`;
    const sessionKey = localStorage.getItem(key) || Array.from(crypto.getRandomValues(new Uint8Array(32)), n => n.toString(16).padStart(2, '0')).join('');
    localStorage.setItem(key, sessionKey);
    const socket = io(SOCKET_URL, {
      autoConnect: false,
      auth: { oderId, username, sessionKey },
      timeout: 10000,
      reconnectionDelayMax: 5000
    });
    this.socket = socket;
    this.setupEventListeners(socket);
    const store = useGameStore.getState();
    store.setConnectionStatus('connecting');
    let previouslyConnected = false;
    socket.on('connect', async () => {
      const room = useGameStore.getState().room;
      if (previouslyConnected && room && this.hasSeat(room.code, oderId)) {
        try {
          await this.joinRoom(room.code, oderId, username);
        } catch (error) {
          if (!socket.connected || this.socket !== socket) return;
          this.forgetRoom();
          store.setError(error instanceof Error ? error.message : 'Could not recover your seat.');
        }
      }
      previouslyConnected = true;
      if (this.socket === socket && socket.connected) store.setConnectionStatus('connected');
    });
    socket.on('disconnect', () => store.setConnectionStatus('disconnected'));
    socket.io.on('reconnect_attempt', () => store.setConnectionStatus('connecting'));

    const attempt = new Promise<void>((resolve, reject) => {
      socket.once('connect', resolve);
      socket.once('connect_error', () => {
        if (previouslyConnected) return;
        socket.disconnect();
        store.setConnectionStatus('disconnected');
        reject(new Error('The game server could not be reached. Try connecting again.'));
      });
      // Also settle a pending attempt if the player switches identity or leaves.
      socket.io.once('close', () => reject(new Error('Connection closed. Please try again.')));
      socket.connect();
    });
    this.connecting = attempt.finally(() => {
      if (this.socket === socket) this.connecting = null;
    });
    return this.connecting;
  }

  private setupEventListeners(socket: Socket) {
    const store = useGameStore.getState();
    socket.on('room:updated', store.setRoom);
    socket.on('room:lobby', (room: IRoom) => store.resetMatch(room));
    socket.on('room:playerJoined', store.addPlayer);
    socket.on('room:playerLeft', store.removePlayer);
    socket.on('room:playerKicked', (id: string) => {
      if (id === useGameStore.getState().user?.oderId) {
        this.forgetRoom();
        store.setError('You were removed from the room.');
      } else {
        store.removePlayer(id);
      }
    });
    socket.on('room:error', ({ message, code }) => {
      if (code === 'SEAT_MOVED') this.forgetRoom();
      store.setError(message);
    });
    socket.on('error', ({ message }) => store.setError(message));

    socket.on('game:started', (state: IGameState) => {
      const room = useGameStore.getState().room;
      if (room) store.resetMatch({ ...room, isGameActive: true, currentPhase: state.phase });
      store.setGameState(state);
    });
    socket.on('game:stateUpdate', (state: IGameState) => {
      // The socket may have missed an entire turn while the device slept.
      store.setPhase(state.phase);
      store.setGameState(state);
    });
    socket.on('game:phaseChange', ({ phase, timer, dayNumber }) => {
      store.setPhase(phase);
      store.setTimer(timer);
      store.setDayNumber(dayNumber);
      if (phase === GamePhase.VOTING) store.clearVotes();
    });
    socket.on('game:roleReveal', ({ role, team, teammates }) => store.setPlayerRole(role, team, teammates));
    socket.on('game:end', ({ winner, winningTeam, winningPlayers, allPlayers }) => {
      const room = useGameStore.getState().room;
      if (room && allPlayers) store.setRoom({ ...room, players: allPlayers, currentPhase: GamePhase.GAME_OVER });
      store.setGameEnd(winner, winningTeam, winningPlayers);
    });
    socket.on('timer:update', ({ remaining, phase }) => {
      if (phase === useGameStore.getState().currentPhase) store.setTimer(remaining);
    });
    socket.on('timer:roleSpecific', ({ remaining, forRole }) => store.setRoleTimer(remaining, forRole));
    socket.on('night:actionRequired', ({ role, timer, validTargets }) => {
      store.setActionRequired(true, validTargets);
      store.setRoleTimer(timer, role);
    });
    socket.on('night:actionConfirmed', ({ phase }) => {
      if (phase && phase !== useGameStore.getState().currentPhase) return;
      store.setActionRequired(false, []);
      store.setHasActed(true);
    });
    socket.on('night:result', (result: INightResult) => store.setNightResult(result));
    socket.on('night:detectiveResult', ({ targetId, isGuilty }) => store.setInvestigationResult(targetId, isGuilty));
    socket.on('night:donResult', ({ targetId, isDetective }) => store.setDonResult(targetId, isDetective));
    socket.on('day:chat', (message: IChatMessage) => store.addChatMessage(message));
    socket.on('mafia:chat', (message: IChatMessage) => store.addMafiaMessage(message));
    socket.on('vote:started', ({ timer, candidates }) => {
      store.clearVotes();
      store.setVoteCandidates(candidates);
      store.setTimer(timer);
    });
    socket.on('vote:update', ({ votes, hasVoted }) => store.setVotes(votes, hasVoted));
    socket.on('vote:result', ({ eliminatedId, eliminatedRole, voteCounts }) => store.setVoteResult(eliminatedId, eliminatedRole, voteCounts));
    socket.on('player:eliminated', ({ playerId, role, reason }) => store.eliminatePlayer(playerId, role, reason));
    socket.on('player:disconnected', (id: string) => store.setPlayerDisconnected(id));
    socket.on('player:reconnected', (id: string) => store.setPlayerReconnected(id));
    socket.on('mafia:voteUpdate', store.setMafiaVotes);
  }

  private async request(event: string, ...args: unknown[]): Promise<RoomReply> {
    if (!this.socket?.connected) throw new Error('Reconnect to the game server and try again.');
    let response: RoomReply;
    try {
      response = await this.socket.timeout(10000).emitWithAck(event, ...args);
    } catch {
      throw new Error('The game server did not respond. Please try again.');
    }
    if (!response?.success) throw new Error(response?.error || 'The game server could not complete that request.');
    return response;
  }

  async listPublicRooms(): Promise<IRoom[]> {
    return (await this.request('room:list')).rooms ?? [];
  }

  async createRoom(name: string, visibility: 'PUBLIC' | 'PRIVATE', settings?: Partial<IRoomSettings>): Promise<IRoom> {
    const response = await this.request('room:create', { name, visibility, settings });
    if (!response.room) throw new Error('The room could not be created.');
    useGameStore.getState().resetMatch(response.room);
    this.rememberRoom(response.room, useGameStore.getState().user!.oderId);
    return response.room;
  }

  async joinRoom(roomCode: string, userId: string, username: string): Promise<IRoom> {
    const response = await this.request('room:join', { roomCode, userId, username });
    if (!response.room) throw new Error('The room could not be joined.');
    this.rememberRoom(response.room, userId);
    return response.room;
  }

  private forgetRoom() {
    sessionStorage.removeItem(SEAT_KEY);
    useGameStore.getState().clearGame();
  }

  leaveRoom(roomId: string) {
    if (this.socket?.connected) this.socket.emit('room:leave', roomId);
    this.forgetRoom();
  }

  private send(event: string, data: unknown) {
    if (this.socket?.connected) this.socket.emit(event, data);
    else useGameStore.getState().setError('Reconnecting. Try again when you are back at the table.');
  }

  kickPlayer(roomId: string, targetId: string) { this.send('room:kick', { roomId, targetId }); }
  requestRemovalVote(roomId: string, targetId: string) { this.send('vote:requestRemoval', { roomId, targetId }); }
  async updateSettings(roomId: string, settings: Partial<IRoomSettings>) { await this.request('room:updateSettings', { roomId, settings }); }
  async updateVisibility(roomId: string, visibility: 'PUBLIC' | 'PRIVATE') { await this.request('room:updateVisibility', { roomId, visibility }); }
  async startGame(roomId: string) { await this.request('game:start', roomId); }
  async addBots(roomId: string) { await this.request('room:addBots', roomId); }
  async returnToLobby(roomId: string) { await this.request('room:rematch', roomId); }
  performNightAction(roomId: string, targetId: string) { this.send('night:action', { roomId, targetId }); }
  sendDayChat(roomId: string, content: string) { this.send('day:chat', { roomId, content }); }
  sendMafiaChat(roomId: string, content: string) { this.send('mafia:chat', { roomId, content }); }
  castVote(roomId: string, targetId: string) { this.send('vote:cast', { roomId, targetId }); }

  disconnect() {
    this.socket?.disconnect();
    this.socket?.removeAllListeners();
    this.socket = null;
    this.connecting = null;
  }
}

export const socketService = new SocketService();
