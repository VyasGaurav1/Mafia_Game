import { EventEmitter } from 'events';
import {
  ActionType, DEFAULT_TIMER_SETTINGS, GamePhase, INightResult, ITimerSettings, IVoteResult,
  PlayerStatus, Role, ROLE_CONFIGS, Team, WinCondition
} from '../types';
import type { IRoom } from './RoomManager';
import { RoleDistributionService } from './RoleDistribution';
import { botService } from './BotService';
import { gameLogger } from '../utils/logger';

type Turn = { phase: GamePhase; role: Role; action: ActionType; timer: keyof ITimerSettings };
const NIGHT_TURNS: Turn[] = [
  { phase: GamePhase.MAFIA_ACTION, role: Role.MAFIA, action: ActionType.MAFIA_KILL, timer: 'mafiaAction' },
  { phase: GamePhase.DOCTOR_ACTION, role: Role.DOCTOR, action: ActionType.DOCTOR_SAVE, timer: 'doctorAction' },
  { phase: GamePhase.BODYGUARD_ACTION, role: Role.BODYGUARD, action: ActionType.BODYGUARD_PROTECT, timer: 'doctorAction' },
  { phase: GamePhase.DON_ACTION, role: Role.DON_MAFIA, action: ActionType.DON_INVESTIGATE, timer: 'donAction' },
  { phase: GamePhase.DETECTIVE_ACTION, role: Role.DETECTIVE, action: ActionType.DETECTIVE_INVESTIGATE, timer: 'detectiveAction' },
  { phase: GamePhase.VIGILANTE_ACTION, role: Role.VIGILANTE, action: ActionType.VIGILANTE_KILL, timer: 'vigilanteAction' }
];

function newState(room: IRoom, roles: Map<string, Role>) {
  return {
    _id: room._id, roomId: room._id, roomCode: room.code, phase: GamePhase.LOBBY,
    dayNumber: 0, currentTimer: 0, phaseStartTime: new Date(), startedAt: new Date(),
    roleAssignments: roles, teamAssignments: new Map([...roles].map(([id, role]) => [id, ROLE_CONFIGS[role].team])),
    alivePlayers: [...roles.keys()], deadPlayers: [] as string[], votes: new Map<string, string>(),
    candidates: [] as string[], revoting: false,
    winner: undefined as WinCondition | undefined, winningTeam: undefined as Team | undefined,
    winningPlayers: [] as string[], eliminatedToday: undefined as string | undefined,
    lastNightResult: undefined as INightResult | undefined,
    lastVoteResult: undefined as IVoteResult | undefined
  };
}
type GameState = ReturnType<typeof newState>;
type Investigation = { targetId: string; isGuilty: boolean } | { targetId: string; isDetective: boolean };

export class GameStateMachine extends EventEmitter {
  private state?: GameState;
  private room?: IRoom;
  private timers = DEFAULT_TIMER_SETTINGS;
  private clock?: NodeJS.Timeout;
  private botTimers: NodeJS.Timeout[] = [];
  private turns: Turn[] = [];
  private turnIndex = 0;
  private actions = new Map<ActionType, Map<string, string>>();
  private lastSelfSave = new Map<string, number>();
  private usedShot = new Set<string>();
  private investigations = new Map<string, Investigation>();
  private nightDeadline = 0;
  private nightNumber = 0;
  private practicePlayerId?: string;

  async initializeGame(room: IRoom) {
    this.room = room;
    this.timers = { ...DEFAULT_TIMER_SETTINGS, ...room.settings.timers };
    const seats = room.players.filter(p => p.isConnected);
    const humans = seats.filter(seat => !botService.getBotState(seat.oderId));
    this.practicePlayerId = humans.length === 1 && seats.length > 1 ? humans[0].oderId : undefined;
    this.nightNumber = 0;
    const distribution = RoleDistributionService.assignRoles(seats.length, {
      ...room.settings, enableChaosRoles: false,
      enableDetective: room.settings.enableDetective !== false, enableDoctor: room.settings.enableDoctor !== false
    });
    const roles = new Map<string, Role>();
    for (const [i, seat] of seats.entries()) {
      seat.role = distribution.roles[i].role;
      seat.team = ROLE_CONFIGS[seat.role as Role].team;
      seat.status = PlayerStatus.ALIVE;
      roles.set(seat.oderId, seat.role);
    }
    this.state = newState(room, roles);
    room.gameId = this.state._id;
    for (const seat of seats.filter(p => botService.getBotState(p.oderId))) {
      botService.assignRole(seat.oderId, seat.role, seat.team,
        seats.filter(p => p.team === Team.MAFIA).map(p => p.oderId));
    }
    gameLogger.gameStarted(room.code, seats.length);
    return this.state;
  }

