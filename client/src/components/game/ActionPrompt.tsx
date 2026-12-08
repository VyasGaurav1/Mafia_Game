import { useState } from 'react';
import { FiArrowRight, FiCheck } from 'react-icons/fi';
import { GamePhase, IPlayer } from '@/types';

const prompts: Partial<Record<GamePhase, [string, string]>> = {
  [GamePhase.MAFIA_ACTION]: ['Choose the Mafia’s target', 'Confirm target'],
  [GamePhase.DON_ACTION]: ['Look for the detective', 'Investigate player'],
  [GamePhase.DETECTIVE_ACTION]: ['Investigate a suspect', 'Investigate player'],
  [GamePhase.DOCTOR_ACTION]: ['Who will you protect?', 'Protect player'],
  [GamePhase.BODYGUARD_ACTION]: ['Who will you guard?', 'Guard player'],
  [GamePhase.VIGILANTE_ACTION]: ['Choose your one shot', 'Take the shot'],
  [GamePhase.VOTING]: ['Cast your ballot', 'Cast vote'],
};

interface ActionPromptProps {
  phase: GamePhase;
  targets: IPlayer[];
  currentUserId: string;
  onConfirm: (id: string) => void;
  votes?: Record<string, number>;
  allowSkip?: boolean;
}

export default function ActionPrompt({ phase, targets, currentUserId, onConfirm, votes, allowSkip }: ActionPromptProps) {
  const [selected, setSelected] = useState('');
  const [title, verb] = prompts[phase] ?? ['Choose a player', 'Confirm choice'];
  const choices = targets.map(p => ({ id: p.oderId, name: p.username + (p.oderId === currentUserId ? ' (you)' : '') }));
  if (allowSkip) choices.push({ id: 'SKIP', name: 'Skip elimination' });
  const chosen = choices.find(option => option.id === selected);
  return (
    <section className="match-panel match-action">
      <p className="match-kicker">{phase === GamePhase.VOTING ? 'Town ballot' : 'Private action'}</p>
      <h2>{title}</h2>
      {phase === GamePhase.VIGILANTE_ACTION && <p className="match-muted">To keep your shot, let the timer run out.</p>}
      <fieldset className="match-choices">
        <legend className="sr-only">{title}</legend>
        {choices.map(option => (
          <label key={option.id} className="match-choice">
            <input type="radio" name="target" value={option.id} checked={chosen?.id === option.id} onChange={() => setSelected(option.id)} />
            <span className="match-radio" aria-hidden="true">{chosen?.id === option.id && <FiCheck />}</span>
            <span>{option.name}</span>
            {votes && <small>{votes[option.id] || 0} votes</small>}
          </label>
        ))}
      </fieldset>
      {choices.length === 0 ? <p className="match-muted">There are no eligible players this turn.</p> :
        <button className="match-primary match-action-confirm" disabled={!chosen} onClick={() => chosen && onConfirm(chosen.id)}>{verb} <FiArrowRight aria-hidden="true" /></button>}
    </section>
  );
}
