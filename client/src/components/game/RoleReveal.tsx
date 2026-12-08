import { useEffect, useRef, useState } from 'react';
import { FiEye, FiKey, FiLock, FiX } from 'react-icons/fi';
import { Role, ROLE_DISPLAY, Team } from '@/types';

interface RoleRevealProps {
  role: Role;
  team: Team | null;
  teammates: string[];
  opening: boolean;
}

export default function RoleReveal({ role, team, teammates, opening }: RoleRevealProps) {
  const card = useRef<HTMLDialogElement>(null);
  const [revealed, setRevealed] = useState(false);
  const info = ROLE_DISPLAY[role];

  useEffect(() => {
    if (opening && card.current && !card.current.open) card.current.showModal();
  }, [opening]);

  if (!info) return null;
  function openCard() {
    setRevealed(!opening);
    card.current?.showModal();
  }
  return (
    <div className={opening ? 'match-role-intro match-panel' : 'match-role-control'}>
      {opening && <div><p className="match-kicker"><FiLock aria-hidden="true" /> Private</p><h2>Your role card</h2></div>}
      <button className={opening ? 'match-primary' : 'match-tool'} onClick={openCard}>
        <FiEye aria-hidden="true" />{opening ? 'Open role card' : 'My role'}
      </button>
      <dialog ref={card} className="match-dialog match-attention" aria-label="Your private role card"
        onClose={() => setRevealed(false)}>
        <article className="match-role-card">
          <button className="match-dialog-close match-tool" aria-label="Close role card" onClick={() => card.current?.close()}><FiX /></button>
          <p className="match-kicker"><FiLock aria-hidden="true" /> Your private role</p>
          <div className="match-role-emblem"><FiKey aria-hidden="true" /></div>
          {revealed ? <>
            <h2>{info.name}</h2>
            <p className="match-role-team">{team === Team.NEUTRAL ? 'Neutral' : team === Team.MAFIA ? 'Mafia team' : 'Town team'}</p>
            <p>{role === Role.DOCTOR ? 'Protect one player from an attack each night. You can protect yourself on alternate nights.' : info.description}</p>
            {teammates.length > 0 && <p className="match-allies"><strong>Your Mafia allies</strong> {teammates.join(', ')}</p>}
            <button className="match-primary" onClick={() => card.current?.close()}>Hide my card</button>
          </> : <>
            <h2>Your role card</h2>
            <p>Turn the card over when only you can see your screen.</p>
            <button className="match-primary" autoFocus onClick={() => setRevealed(true)}><FiEye aria-hidden="true"/> Reveal my role</button>
          </>}
        </article>
      </dialog>
    </div>
  );
}