  getState() { return this.state; }
  getRoom() { return this.room; }

  getPlayerIdByRole(role: Role) {
    return this.state?.alivePlayers.find(id => this.state!.roleAssignments.get(id) === role);
  }

  startGame() {
    if (this.state?.phase !== GamePhase.LOBBY) throw new Error('Game already started');
    this.enterPhase(GamePhase.ROLE_REVEAL, this.timers.roleReveal, () => {
      if (this.state!.alivePlayers.length === 3) {
        this.state!.dayNumber = 1;
        this.startDiscussion();
      } else {
        this.startNight();
      }
    });
  }

  private enterPhase(phase: GamePhase, duration: number, next?: () => void) {
    const state = this.state!;
    this.clearTimers();
    state.phase = phase;
    state.phaseStartTime = new Date();
    state.currentTimer = duration;
    gameLogger.phaseChanged(this.room!.code, phase, state.dayNumber);
    this.emit('phase:change', phase, { dayNumber: state.dayNumber, timer: duration });
    if (!next) return;
    const deadline = Date.now() + duration * 1000;
    this.clock = setInterval(() => {
      state.currentTimer = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      this.emit('timer:tick', state.currentTimer, phase);
      if (!state.currentTimer) next();
    }, 1000);
  }

  private startNight() {
    const state = this.state!;
    state.dayNumber++;
    this.nightNumber++;
    state.eliminatedToday = undefined;
    state.lastNightResult = undefined;
    state.lastVoteResult = undefined;
    state.votes.clear();
    state.revoting = false;
    this.actions.clear();
    this.turns = NIGHT_TURNS.filter(turn => state.alivePlayers.some(id => this.canAct(id, turn)));
    this.turnIndex = 0;
    this.enterPhase(GamePhase.NIGHT, 3, () => {
      this.nightDeadline = Date.now() + this.timers.nightTotal * 1000;
      this.startNextTurn();
    });
  }

  private canAct(id: string, turn: Turn) {
    const state = this.state!;
    const role = state.roleAssignments.get(id);
    if (!state.alivePlayers.includes(id)) return false;
    if (turn.role === Role.MAFIA) return state.teamAssignments.get(id) === Team.MAFIA;
    if (turn.role === Role.DOCTOR && role === Role.NURSE) return !this.getPlayerIdByRole(Role.DOCTOR);
    if (turn.role === Role.DETECTIVE && role === Role.DEPUTY_DETECTIVE) return !this.getPlayerIdByRole(Role.DETECTIVE);
    return role === turn.role && !(role === Role.VIGILANTE && this.usedShot.has(id));
  }

  private practiceProtection(actorId: string, targetId: string, opening: boolean): boolean {
    return opening && targetId === this.practicePlayerId && Boolean(botService.getBotState(actorId));
  }

  getActionPrompt(id: string) {
    const state = this.state;
    const turn = this.turns[this.turnIndex - 1];
    if (!state || !turn || turn.phase !== state.phase || !this.canAct(id, turn) ||
        this.actions.get(turn.action)?.has(id)) return;
    const lethal = turn.action === ActionType.MAFIA_KILL || turn.action === ActionType.VIGILANTE_KILL;
    const validTargets = state.alivePlayers.filter(target => {
      if (lethal && this.practiceProtection(id, target, this.nightNumber === 1)) return false;
      if (turn.role === Role.DOCTOR) return target !== id || this.lastSelfSave.get(id) !== state.dayNumber - 1;
      if (turn.role === Role.MAFIA || turn.role === Role.DON_MAFIA) return state.teamAssignments.get(target) !== Team.MAFIA;
      return target !== id;
    });
    return { role: turn.role, timer: state.currentTimer, action: turn.action, validTargets };
  }

