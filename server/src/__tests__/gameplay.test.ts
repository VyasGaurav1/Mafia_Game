import { GameStateMachine } from '../services/GameStateMachine';
import { botService, BotDifficulty } from '../services/BotService';
import { RoleDistributionService } from '../services/RoleDistribution';
import type { IRoom } from '../services/RoomManager';
import { ActionType, DEFAULT_ROOM_SETTINGS, GamePhase, PlayerStatus, Role, RoomVisibility, Team, WinCondition } from '../types';

function table(count: number, settings: Partial<IRoom['settings']> = {}): IRoom {
  return {
    _id: 'room', code: 'ABCDEF', name: 'Test', visibility: RoomVisibility.PRIVATE,
    hostId: '0', minPlayers: 3, maxPlayers: 30, createdAt: new Date(), updatedAt: new Date(), isActive: true,
    settings: { ...DEFAULT_ROOM_SETTINGS, ...settings },
    players: Array.from({ length: count }, (_, i) => ({ oderId: String(i), isConnected: true, status: PlayerStatus.ALIVE }))
  };
}

describe('match lifecycle', () => {
  let engine: GameStateMachine;
  beforeEach(() => { jest.useFakeTimers(); engine = new GameStateMachine(); });
  afterEach(() => { engine.destroy(); jest.useRealTimers(); });

  test('three players get a discussion and skip majority preserves the table', async () => {
    await engine.initializeGame(table(3));
    await engine.startGame();
    await jest.advanceTimersByTimeAsync(DEFAULT_ROOM_SETTINGS.timers.roleReveal * 1000);
    expect(engine.getState()!.phase).toBe(GamePhase.DAY_DISCUSSION);
    await engine.forceTransitionToVoting();
    await engine.processVote('0', 'SKIP');
    await engine.processVote('1', 'SKIP');
    await engine.processVote('2', '0');
    expect(engine.getState()!.phase).toBe(GamePhase.RESOLUTION);
    expect(engine.getState()!.alivePlayers).toHaveLength(3);
    expect(engine.voteResult()).toMatchObject({ outcome: 'skip', voteCounts: { SKIP: 2, '0': 1 } });
  });

  test('announces phase before asking a player, resolves a save, then awards the town win', async () => {
    const state = await engine.initializeGame(table(5));
    const events: string[] = [];
    engine.on('phase:change', phase => events.push(phase));
    engine.on('action:required', () => events.push('prompt'));
    await engine.startGame();
    await jest.advanceTimersByTimeAsync((DEFAULT_ROOM_SETTINGS.timers.roleReveal + 3) * 1000);
    expect(events.filter(e => e === GamePhase.NIGHT)).toHaveLength(1);
    expect(events.indexOf(GamePhase.MAFIA_ACTION)).toBeLessThan(events.indexOf('prompt'));
    const mafia = engine.getPlayerIdByRole(Role.MAFIA)!;
    const doctor = engine.getPlayerIdByRole(Role.DOCTOR)!;
    const detective = engine.getPlayerIdByRole(Role.DETECTIVE)!;
    await engine.processNightAction(mafia, detective, ActionType.MAFIA_KILL);
    await engine.processNightAction(doctor, detective, ActionType.DOCTOR_SAVE);
    await engine.processNightAction(detective, mafia, ActionType.DETECTIVE_INVESTIGATE);
    expect(state.phase).toBe(GamePhase.DAY_DISCUSSION);
    expect(state.lastNightResult?.wasSaved).toBe(true);
    await engine.forceTransitionToVoting();
    for (const id of [...state.alivePlayers]) await engine.processVote(id, id === mafia ? 'SKIP' : mafia);
    await jest.advanceTimersByTimeAsync(DEFAULT_ROOM_SETTINGS.timers.resolution * 1000);
    expect(state.winner).toBe(WinCondition.TOWN_WINS);
    expect(state.winningTeam).toBe(Team.TOWN);
    expect(state.phase).toBe(GamePhase.GAME_OVER);
  });

  test.each(['1', 'SKIP'])('a default ballot tied with %s eliminates a player and records the verdict', async (otherChoice) => {
    const room = table(3);
    const state = await engine.initializeGame(room);
    const onVerdict = jest.fn();
    engine.on('vote:result', onVerdict);
    engine.startGame();
    await jest.advanceTimersByTimeAsync(DEFAULT_ROOM_SETTINGS.timers.roleReveal * 1000);
    engine.forceTransitionToVoting();
    expect(engine.processVote('0', '0')).toBe(true);
    expect(engine.processVote('1', otherChoice)).toBe(true);
    await jest.advanceTimersByTimeAsync(DEFAULT_ROOM_SETTINGS.timers.voting * 1000);

    const eliminated = state.eliminatedToday;
    expect(otherChoice === 'SKIP' ? ['0'] : ['0', '1']).toContain(eliminated);
    expect(state.phase).toBe(GamePhase.RESOLUTION);
    expect(state.alivePlayers).toHaveLength(2);
    expect(room.players.find(player => player.oderId === eliminated)?.status).toBe(PlayerStatus.DEAD);
    expect(onVerdict).toHaveBeenCalledTimes(1);
    expect(onVerdict).toHaveBeenCalledWith(expect.objectContaining({
      eliminatedId: eliminated, outcome: 'random_tiebreak', voteCounts: { '0': 1, [otherChoice]: 1 }
    }));
    expect(engine.voteResult()).toEqual(onVerdict.mock.calls[0][0]);
  });

  test('an empty ballot leaves everyone in the game', async () => {
    const state = await engine.initializeGame(table(3));
    engine.startGame();
    await jest.advanceTimersByTimeAsync(DEFAULT_ROOM_SETTINGS.timers.roleReveal * 1000);
    engine.forceTransitionToVoting();
    await jest.advanceTimersByTimeAsync(DEFAULT_ROOM_SETTINGS.timers.voting * 1000);
    expect(state.phase).toBe(GamePhase.RESOLUTION);
    expect(state.alivePlayers).toHaveLength(3);
    expect(engine.voteResult()).toMatchObject({ outcome: 'no_votes', voteCounts: {} });
  });

  test('a room with no-elimination tiebreaking keeps everyone after a tie', async () => {
    const state = await engine.initializeGame(table(3, { tieBreaker: 'no_elimination' }));
    engine.startGame();
    await jest.advanceTimersByTimeAsync(DEFAULT_ROOM_SETTINGS.timers.roleReveal * 1000);
    engine.forceTransitionToVoting();
    engine.processVote('0', '1');
    engine.processVote('1', 'SKIP');
    await jest.advanceTimersByTimeAsync(DEFAULT_ROOM_SETTINGS.timers.voting * 1000);
    expect(state.phase).toBe(GamePhase.RESOLUTION);
    expect(state.alivePlayers).toHaveLength(3);
    expect(engine.voteResult()).toMatchObject({ outcome: 'tie' });
  });

  test('a revote is limited to the tied ballot and a second tie ends without a death', async () => {
    const state = await engine.initializeGame(table(3, { tieBreaker: 'revote' }));
    engine.startGame();
    await jest.advanceTimersByTimeAsync(10000);
    engine.forceTransitionToVoting();
    engine.processVote('0', '0');
    engine.processVote('1', '1');
    await jest.advanceTimersByTimeAsync(DEFAULT_ROOM_SETTINGS.timers.voting * 1000);
    expect(state.phase).toBe(GamePhase.VOTING);
    expect(state.candidates.sort()).toEqual(['0', '1']);
    expect(engine.processVote('2', 'SKIP')).toBe(false);
    engine.processVote('0', '1');
    engine.processVote('1', '0');
    await jest.advanceTimersByTimeAsync(DEFAULT_ROOM_SETTINGS.timers.voting * 1000);
    expect(state.phase).toBe(GamePhase.RESOLUTION);
    expect(state.eliminatedToday).toBeUndefined();
  });

  test('a full table gets one turn per eligible actor, backup roles inherit, and hidden roles stay private', async () => {
    const state = await engine.initializeGame(table(30, { enableAdvancedRoles: true, enableNeutralRoles: true,
      enableVigilante: true, revealRolesOnDeath: false }));
    const ids = (role: Role) => [...state.roleAssignments].filter(([, r]) => r === role).map(([id]) => id);
    const [target, shot] = ids(Role.VILLAGER);
    const [guard] = ids(Role.BODYGUARD);
    const [jester] = ids(Role.JESTER);
    const eliminated: Array<Role | undefined> = [];
    engine.on('player:eliminated', (_, role) => eliminated.push(role));
    engine.startGame();
    await jest.advanceTimersByTimeAsync(13000);
    const mafia = [...state.teamAssignments].filter(([,t]) => t === Team.MAFIA).map(([id]) => id);
    for (const id of mafia) expect(engine.processNightAction(id, target, ActionType.MAFIA_KILL)).toBe(true);
    expect(engine.getActionPrompt(ids(Role.NURSE)[0])).toBeUndefined();
    for (const id of ids(Role.DOCTOR)) {
      expect(engine.processNightAction(id, id, ActionType.DOCTOR_SAVE)).toBe(true);
      expect(engine.processNightAction(id, id, ActionType.DOCTOR_SAVE)).toBe(false);
    }
    expect(engine.processNightAction(guard, target, ActionType.BODYGUARD_PROTECT)).toBe(true);
    const [don] = ids(Role.DON_MAFIA);
    expect(engine.processNightAction(don, ids(Role.DETECTIVE)[0], ActionType.DON_INVESTIGATE)).toBe(true);
    expect(engine.getInvestigation(don)).toMatchObject({ isDetective: true });
    expect(engine.getActionPrompt(ids(Role.DEPUTY_DETECTIVE)[0])).toBeUndefined();
    for (const id of ids(Role.DETECTIVE)) expect(engine.processNightAction(id, don, ActionType.DETECTIVE_INVESTIGATE)).toBe(true);
    expect(engine.processNightAction(ids(Role.VIGILANTE)[0], shot, ActionType.VIGILANTE_KILL)).toBe(true);
    expect(state.lastNightResult?.deaths?.map(d => d.playerId).sort()).toEqual([guard, shot].sort());
    expect(eliminated).toEqual([undefined, undefined]);
    expect(state.lastNightResult?.deaths?.every(d => !d.role)).toBe(true);
    for (const id of [...ids(Role.DETECTIVE), ...ids(Role.DOCTOR)]) engine.handlePlayerLeave(id);
    engine.forceTransitionToVoting();
    for (const id of [...state.alivePlayers]) engine.processVote(id, 'SKIP');
    await jest.advanceTimersByTimeAsync((DEFAULT_ROOM_SETTINGS.timers.resolution + 3) * 1000);
    for (const id of mafia) engine.processNightAction(id, target, ActionType.MAFIA_KILL);
    expect(engine.processNightAction(ids(Role.NURSE)[0], target, ActionType.DOCTOR_SAVE)).toBe(true);
    engine.processNightAction(don, ids(Role.DEPUTY_DETECTIVE)[0], ActionType.DON_INVESTIGATE);
    expect(engine.processNightAction(ids(Role.DEPUTY_DETECTIVE)[0], don, ActionType.DETECTIVE_INVESTIGATE)).toBe(true);
    expect(state.phase).toBe(GamePhase.DAY_DISCUSSION);
    engine.forceTransitionToVoting();
    for (const id of [...state.alivePlayers]) engine.processVote(id, jester);
    expect(state.winner).toBe(WinCondition.JESTER_WINS);
  });
});

