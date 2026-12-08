/**
 * Room Manager Service
 * Manages active game rooms and their lifecycle (In-Memory Storage)
 */

import { v4 as uuidv4 } from 'uuid';
import { botService } from './BotService';
import { chatService } from './ChatService';
import { GameStateMachine } from './GameStateMachine';
import {
  RoomVisibility,
  PlayerStatus,
  IRoomSettings,
  DEFAULT_ROOM_SETTINGS,
  IPlayerPublic,
  IRoomPublic,
  GamePhase
} from '../types';
import logger, { gameLogger } from '../utils/logger';

// In-memory room interface
export interface IRoom {
  _id: string;
  code: string;
  name: string;
  visibility: RoomVisibility;
  hostId: string;
  players: any[];
  settings: IRoomSettings;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
  gameId?: string;
  maxPlayers: number;
  minPlayers: number;
}

interface ActiveRoom {
  room: IRoom;
  gameEngine: GameStateMachine | null;
  lastActivity: Date;
}

export class RoomManager {
  private activeRooms: Map<string, ActiveRoom> = new Map();
  private playerRoomMap: Map<string, string> = new Map(); // oderId -> roomId
  private cleanupInterval: NodeJS.Timeout;

  constructor() {
    // Cleanup inactive rooms every 5 minutes
    this.cleanupInterval = setInterval(() => this.cleanupInactiveRooms(), 300000);
  }

  /**
   * Create a new room
   */
  async createRoom(
    hostId: string,
    hostUsername: string,
    hostSocketId: string,
    name: string,
    visibility: RoomVisibility,
    settings?: Partial<IRoomSettings>,
    sessionKey = hostSocketId
  ): Promise<IRoom> {
    // Generate unique room code
    const code = await this.generateRoomCode();

    const room: IRoom = {
      _id: uuidv4(),
      code,
      name: name || `${hostUsername}'s Room`,
      visibility,
      hostId,
      players: [{
        oderId: hostId,
        odId: uuidv4(),
        username: hostUsername,
        socketId: hostSocketId,
        sessionKey,
        status: PlayerStatus.ALIVE,
        isHost: true,
        isConnected: true,
        joinedAt: new Date()
      }],
      settings: this.mergeSettings(DEFAULT_ROOM_SETTINGS, settings),
      maxPlayers: 30,
      minPlayers: 3,
      isActive: true,
      createdAt: new Date(),
      updatedAt: new Date()
    };

    // Track active room
    this.activeRooms.set(room.code, {
      room,
      gameEngine: null,
      lastActivity: new Date()
    });

    this.playerRoomMap.set(hostId, room.code);

    gameLogger.roomCreated(room.code, hostId);

    return room;
  }

  /**
   * Join an existing room
   */
  async joinRoom(
    roomCode: string,
    oderId: string,
    username: string,
    socketId: string,
    sessionKey = socketId
  ): Promise<{ room: IRoom; isReconnect: boolean }> {
    const activeRoom = this.activeRooms.get(roomCode);

    if (!activeRoom) {
      throw new Error('Room not found');
    }

    const room = activeRoom.room;

    // Check if player is reconnecting
    const existingPlayer = room.players.find(p => p.oderId === oderId);

    if (existingPlayer) {
      if (existingPlayer.left || existingPlayer.sessionKey !== sessionKey) throw new Error('This seat belongs to another session');
      this.playerRoomMap.set(oderId, roomCode);
      // Reconnection
      existingPlayer.socketId = socketId;
      existingPlayer.isConnected = true;
      // In-memory: no save needed

      activeRoom.lastActivity = new Date();

      return { room, isReconnect: true };
    }

    // Check if room is full
    if (room.players.length >= room.maxPlayers) {
      throw new Error('Room is full');
    }

    if (room.gameId && !room.settings.allowSpectators) {
      throw new Error('Game already in progress. The host has disabled spectators.');
    }

    // A ballot must always identify one seat, even when two players use the same name.
    const names = new Set(room.players.map(player => player.username.toLowerCase()));
    let seatName = username;
    for (let suffix = 2; names.has(seatName.toLowerCase()); suffix++) {
      seatName = `${username} (${suffix})`;
    }
    room.players.push({
      oderId,
      odId: uuidv4(),
      username: seatName,
      avatar: 'default',
      socketId,
      sessionKey,
      status: room.gameId ? PlayerStatus.SPECTATING : PlayerStatus.ALIVE,
      isHost: false,
      isConnected: true,
      joinedAt: new Date()
    });

    // In-memory: no save needed

    this.playerRoomMap.set(oderId, roomCode);
    activeRoom.lastActivity = new Date();

    gameLogger.playerJoined(roomCode, oderId, seatName);

    return { room, isReconnect: false };
  }