  private startNextTurn() {
    const state = this.state!;
    const turn = this.turns[this.turnIndex++];
    if (!turn) {
      this.resolveNight();
      this.startDiscussion();
      return;
    }
    if (!state.alivePlayers.some(id => this.canAct(id, turn))) {
      this.startNextTurn();
      return;
    }
    // Reserve a fair share of the total night limit for the remaining roles.
    const remaining = Math.ceil((this.nightDeadline - Date.now()) / 1000);
    const configured = this.turns.slice(this.turnIndex - 1).reduce((sum, t) => sum + this.timers[t.timer], 0);
    const duration = Math.max(1, Math.min(this.timers[turn.timer], Math.floor(remaining * this.timers[turn.timer] / configured)));
    this.enterPhase(turn.phase, duration, () => this.startNextTurn());
    for (const id of state.alivePlayers) {
      const prompt = this.getActionPrompt(id);
      if (!prompt) continue;
      this.emit('action:required', id, prompt);
      if (botService.getBotState(id)) {
        void botService.decideNightAction(id, turn.phase, prompt.validTargets, state).then(decision => {
          if (this.state?.phase !== turn.phase || this.state.dayNumber !== state.dayNumber) return;
          const target = decision.targetId ?? (turn.role === Role.BODYGUARD ? prompt.validTargets[0] : undefined);
          if (target) this.scheduleBot(decision.delay, () => this.processNightAction(id, target, turn.action));
        });
      }
    }
  }

  private scheduleBot(delay: number, act: () => void) {
    const maxDelay = Math.max(50, (this.state!.currentTimer * 1000) - 100);
    this.botTimers.push(setTimeout(act, Math.min(delay, maxDelay)));
  }

  getInvestigation(id: string) { return this.investigations.get(id); }

  processNightAction(id: string, target: string, action: ActionType, confirm?: () => void) {
    const prompt = this.getActionPrompt(id);
    if (!prompt || prompt.action !== action || !prompt.validTargets.includes(target)) return false;
    const state = this.state!;
    let records = this.actions.get(action);
    if (!records) this.actions.set(action, records = new Map());
    records.set(id, target);
    const targetRole = state.roleAssignments.get(target)!;
    if (action === ActionType.DOCTOR_SAVE && target === id) this.lastSelfSave.set(id, state.dayNumber);
    if (action === ActionType.VIGILANTE_KILL) this.usedShot.add(id);
    if (action === ActionType.DETECTIVE_INVESTIGATE) {
      const isGuilty = targetRole !== Role.GODFATHER && state.teamAssignments.get(target) === Team.MAFIA;
      this.investigations.set(id, { targetId: target, isGuilty });
      if (botService.getBotState(id)) botService.updateKnowledge(id, { type: 'INVESTIGATION_RESULT', targetId: target, isGuilty });
    }
    if (action === ActionType.DON_INVESTIGATE) {
      this.investigations.set(id, { targetId: target, isDetective: targetRole === Role.DETECTIVE ||
        (targetRole === Role.DEPUTY_DETECTIVE && !this.getPlayerIdByRole(Role.DETECTIVE)) });
    }
    gameLogger.actionPerformed(this.room!.code, id, action, target);
    confirm?.();
    if (action === ActionType.MAFIA_KILL) this.emit('mafia:votes', Object.fromEntries(records));
    if (state.alivePlayers.every(player => !this.getActionPrompt(player))) this.startNextTurn();
    return true;
  }

