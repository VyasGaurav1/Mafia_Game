import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { FiEye, FiFlag, FiKey, FiLock, FiMoon, FiUsers, FiX } from 'react-icons/fi';
import { Role, ROLE_DISPLAY, Team } from '@/types';
import './role-card.css';

const moves: Partial<Record<Role, string>> = {
  [Role.VILLAGER]: 'Listen for contradictions, share what you know, and vote during the day.',
  [Role.MAFIA]: 'Choose a target with your team at night. Keep your identity hidden during the day.',
  [Role.GODFATHER]: 'Choose a target with your team at night. Detective investigations show you as innocent.',
  [Role.DON_MAFIA]: 'Choose a target with your team, then investigate one player to find the Detective.',
  [Role.DOCTOR]: 'Protect one player from an attack each night. You can protect yourself on alternate nights.',
  [Role.NURSE]: 'Take over the Doctor’s ability if the Doctor is eliminated.',
  [Role.DETECTIVE]: 'Investigate one player each night. The Godfather appears innocent.',
  [Role.DEPUTY_DETECTIVE]: 'Take over the Detective’s investigations if the Detective is eliminated.',
  [Role.BODYGUARD]: 'Guard one player at night. If they’re attacked, you can die in their place.',
  [Role.VIGILANTE]: 'You have one shot for the whole game. Let the timer run out if you want to save it.',
  [Role.MAYOR]: 'Your ballot counts as two votes.',
  [Role.JESTER]: 'Make the town suspect you so they vote you out.',
};

const portraits: Partial<Record<Role, string>> = {
  [Role.VILLAGER]: '/images/role-villager.webp',
  [Role.MAFIA]: '/images/role-mafia.webp',
  [Role.GODFATHER]: '/images/role-mafia.webp',
  [Role.DON_MAFIA]: '/images/role-mafia.webp',
  [Role.DOCTOR]: '/images/role-doctor.webp',
  [Role.NURSE]: '/images/role-doctor.webp',
  [Role.DETECTIVE]: '/images/role-detective.webp',
  [Role.DEPUTY_DETECTIVE]: '/images/role-detective.webp',
};

const factions = {
  [Team.TOWN]: { label: 'Town', ink: '#addaca', objective: 'Find and eliminate every Mafia member.' },
  [Team.MAFIA]: { label: 'Mafia', ink: '#ffc0ae', objective: 'Match or outnumber everyone else still alive.' },
  [Team.NEUTRAL]: { label: 'Neutral', ink: '#e4c4ff', objective: '' },
};

interface RoleRevealProps {
  role: Role;
  team: Team | null;
  teammates: string[];
  opening: boolean;
}

export default function RoleReveal({ role, team, teammates, opening }: RoleRevealProps) {
  const card = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [revealed, setRevealed] = useState(false);
  const info = ROLE_DISPLAY[role];
  const faction = team ?? info.team;
  const { label, ink, objective } = factions[faction];
  const condition = role === Role.JESTER ? 'Get eliminated by the town vote.' : objective;
  const portrait = portraits[role];

  useEffect(() => {
    if (opening && card.current && !card.current.open) card.current.showModal();
    if (opening && portrait) new Image().src = portrait;
  }, [opening, portrait]);

  useEffect(() => {
    if (revealed) heading.current?.focus({ preventScroll: true });
  }, [revealed]);

  function openCard() {
    setRevealed(!opening);
    card.current?.showModal();
  }

  return (
    <div className={opening ? 'match-role-intro match-panel' : 'match-role-control'}>
      {opening && <div><p className="match-kicker"><FiLock aria-hidden="true" /> Private</p><h2>Your role card</h2></div>}
      <button type="button" className={opening ? 'match-primary' : 'match-tool'} onClick={openCard}>
        <FiEye aria-hidden="true" />{opening ? 'Open role card' : 'My role'}
      </button>
      <dialog ref={card} className="match-dialog match-attention private-role-dialog"
        aria-label="Your private role card" data-revealed={revealed} onClose={() => setRevealed(false)}>
        <header className="private-role-header">
          <p><FiLock aria-hidden="true" /> Private role card</p>
          <button type="button" className="match-tool" aria-label="Close role card" onClick={() => card.current?.close()}>
            <FiX aria-hidden="true" />
          </button>
        </header>
        {revealed ? (
          <article className="private-role-face" data-faction={faction} style={{ '--role-ink': ink } as CSSProperties}>
            <div className="private-role-art" aria-hidden="true">
              {portrait ? <img alt="" src={portrait} /> : <span className="private-role-mark">{info.icon}</span>}
              <span className="private-role-insignia">{info.icon}</span>
            </div>
            <div className="private-role-details">
              <p className="private-role-faction">{label} faction</p>
              <h2 tabIndex={-1} ref={heading}>{info.name}</h2>
              <dl className="private-role-rules">
                <div>
                  <dt><FiMoon aria-hidden="true" /> Your move</dt>
                  <dd>{moves[role] ?? info.description}</dd>
                </div>
                {condition && <div><dt><FiFlag aria-hidden="true" /> How you win</dt><dd>{condition}</dd></div>}
                {teammates.length > 0 && <div>
                  <dt><FiUsers aria-hidden="true" /> Your Mafia allies</dt>
                  <dd><ul className="private-role-allies">{teammates.map((name, index) => <li key={index}>{name}</li>)}</ul></dd>
                </div>}
              </dl>
            </div>
          </article>
        ) : (
          <article className="private-role-back">
            <div className="private-role-seal" aria-hidden="true"><FiKey /></div>
            <h2>Your role card</h2>
            <p>Turn the card over when only you can see your screen.</p>
          </article>
        )}
        <footer className="private-role-footer">
          {revealed ? <button type="button" className="match-tool" onClick={() => card.current?.close()}>Hide my card</button> :
            <button type="button" className="match-primary" autoFocus onClick={() => setRevealed(true)}>
              <FiEye aria-hidden="true" /> Reveal my role
            </button>}
        </footer>
      </dialog>
    </div>
  );
}
