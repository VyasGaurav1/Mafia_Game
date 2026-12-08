import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { FiCheckCircle, FiFileText, FiLock, FiWifiOff, FiX } from 'react-icons/fi';
import { useGameStore } from '@/store/gameStore';
import { socketService } from '@/services/socketService';
import { GamePhase, IPlayer, IVoteResult, PlayerStatus, Role, ROLE_DISPLAY, Team } from '@/types';
import GameHeader from '@/components/game/GameHeader';
import PhaseBanner, { PhaseAtmosphere, sceneStyle } from '@/components/game/PhaseBanner';
import PlayerGrid from '@/components/game/PlayerGrid';
import ChatPanel from '@/components/game/ChatPanel';
import RoleReveal from '@/components/game/RoleReveal';
import VotingPanel from '@/components/game/VotingPanel';
import GameEndScreen from '@/components/game/GameEndScreen';
import AttentionDialog from '@/components/game/AttentionDialog';
import ActionPrompt from '@/components/game/ActionPrompt';
import NightResultBanner from '@/components/game/NightResultBanner';
import '@/components/game/match.css';

const verdictExplanation: Partial<Record<IVoteResult['outcome'], string>> = {
  random_tiebreak: 'The vote was tied. The tiebreak rule decided the verdict.',
  skip: 'Skip elimination received the most votes.',
  tie: 'The room’s tie rule spared everyone.',
  no_votes: 'The ballot closed without any votes.'
};

function EarlyVote({ players, onRequest }: { players: IPlayer[]; onRequest: (id: string) => void }) {
  const [target, setTarget] = useState('');
  return (
    <details className="match-early-vote">
      <summary>Call an early vote</summary>
      <form onSubmit={e => { e.preventDefault(); if (players.some(p => p.oderId === target)) onRequest(target); }}>
        <label htmlFor="nominee">Nominate a player to open the ballot. You’ll cast your vote when it opens.</label>
        <div><select id="nominee" value={target} onChange={e => setTarget(e.target.value)}>
          <option value="">Choose a player</option>
          {players.map(p => <option key={p.oderId} value={p.oderId}>{p.username}</option>)}
        </select><button className="match-tool" disabled={!target}>Call vote</button></div>
      </form>
    </details>
  );
}