describe('bot opening targets', () => {
  test('equal-priority Mafia votes can choose any candidate', async () => {
    const bot = botService.createBot(BotDifficulty.EXPERT);
    botService.assignRole(bot.oderId, Role.MAFIA, Team.MAFIA, [bot.oderId]);
    let seed = 712;
    const rolls = jest.spyOn(Math, 'random').mockImplementation(() => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    });
    try {
      const candidates = ['first-seat', 'second-seat', 'third-seat'];
      const picks = new Set();
      for (let n = 0; n < 30; n++) {
        picks.add((await botService.decideVote(bot.oderId, candidates, new Map(), {})).targetId);
      }
      expect(picks).toEqual(new Set(candidates));
    } finally {
      rolls.mockRestore();
      botService.removeBot(bot.oderId);
    }
  });

  test('bots cannot target the only human on the opening night or ballot', async () => {
    jest.useFakeTimers();
    const engine = new GameStateMachine();
    const bots = Array.from({ length: 4 }, () => botService.createBot());
    const room = table(5);
    room.players.splice(1, 4, ...bots);
    const distribution = RoleDistributionService.assignRoles(5, { ...room.settings, enableChaosRoles: false, enableDoctor: true, enableDetective: true });
    const villager = distribution.roles.findIndex(entry => entry.role === Role.VILLAGER);
    [distribution.roles[0], distribution.roles[villager]] = [distribution.roles[villager], distribution.roles[0]];
    const assign = jest.spyOn(RoleDistributionService, 'assignRoles').mockReturnValueOnce(distribution);
    const skip = jest.spyOn(botService, 'decideVote').mockResolvedValue({ targetId: null, delay: 200 });
    try {
      const state = await engine.initializeGame(room);
      const mafia = engine.getPlayerIdByRole(Role.MAFIA)!;
      engine.startGame();
      await jest.advanceTimersByTimeAsync(13000);
      const prompt = engine.getActionPrompt(mafia)!;
      expect(prompt.validTargets).not.toContain(room.hostId);
      expect(engine.processNightAction(mafia, room.hostId, ActionType.MAFIA_KILL)).toBe(false);
      await jest.advanceTimersByTimeAsync(80000);
      expect(state.phase).toBe(GamePhase.DAY_DISCUSSION);
      expect(state.alivePlayers).toContain(room.hostId);
      engine.forceTransitionToVoting();
      for (const bot of bots) expect(engine.processVote(bot.oderId, room.hostId)).toBe(false);
      await jest.advanceTimersByTimeAsync(8000);
      expect([...state.votes.values()]).not.toContain(room.hostId);
      expect(engine.processVote(room.hostId, 'SKIP')).toBe(true);
      await jest.advanceTimersByTimeAsync((room.settings.timers.resolution + 3) * 1000);
      expect(engine.getActionPrompt(mafia)?.validTargets).toContain(room.hostId);
    } finally {
      skip.mockRestore();
      assign.mockRestore();
      engine.destroy();
      bots.forEach(bot => botService.removeBot(bot.oderId));
      jest.useRealTimers();
    }
  });
});

describe('practice rematch', () => {
  test('a solo host can reopen the table after elimination, but a mixed table must finish', async () => {
    jest.useFakeTimers();
    const { RoomManager, roomManager } = await import('../services/RoomManager');
    const manager = new RoomManager();
    try {
      const room = await manager.createRoom('host', 'Host', 'host-socket', 'Practice', RoomVisibility.PRIVATE);
      await manager.addBots(room.code, room.hostId);
      let match = await manager.startGame(room.code, room.hostId);
      match.startGame();
      expect(() => manager.rematch(room.code, room.hostId)).toThrow();
      room.players[0].status = PlayerStatus.DEAD;
      expect(manager.rematch(room.code, room.hostId).gameId).toBeUndefined();
      expect(room.players[0].status).toBe(PlayerStatus.ALIVE);
      expect(room.players).toHaveLength(5);

      await manager.joinRoom(room.code, 'guest', 'Guest', 'guest-socket');
      match = await manager.startGame(room.code, room.hostId);
      match.startGame();
      room.players[0].status = PlayerStatus.DEAD;
      expect(() => manager.rematch(room.code, room.hostId)).toThrow();
    } finally {
      manager.destroy();
      roomManager.destroy();
      jest.useRealTimers();
    }
  });
});