  private resolveNight() {
    const state = this.state!;
    const killVotes = this.actions.get(ActionType.MAFIA_KILL);
    const counts = new Map<string, number>();
    for (const target of killVotes?.values() ?? []) counts.set(target, (counts.get(target) ?? 0) + 1);
    const top = Math.max(0, ...counts.values());
    const tied = [...counts].filter(([, count]) => count === top);
    const mafiaTarget = tied.length ? tied[Math.floor(Math.random() * tied.length)][0] : undefined;
    const attacked = new Set(this.actions.get(ActionType.VIGILANTE_KILL)?.values());
    if (mafiaTarget) attacked.add(mafiaTarget);
    const protectedIds = new Set(this.actions.get(ActionType.DOCTOR_SAVE)?.values());
    const guards = this.actions.get(ActionType.BODYGUARD_PROTECT);
    const deaths = new Set<string>();
    const saves: Array<{ playerId: string }> = [];
    for (const target of attacked) {
      if (!state.alivePlayers.includes(target)) continue;
      const guard = [...guards ?? []].find(([, protectedId]) => protectedId === target)?.[0];
      if (protectedIds.has(target) || guard) {
        saves.push({ playerId: target });
        if (guard && !protectedIds.has(target) && !protectedIds.has(guard)) deaths.add(guard);
      } else deaths.add(target);
    }
    for (const id of deaths) this.eliminate(id, 'kill');
    const results = [...deaths].map(playerId => ({ playerId, role: this.publicRole(playerId) }));
    state.lastNightResult = { deaths: results, saves, wasSaved: saves.length > 0, killedPlayerId: results[0]?.playerId,
      killedPlayerRole: results[0]?.role, savedPlayerId: saves[0]?.playerId };
  }

  private startDiscussion() {
    const state = this.state!;
    const winner = this.checkWinConditions();
    this.enterPhase(GamePhase.DAY_DISCUSSION, winner ? this.timers.resolution : this.timers.dayDiscussion,
      () => winner ? this.endGame() : this.startVote());
    if (state.lastNightResult) this.emit('night:result', state.lastNightResult);
    if (winner) return;
    const playerNames = new Map<string, string>(this.room!.players.map(p => [p.oderId, p.username]));
    for (const id of state.alivePlayers.filter(id => botService.getBotState(id))) {
      const { message, delay } = botService.generateChatMessage(id, state.phase, false, { ...state, playerNames });
      if (message) this.scheduleBot(delay, () => this.emit('bot:chat', id, message));
    }
  }

  forceTransitionToVoting() {
    if (this.state?.phase === GamePhase.DAY_DISCUSSION && !this.state.winner) this.startVote();
  }

  private startVote(candidates = [...this.state!.alivePlayers, 'SKIP']) {
    const state = this.state!;
    state.votes.clear();
    state.candidates = candidates;
    this.enterPhase(GamePhase.VOTING, this.timers.voting, () => this.resolveVote());
    this.emit('vote:started', { timer: state.currentTimer, candidates });
    for (const id of state.alivePlayers.filter(id => botService.getBotState(id))) {
      const eligible = candidates.filter(target =>
        target !== id && target !== 'SKIP' && !this.practiceProtection(id, target, state.dayNumber === 1)
      );
      void botService.decideVote(id, eligible, new Map(), state).then(decision => {
        const target = decision.targetId ?? (candidates.includes('SKIP') ? 'SKIP' : undefined);
        if (target && this.state?.phase === GamePhase.VOTING) {
          this.scheduleBot(decision.delay, () => this.processVote(id, target));
        }
      });
    }
  }

  processVote(id: string, target: string) {
    const state = this.state;
    if (!state || state.phase !== GamePhase.VOTING || !state.alivePlayers.includes(id) ||
        state.votes.has(id) || !state.candidates.includes(target) || (target !== 'SKIP' && !state.alivePlayers.includes(target)) ||
        this.practiceProtection(id, target, state.dayNumber === 1)) return false;
    state.votes.set(id, target);
    this.emit('vote:update', this.voteCounts());
    if (state.alivePlayers.every(player => state.votes.has(player))) this.resolveVote();
    return true;
  }

  voteCounts(): Record<string, number> {
    const counts: Record<string, number> = {};
    for (const [id, target] of this.state?.votes ?? []) counts[target] = (counts[target] ?? 0) + (this.state!.roleAssignments.get(id) === Role.MAYOR ? 2 : 1);
    return counts;
  }