export default function Game() {
  const navigate = useNavigate();
  const leaveDialog = useRef<HTMLDialogElement>(null);
  const [returning, setReturning] = useState(false);
  useEffect(() => {
    for (const scene of ['phase-day', 'phase-night', 'phase-doctor', 'phase-detective', 'phase-ballot', 'mafia-entrance']) {
      const art = new Image();
      art.src = `/images/${scene}.webp`;
    }
  }, []);
  const {
    user, room, myRole, myTeam, teammates, currentPhase, dayNumber, timer, connectionStatus,
    actionRequired, validTargets, hasActed, nightResult, investigationResult, donResult,
    voteCandidates, votes, hasVoted, voteResult, chatMessages, mafiaMessages,
    winner, winningPlayers, mafiaVotes, gameEnded, setError
  } = useGameStore();

  useEffect(() => {
    if (room && !room.isGameActive && currentPhase === GamePhase.LOBBY && !gameEnded) {
      navigate(`/lobby/${room.code}`, { replace: true });
    }
  }, [room, currentPhase, gameEnded, navigate]);

  if (!room || !user) return <main className="match-loading" role="status">Rejoining the table…</main>;

  const me = room.players.find(p => p.oderId === user.oderId);
  const alive = me?.status === PlayerStatus.ALIVE;
  const canRestartPractice = !gameEnded && room.hostId === user.oderId && me?.status === PlayerStatus.DEAD &&
    room.players.every(player => player.oderId === user.oderId || player.oderId.startsWith('bot_'));
  const connected = connectionStatus === 'connected';
  const alivePlayers = room.players.filter(p => p.status === PlayerStatus.ALIVE);
  const nameOf = (id: string) => room.players.find(p => p.oderId === id)?.username ?? 'A player';
  const nightTurn = alive && actionRequired && !hasActed && currentPhase !== GamePhase.VOTING;
  const discussion = currentPhase === GamePhase.DAY_DISCUSSION;
  const voting = currentPhase === GamePhase.VOTING;
  const opening = currentPhase === GamePhase.ROLE_REVEAL;
  const mafiaHours = currentPhase === GamePhase.MAFIA_ACTION || currentPhase === GamePhase.NIGHT;
  const roleCard = myRole && <RoleReveal key={currentPhase} role={myRole} team={myTeam}
    teammates={teammates.map(nameOf)} opening={opening} />;
  const privateResult = (myRole === Role.DETECTIVE || myRole === Role.DEPUTY_DETECTIVE) && investigationResult
    ? `${nameOf(investigationResult.targetId)} appears ${investigationResult.isGuilty ? 'guilty' : 'innocent'}.`
    : myTeam === Team.MAFIA && donResult
      ? `${nameOf(donResult.targetId)} ${donResult.isDetective ? 'is' : 'is not'} the detective.` : '';
  const chat = <ChatPanel messages={chatMessages} mafiaMessages={mafiaMessages} showMafia={myTeam === Team.MAFIA}
    canChat={discussion || voting} mafiaHours={mafiaHours} watching={!alive} connected={connected}
    onSend={(content, isPrivate) => isPrivate ? socketService.sendMafiaChat(room.code, content) : socketService.sendDayChat(room.code, content)} />;
  const roster = <PlayerGrid me={user.oderId} players={room.players} teammates={teammates} />;

  function leave() {
    if (room) socketService.leaveRoom(room.code);
    navigate('/', { replace: true });
  }

  async function returnToLobby() {
    if (!room || returning) return;
    setReturning(true);
    try {
      await socketService.returnToLobby(room.code);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not return the table to the lobby.');
    } finally {
      setReturning(false);
    }
  }

  return (
    <div className="match-shell" data-room-phase={currentPhase} style={sceneStyle(currentPhase)}>
      <PhaseAtmosphere key={`${dayNumber}-${currentPhase}`} phase={currentPhase} day={dayNumber} />
      <div className="match-frame">
        <GameHeader roomCode={room.code} onLeave={() => gameEnded ? leave() : leaveDialog.current?.showModal()} />
        {!connected && <p role="status" className="match-network"><FiWifiOff /> Reconnecting to the table…</p>}
        {canRestartPractice && <section className="match-panel match-practice-restart">
          <p>You’re out of this practice round.</p>
          <button type="button" className="match-primary" onClick={returnToLobby} disabled={!connected || returning}>
            {returning ? 'Returning…' : 'Back to practice lobby'}
          </button>
        </section>}
        {currentPhase === GamePhase.RESOLUTION && voteResult &&
          (alive || room.settings.allowSpectators !== false || voteResult.eliminatedId === user.oderId) &&
          <AttentionDialog label="Ballot result" reopenLabel="See the verdict" timer={timer}>
            <section className="match-panel match-report match-verdict">
              <span className="match-verdict-mark" aria-hidden="true"><FiFileText /></span>
              <p className="match-kicker">Ballot result</p>
              <h2>{voteResult.eliminatedId ? `${nameOf(voteResult.eliminatedId)} was eliminated.` : 'No one was eliminated.'}</h2>
              {verdictExplanation[voteResult.outcome] && <p className="match-muted">{verdictExplanation[voteResult.outcome]}</p>}
              {voteResult.eliminatedRole && <p>Their role was <strong>{ROLE_DISPLAY[voteResult.eliminatedRole].name}</strong>.</p>}
              {Object.keys(voteResult.voteCounts).length > 0 && <ul className="match-tally" aria-label="Final vote totals">
                {Object.entries(voteResult.voteCounts).sort(([, a], [, b]) => b - a).map(([id, count]) =>
                  <li key={id}><span>{id === 'SKIP' ? 'Skip elimination' : nameOf(id)}</span><strong>{count}</strong></li>)}
              </ul>}
            </section>
          </AttentionDialog>}
        {gameEnded && winner ? (
          <GameEndScreen winner={winner} players={room.players} won={winningPlayers.some(p => p.oderId === user.oderId)}
            observing={!myRole} host={room.hostId === user.oderId} connected={connected && !returning} onRematch={returnToLobby} />
        ) : !alive && room.settings.allowSpectators === false ? (
          <main className="match-panel match-waiting">
            <p className="match-kicker">Out of the round</p>
            <h1>You’ve left the table</h1>
            <p>Spectating is off for this room. Stay here for the final result or use Leave to return home.</p>
          </main>
        ) : (
          <main>
            <PhaseBanner phase={currentPhase} day={dayNumber} timer={timer} canAct={nightTurn} watching={!alive} />
            <div className="match-identity">
              <span><span className={alive ? 'match-live-dot' : 'match-out-dot'} />{user.username}
                <small> · {alive ? 'Alive' : me?.status === PlayerStatus.DEAD ? 'Eliminated · Spectating' : 'Spectating'}</small></span>
              {!opening && roleCard}
            </div>
            <div className="match-layout">
              <div className="match-main-column">
                {opening && roleCard}
                {nightTurn && connected && <AttentionDialog key={`${dayNumber}-${currentPhase}`}
                  label="Your private night action" reopenLabel="Open my night action" timer={timer}>
                  <ActionPrompt phase={currentPhase} targets={alivePlayers.filter(p => validTargets.includes(p.oderId))}
                    currentUserId={user.oderId} onConfirm={id => socketService.performNightAction(room.code, id)} />
                </AttentionDialog>}
                {hasActed && !voting && <p className="match-note match-confirmation" role="status"><FiCheckCircle aria-hidden="true" /> Your action is in.</p>}
                {currentPhase === GamePhase.MAFIA_ACTION && alive && myTeam === Team.MAFIA && Object.keys(mafiaVotes).length > 0 &&
                  <section className="match-panel"><p className="match-kicker"><FiLock /> Mafia choices</p>
                    <ul>{Object.entries(mafiaVotes).map(([id, target]) => <li key={id}>{nameOf(id)} chose {nameOf(target)}.</li>)}</ul>
                  </section>}
                {privateResult && <p className="match-note" role="status"><FiLock /><span><strong>Private finding</strong> {privateResult}</span></p>}
                {discussion && nightResult && <AttentionDialog key={`dawn-${dayNumber}`} label="Dawn report"
                  reopenLabel="Read the dawn report" timer={timer}>
                  <NightResultBanner result={nightResult} players={room.players} />
                </AttentionDialog>}
                {voting && <VotingPanel players={alivePlayers} candidates={voteCandidates} votes={votes} hasVoted={hasVoted}
                  currentUserId={user.oderId} canVote={alive && connected} timer={timer} onVote={id => socketService.castVote(room.code, id)} />}
                {discussion ? chat : roster}
                {discussion && alive && connected && <EarlyVote players={alivePlayers.filter(p => p.oderId !== user.oderId)}
                  onRequest={id => socketService.requestRemovalVote(room.code, id)} />}
              </div>
              <aside className="match-side-column">{discussion ? roster : chat}</aside>
            </div>
          </main>
        )}
      </div>
      <dialog ref={leaveDialog} className="match-dialog" aria-label="Leave the game">
        <article className="match-leave-card">
          <button aria-label="Close" className="match-tool match-dialog-close" onClick={() => leaveDialog.current?.close()}><FiX /></button>
          <h2>Leave the game?</h2><p>You’ll leave this table while the round is in progress.</p>
          <div><button autoFocus className="match-primary" onClick={() => leaveDialog.current?.close()}>Stay at the table</button>
            <button className="match-tool" onClick={leave}>Leave game</button></div>
        </article>
      </dialog>
    </div>
  );
}
