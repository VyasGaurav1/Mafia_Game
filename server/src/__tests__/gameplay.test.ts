import { GameStateMachine } from '../services/GameStateMachine';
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
