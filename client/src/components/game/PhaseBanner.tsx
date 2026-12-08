import type { CSSProperties } from 'react';
import type { IconType } from 'react-icons';
import {
  FiAward, FiCheckSquare, FiClock, FiCrosshair, FiEye, FiFileText, FiHeart, FiKey,
  FiMoon, FiSearch, FiShield, FiSunrise, FiUsers
} from 'react-icons/fi';
import { FaUserSecret } from 'react-icons/fa';
import { GamePhase } from '@/types';

interface Scene {
  title: string;
  instruction: string;
  icon: IconType;
  accent: string;
  sky: string;
  stage: 'Opening' | 'Night' | 'Day' | 'Ballot' | 'Verdict';
}

const scenes: Record<GamePhase, Scene> = {
  [GamePhase.LOBBY]: { title: 'The waiting room', instruction: 'Take a seat at the table.', icon: FiUsers, accent: '#d8c59f', sky: '#5d544a', stage: 'Opening' },
  [GamePhase.ROLE_REVEAL]: { title: 'The cards are dealt', instruction: 'Open your role card to see who you play and how you win.', icon: FiKey, accent: '#e7cc9b', sky: '#826944', stage: 'Opening' },
  [GamePhase.NIGHT]: { title: 'Night falls', instruction: 'The town goes quiet. Watch for your turn.', icon: FiMoon, accent: '#b9c9ff', sky: '#425c91', stage: 'Night' },
  [GamePhase.MAFIA_ACTION]: { title: 'The Mafia meet', instruction: 'The Mafia are choosing a target in secret.', icon: FaUserSecret, accent: '#ffa49d', sky: '#963b41', stage: 'Night' },
  [GamePhase.DON_ACTION]: { title: 'The Don investigates', instruction: 'The Don is looking for the town detective.', icon: FiEye, accent: '#e4b9f9', sky: '#79578a', stage: 'Night' },
  [GamePhase.DETECTIVE_ACTION]: { title: 'Detective on the case', instruction: 'The detective is investigating a suspect.', icon: FiSearch, accent: '#a3d8ff', sky: '#3e769c', stage: 'Night' },
  [GamePhase.DOCTOR_ACTION]: { title: 'The doctor’s rounds', instruction: 'The doctor is choosing someone to protect tonight.', icon: FiHeart, accent: '#93e0c7', sky: '#357b70', stage: 'Night' },
  [GamePhase.BODYGUARD_ACTION]: { title: 'The bodyguard stands watch', instruction: 'The bodyguard is choosing someone to defend.', icon: FiShield, accent: '#a2dedc', sky: '#387980', stage: 'Night' },
  [GamePhase.VIGILANTE_ACTION]: { title: 'The vigilante’s watch', instruction: 'The vigilante can take their one shot or let the night pass.', icon: FiCrosshair, accent: '#ffc59c', sky: '#9a6142', stage: 'Night' },
  [GamePhase.DAY_DISCUSSION]: { title: 'Daybreak', instruction: 'The town is awake. Share your suspicions before the ballot opens.', icon: FiSunrise, accent: '#ffdc9c', sky: '#bb9256', stage: 'Day' },
  [GamePhase.VOTING]: { title: 'The town votes', instruction: 'Choose who leaves the table, or vote to spare everyone.', icon: FiCheckSquare, accent: '#fdc899', sky: '#916449', stage: 'Ballot' },
  [GamePhase.RESOLUTION]: { title: 'The verdict', instruction: 'The ballots are in. The town learns the outcome.', icon: FiFileText, accent: '#c5bfdc', sky: '#796b91', stage: 'Verdict' },
  [GamePhase.GAME_OVER]: { title: 'Case closed', instruction: 'The final roles are revealed.', icon: FiAward, accent: '#e8d09f', sky: '#8c754c', stage: 'Verdict' },
};

export function getScene(phase: GamePhase) {
  return scenes[phase] ?? scenes[GamePhase.NIGHT];
}

export function sceneStyle(phase: GamePhase): CSSProperties {
  const scene = getScene(phase);
  return { '--sky': scene.sky, '--phase-ink': scene.accent } as CSSProperties;
}

const transitionCopy: Partial<Record<GamePhase, string>> = {
  [GamePhase.ROLE_REVEAL]: 'Keep your identity secret.',
  [GamePhase.NIGHT]: 'The town goes quiet.',
  [GamePhase.DAY_DISCUSSION]: 'The town wakes.',
  [GamePhase.VOTING]: 'Who will the town send away?',
  [GamePhase.RESOLUTION]: 'The ballots are in.',
};

export function PhaseAtmosphere({ phase, day }: { phase: GamePhase; day: number }) {
  const scene = getScene(phase);
  const Icon = scene.icon;
  const caption = scene.stage === 'Opening' ? 'Your secret role' :
    `${scene.stage === 'Night' ? 'Night' : 'Day'} ${Math.max(1, day)}`;
  return <>
    <div className="match-atmosphere" aria-hidden="true"><div className="match-world-art" /></div>
    {phase !== GamePhase.LOBBY && <div className="match-phase-curtain" aria-hidden="true">
      <div className="match-phase-title">
        <Icon />
        <p>{caption}</p>
        <strong>{scene.title}</strong>
        {transitionCopy[phase] && <span>{transitionCopy[phase]}</span>}
      </div>
    </div>}
  </>;
}

export function PhaseClock({ timer }: { timer: number }) {
  const seconds = Math.max(0, Math.ceil(timer));
  return <div className="match-clock" data-urgent={seconds > 0 && seconds <= 8} role="timer" aria-label={`${seconds} seconds remaining`}>
    <FiClock aria-hidden="true" /><span>{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</span>
  </div>;
}

interface PhaseBannerProps {
  phase: GamePhase;
  day: number;
  timer: number;
  canAct: boolean;
  watching: boolean;
}

export default function PhaseBanner({ phase, day, timer, canAct, watching }: PhaseBannerProps) {
  const scene = getScene(phase);
  const Icon = scene.icon;
  const stamp = scene.stage === 'Opening' ? 'Opening' : `${scene.stage === 'Night' ? 'Night' : 'Day'} ${Math.max(1, day)}`;
  return (
    <section className="match-phase" data-phase={phase} style={{ '--sky': scene.sky, '--phase-ink': scene.accent } as CSSProperties}>
      <div className="match-phase-content" key={phase}>
        <p className="match-kicker"><Icon aria-hidden="true" /> {stamp}</p>
        <h1 aria-live="polite">{scene.title}</h1>
        <p>{watching ? 'You’re watching this round. Follow the table as the game unfolds.' : canAct ? 'It’s your turn. Choose a player in the action window.' : scene.instruction}</p>
      </div>
      <PhaseClock timer={timer} />
    </section>
  );
}