  private resolveVote() {
    const state = this.state!;
    const counts = this.voteCounts();
    const max = Math.max(0, ...Object.values(counts));
    const tied = Object.keys(counts).filter(id => counts[id] === max);
    const tieBreaker = this.room!.settings.tieBreaker;
    if (tied.length > 1 && tieBreaker === 'revote' && !state.revoting) {
      state.revoting = true;
      this.emit('vote:tie');
      this.startVote(tied);
      return;
    }
    let choice = tied.length === 1 ? tied[0] : undefined;
    let outcome: IVoteResult['outcome'] = 'no_votes';
    if (choice) {
      outcome = choice === 'SKIP' ? 'skip' : 'eliminated';
    } else if (tied.length > 1) {
      outcome = 'tie';
      if (tieBreaker === 'random') {
        const suspects = tied.filter(id => id !== 'SKIP');
        choice = suspects[Math.floor(Math.random() * suspects.length)];
        outcome = 'random_tiebreak';
      }
    }
    state.eliminatedToday = choice === 'SKIP' ? undefined : choice;
    state.lastVoteResult = {
      eliminatedId: state.eliminatedToday,
      eliminatedRole: state.eliminatedToday ? this.publicRole(state.eliminatedToday) : undefined,
      voteCounts: counts,
      outcome
    };
    if (state.eliminatedToday) {
      this.eliminate(state.eliminatedToday, 'vote');
      if (state.roleAssignments.get(state.eliminatedToday) === Role.JESTER) {
        state.winner = WinCondition.JESTER_WINS;
        state.winningTeam = Team.NEUTRAL;
        state.winningPlayers = [state.eliminatedToday];
      }
    }
    const winner = this.checkWinConditions();
    this.enterPhase(GamePhase.RESOLUTION, this.timers.resolution, () => winner ? this.endGame() : this.startNight());
    this.emit('vote:result', state.lastVoteResult);
  }

  voteResult() {
    return this.state?.lastVoteResult;
  }

  private publicRole(id: string) {
    return this.room?.settings.revealRolesOnDeath ? this.state?.roleAssignments.get(id) : undefined;
  }

  private eliminate(id: string, reason: 'kill' | 'vote' | 'leave') {
    const state = this.state!;
    if (!state.alivePlayers.includes(id)) return;
    state.alivePlayers = state.alivePlayers.filter(player => player !== id);
    state.deadPlayers.push(id);
    const seat = this.room!.players.find(p => p.oderId === id);
    if (seat) seat.status = PlayerStatus.DEAD;
    this.emit('player:eliminated', id, this.publicRole(id), reason);
  }

  handlePlayerLeave(id: string) {
    const state = this.state;
    if (!state || state.phase === GamePhase.GAME_OVER || !state.alivePlayers.includes(id)) return;
    this.eliminate(id, 'leave');
    if (this.checkWinConditions()) { this.endGame(); return; }
    if (state.phase === GamePhase.VOTING) {
      state.candidates = state.candidates.filter(candidate => candidate !== id);
      for (const [voter, target] of state.votes) if (voter === id || target === id) state.votes.delete(voter);
      this.emit('vote:update', this.voteCounts());
      if (state.alivePlayers.every(player => state.votes.has(player))) this.resolveVote();
    } else if (this.turns.some(turn => turn.phase === state.phase) && state.alivePlayers.every(player => !this.getActionPrompt(player))) {
      this.startNextTurn();
    }
  }

  checkWinConditions() {
    const state = this.state;
    if (!state || state.winner) return state?.winner;
    const mafia = state.alivePlayers.filter(id => state.teamAssignments.get(id) === Team.MAFIA).length;
    if (!mafia) { state.winner = WinCondition.TOWN_WINS; state.winningTeam = Team.TOWN; }
    else if (mafia >= state.alivePlayers.length - mafia) { state.winner = WinCondition.MAFIA_WINS; state.winningTeam = Team.MAFIA; }
    if (state.winningTeam) state.winningPlayers = [...state.teamAssignments].filter(([, t]) => t === state.winningTeam).map(([id]) => id);
    return state.winner;
  }

  private endGame() {
    const state = this.state!;
    this.enterPhase(GamePhase.GAME_OVER, 0);
    this.room!.isActive = false;
    this.emit('game:end', state.winner, state.winningTeam, state.winningPlayers);
  }

  private clearTimers() {
    clearInterval(this.clock);
    this.botTimers.forEach(clearTimeout);
    this.botTimers = [];
  }

  destroy() {
    this.clearTimers();
    this.removeAllListeners();
    this.state = undefined;
    this.room = undefined;
  }
}