  /**
   * Leave a room
   */
  async leaveRoom(roomCode: string, oderId: string): Promise<void> {
    const activeRoom = this.activeRooms.get(roomCode);
    if (!activeRoom) return;

    const room = activeRoom.room;
    const playerIndex = room.players.findIndex(p => p.oderId === oderId);

    if (playerIndex === -1) return;

    const player = room.players[playerIndex];
    const wasHost = player.isHost;

    player.isConnected = false;
    player.left = true;
    if (!room.gameId || player.status === PlayerStatus.SPECTATING) {
      room.players.splice(playerIndex, 1);
      if (botService.getBotState(oderId)) botService.removeBot(oderId);
    }
    if (wasHost) this.transferHost(room);
    if (this.playerRoomMap.get(oderId) === roomCode) this.playerRoomMap.delete(oderId);
    activeRoom.gameEngine?.handlePlayerLeave(oderId);
    if (!room.players.some(p => !p.left && !botService.getBotState(p.oderId))) this.discardRoom(roomCode);
    gameLogger.playerLeft(roomCode, oderId);
  }

  /**
   * Kick a player from room (host only)
   */
  async kickPlayer(roomCode: string, hostId: string, targetId: string): Promise<void> {
    const activeRoom = this.activeRooms.get(roomCode);
    if (!activeRoom) throw new Error('Room not found');

    const room = activeRoom.room;

    // Verify host
    if (room.hostId !== hostId) {
      throw new Error('Only the host can kick players');
    }

    // Cannot kick yourself
    if (hostId === targetId) {
      throw new Error('Cannot kick yourself');
    }

    // Cannot kick during game
    if (room.gameId) {
      throw new Error('Cannot kick players during game');
    }

    const playerIndex = room.players.findIndex(p => p.oderId === targetId);
    if (playerIndex === -1) {
      throw new Error('Player not found');
    }

    room.players.splice(playerIndex, 1);
    if (botService.getBotState(targetId)) botService.removeBot(targetId);
    // In-memory: no save needed

    this.playerRoomMap.delete(targetId);
  }

  /**
   * Update room settings (host only)
   */
  async updateSettings(
    roomCode: string,
    hostId: string,
    settings: Partial<IRoomSettings>
  ): Promise<IRoom> {
    const activeRoom = this.activeRooms.get(roomCode);
    if (!activeRoom) throw new Error('Room not found');

    const room = activeRoom.room;

    // Verify host
    if (room.hostId !== hostId) {
      throw new Error('Only the host can update settings');
    }

    // Cannot change settings during game
    if (room.gameId) {
      throw new Error('Cannot change settings during game');
    }

    // Merge settings
    room.settings = this.mergeSettings(room.settings, settings);

    // In-memory: no save needed
    return room;
  }

  private mergeSettings(current: IRoomSettings, patch?: Partial<IRoomSettings>): IRoomSettings {
    const timers = { ...current.timers };
    for (const key of Object.keys(timers) as Array<keyof typeof timers>) {
      const value = patch?.timers?.[key];
      if (value !== undefined) {
        if (!Number.isInteger(value) || value < 1 || value > 600) throw new Error('Timers must be between 1 and 600 seconds');
        timers[key] = value;
      }
    }
    if (patch?.tieBreaker && !['random', 'revote', 'no_elimination'].includes(patch.tieBreaker)) throw new Error('Invalid tie rule');
    return { ...current, ...patch, timers };
  }

  private transferHost(room: IRoom) {
    const humans = room.players.filter(p => !p.left && !botService.getBotState(p.oderId));
    const successor = humans.find(p => p.isConnected) || humans[0];
    room.hostId = successor?.oderId ?? '';
    room.players.forEach(p => { p.isHost = p.oderId === room.hostId; });
  }

