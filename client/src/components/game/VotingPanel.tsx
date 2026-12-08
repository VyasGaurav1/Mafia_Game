import { FiCheckCircle } from 'react-icons/fi';
import { IPlayer, GamePhase } from '@/types';
import ActionPrompt from './ActionPrompt';
import AttentionDialog from './AttentionDialog';

interface VotingPanelProps {
  players: IPlayer[];
  candidates: string[];
  votes: Record<string, number>;
  hasVoted: string[];
  currentUserId: string;
  canVote: boolean;
  timer: number;
  onVote: (target: string) => void;
}

export default function VotingPanel({ players, candidates, votes, hasVoted, currentUserId, canVote, timer, onVote }: VotingPanelProps) {
  const choices = players.filter(p => candidates.includes(p.oderId));
  const allowSkip = candidates.includes('SKIP');
  const submitted = hasVoted.includes(currentUserId);
  return <>
    {canVote && !submitted && candidates.length > 0 &&
      <AttentionDialog key={candidates.join(',')} label="Town ballot" reopenLabel="Open my ballot" timer={timer}>
        <ActionPrompt phase={GamePhase.VOTING} targets={choices} currentUserId={currentUserId}
          votes={votes} allowSkip={allowSkip} onConfirm={onVote} />
      </AttentionDialog>}
    <section className={submitted ? 'match-panel match-confirmation' : 'match-panel'} aria-live="polite">
      <p className="match-kicker"><FiCheckCircle aria-hidden="true" /> Town ballot</p>
      <h2>{submitted ? 'Your vote is in' : 'Voting in progress'}</h2>
      <p className="match-muted">{hasVoted.length} of {players.length} players have voted.</p>
      {submitted && <p className="match-muted">The verdict appears after everyone votes or the timer runs out.</p>}
      <ul className="match-tally">{Object.entries(votes).filter(([, count]) => count > 0).map(([id, count]) =>
        <li key={id}><span>{id === 'SKIP' ? 'Skip elimination' : players.find(p => p.oderId === id)?.username}</span><strong>{count}</strong></li>)}</ul>
    </section>
  </>;
}