  async addBots(roomCode: string, hostId: string) {
    const room = this.getRoom(roomCode);
    if (!room || room.hostId !== hostId || room.gameId) throw new Error('Only the lobby host can add bots');
    while (!room.gameId && room.players.length < room.maxPlayers && room.players.filter(p => p.isConnected).length < 5) {
      const bot = botService.createBot();
      await this.joinRoom(roomCode, bot.oderId, bot.username, bot.socketId);
    }
    return room;
  }

  rematch(roomCode: string, hostId: string) {
    const active = this.activeRooms.get(roomCode);
    if (!active?.gameEngine || active.room.hostId !== hostId) throw new Error('Only the host can reopen the table');
    const room = active.room;
    const humans = room.players.filter(player => !player.left && !botService.getBotState(player.oderId));
    const canRestartPractice = humans.length === 1 && humans[0].oderId === hostId && humans[0].status === PlayerStatus.DEAD;
    if (active.gameEngine.getState()?.phase !== GamePhase.GAME_OVER && !canRestartPractice) {
      throw new Error('You can reopen a finished match or restart solo practice after elimination.');
    }
    active.gameEngine.destroy();
    active.gameEngine = null;
    room.gameId = undefined;
    room.isActive = true;
    chatService.clearRoom(roomCode);
    room.players = room.players.filter(p => !p.left);
    room.players.forEach(p => {
      p.status = PlayerStatus.ALIVE;
      delete p.role;
      delete p.team;
    });
    active.lastActivity = new Date();
    return room;
  }

  private discardRoom(roomCode: string) {
    const active = this.activeRooms.get(roomCode);
    if (!active) return;
    active.gameEngine?.destroy();
    for (const player of active.room.players) {
      if (this.playerRoomMap.get(player.oderId) === roomCode) this.playerRoomMap.delete(player.oderId);
      if (botService.getBotState(player.oderId)) botService.removeBot(player.oderId);
    }
    chatService.clearRoom(roomCode);
    this.activeRooms.delete(roomCode);
  }

  /**
   * Update room visibility (host only)
   */
  async updateVisibility(
    roomCode: string,
    hostId: string,
    visibility: RoomVisibility
  ): Promise<IRoom> {
    const activeRoom = this.activeRooms.get(roomCode);
    if (!activeRoom) throw new Error('Room not found');

    const room = activeRoom.room;

    if (room.hostId !== hostId) {
      throw new Error('Only the host can change visibility');
    }

    if (room.gameId) {
      throw new Error('Cannot change visibility during game');
    }

    room.visibility = visibility;
    return room;
  }

  /**
   * Start the game
   */
  async startGame(roomCode: string, hostId: string): Promise<GameStateMachine> {
    const activeRoom = this.activeRooms.get(roomCode);
    if (!activeRoom) throw new Error('Room not found');

    const room = activeRoom.room;

    // Verify host
    if (room.hostId !== hostId) {
      throw new Error('Only the host can start the game');
    }

    if (room.gameId || activeRoom.gameEngine) throw new Error('Game already started');
    // Check player count
    const connectedPlayers = room.players.filter(p => p.isConnected);
    if (connectedPlayers.length < room.minPlayers) {
      throw new Error(`Need at least ${room.minPlayers} players to start`);
    }

    if (connectedPlayers.length > room.maxPlayers) {
      throw new Error(`Cannot have more than ${room.maxPlayers} players`);
    }

    // Create game engine
    for (const player of room.players.filter(p => !p.isConnected)) {
      if (this.playerRoomMap.get(player.oderId) === roomCode) this.playerRoomMap.delete(player.oderId);
    }
    room.players = connectedPlayers;
    const gameEngine = new GameStateMachine();
    await gameEngine.initializeGame(room);

    activeRoom.gameEngine = gameEngine;
    activeRoom.lastActivity = new Date();

    return gameEngine;
  }

  /**
   * Get room by code
   */
  getRoom(roomCode: string): IRoom | null {
    const activeRoom = this.activeRooms.get(roomCode);
    return activeRoom?.room || null;
  }

  /**
   * Get game engine for a room
   */
  getGameEngine(roomCode: string): GameStateMachine | null {
    const activeRoom = this.activeRooms.get(roomCode);
    return activeRoom?.gameEngine || null;
  }

  /**
   * Get room code for a player
   */
  getRoomCodeForPlayer(oderId: string): string | undefined {
    return this.playerRoomMap.get(oderId);
  }

  /**
   * Get public room list
   */
  async getPublicRooms(): Promise<IRoomPublic[]> {
    const rooms: IRoomPublic[] = [];

    this.activeRooms.forEach((activeRoom) => {
      const room = activeRoom.room;
      if (room.visibility === RoomVisibility.PUBLIC && room.isActive && !room.gameId && room.players.length < room.maxPlayers && room.players.some(p => p.isConnected && !botService.getBotState(p.oderId))) {
        rooms.push(this.toPublicRoom(room));
      }
    });

    return rooms;
  }

  /**
   * Convert room to public format
   */
  toPublicRoom(room: IRoom): IRoomPublic {
    return {
      id: room._id.toString(),
      code: room.code,
      name: room.name,
      visibility: room.visibility as RoomVisibility,
      hostId: room.hostId,
      players: room.players.map(p => this.toPublicPlayer(p, room)),
      maxPlayers: room.maxPlayers,
      minPlayers: room.minPlayers,
      settings: {
        ...room.settings,
        tieBreaker: room.settings.tieBreaker as 'no_elimination' | 'revote' | 'random'
      },
      isGameActive: !!room.gameId,
      currentPhase: room.gameId ? this.getGameEngine(room.code)?.getState()?.phase as GamePhase : undefined
    };
  }

  /**
   * Convert player to public format
   */
  toPublicPlayer(player: any, room: IRoom): IPlayerPublic {
    const gameEngine = this.getGameEngine(room.code);
    const gameState = gameEngine?.getState();

    return {
      odId: player.odId,
      oderId: player.oderId,
      username: player.username,
      avatar: player.avatar,
      status: player.status,
      isHost: player.isHost,
      isConnected: player.isConnected,
      // Only reveal role in certain conditions
      role: gameState?.phase === GamePhase.GAME_OVER || (room.settings.revealRolesOnDeath && player.status === PlayerStatus.DEAD)
        ? player.role
        : undefined
    };
  }

  /**
   * Generate unique room code
   */
  private async generateRoomCode(): Promise<string> {
    const characters = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let code: string;
    let exists = true;

    while (exists) {
      code = '';
      for (let i = 0; i < 6; i++) {
        code += characters.charAt(Math.floor(Math.random() * characters.length));
      }
      exists = this.activeRooms.has(code);
    }

    return code!;
  }

  /**
   * Cleanup inactive rooms
   */
  private async cleanupInactiveRooms(): Promise<void> {
    const now = new Date();
    const timeout = 30 * 60 * 1000; // 30 minutes

    for (const [code, activeRoom] of this.activeRooms.entries()) {
      const timeSinceActivity = now.getTime() - activeRoom.lastActivity.getTime();

      const hasConnectedHumans = activeRoom.room.players.some(p => p.isConnected && !botService.getBotState(p.oderId));
      if (timeSinceActivity > timeout && !hasConnectedHumans) {
        this.discardRoom(code);
        logger.info(`Cleaned up inactive room: ${code}`);
      }
    }
  }

  /**
   * Handle player disconnect
   */
  async handleDisconnect(socketId: string): Promise<{ roomCode: string; oderId: string } | null> {
    // Find the room with this socket
    for (const [code, activeRoom] of this.activeRooms.entries()) {
      const player = activeRoom.room.players.find(p => p.socketId === socketId);

      if (player) {
        player.isConnected = false;
        activeRoom.lastActivity = new Date();

        return { roomCode: code, oderId: player.oderId };
      }
    }

    return null;
  }

  async releaseDisconnectedLobbySeat(code: string, socketId: string) {
    const room = this.getRoom(code);
    const player = room?.players.find(p => p.socketId === socketId && !p.isConnected && !p.left);
    if (!room || !player) return;
    if (!room.gameId) await this.leaveRoom(code, player.oderId);
    else if (player.isHost) this.transferHost(room);
    return this.getRoom(code);
  }

  /**
   * Shutdown cleanup
   */
  destroy(): void {
    clearInterval(this.cleanupInterval);

    for (const code of this.activeRooms.keys()) this.discardRoom(code);

    this.activeRooms.clear();
    this.playerRoomMap.clear();
  }
}

// Singleton instance
export const roomManager = new RoomManager();
