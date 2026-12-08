import { FormEvent, useEffect, useRef, useState } from 'react';
import { FiLock, FiMessageCircle, FiSend } from 'react-icons/fi';
import { IChatMessage } from '@/types';

interface ChatPanelProps {
  messages: IChatMessage[];
  mafiaMessages: IChatMessage[];
  showMafia: boolean;
  canChat: boolean;
  mafiaHours: boolean;
  watching: boolean;
  connected: boolean;
  onSend: (content: string, privateChat: boolean) => void;
}

export default function ChatPanel({ messages, mafiaMessages, showMafia, canChat, mafiaHours, watching, connected, onSend }: ChatPanelProps) {
  const [channel, setChannel] = useState<'town' | 'mafia'>('town');
  const [drafts, setDrafts] = useState({ town: '', mafia: '' });
  const history = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const privateChat = showMafia && channel === 'mafia';
  const current = privateChat ? mafiaMessages : messages;
  const available = !watching && connected && (privateChat ? mafiaHours : canChat);

  useEffect(() => {
    setChannel(showMafia && mafiaHours ? 'mafia' : 'town');
  }, [showMafia, mafiaHours]);

  useEffect(() => { follow.current = true; }, [channel]);
  useEffect(() => {
    if (follow.current && history.current) history.current.scrollTop = history.current.scrollHeight;
  }, [channel, current]);

  function send(event: FormEvent) {
    event.preventDefault();
    const content = drafts[channel].trim();
    if (content && available) {
      onSend(content, privateChat);
      setDrafts(previous => ({ ...previous, [channel]: '' }));
      follow.current = true;
    }
  }

  return (
    <section className="match-panel match-chat">
      <div className="match-panel-heading">
        <h2>{privateChat ? <FiLock aria-hidden="true" /> : <FiMessageCircle aria-hidden="true" />}{privateChat ? 'Mafia chat' : 'Town chat'}</h2>
        {showMafia && <div className="match-channel" aria-label="Chat channel">
          <button aria-pressed={!privateChat} onClick={() => setChannel('town')}>Town</button>
          <button aria-pressed={privateChat} onClick={() => setChannel('mafia')}>Mafia</button>
        </div>}
      </div>
      <div ref={history} className="match-chat-log" role="log" aria-label={privateChat ? 'Mafia messages' : 'Town messages'} aria-live="polite"
        onScroll={e => { const log = e.currentTarget; follow.current = log.scrollHeight - log.scrollTop - log.clientHeight < 40; }}>
        {!current.length && <p className="match-empty-chat">{privateChat ? 'Private messages from your team appear here.' : 'The table’s conversation appears here.'}</p>}
        {current.map(message => message.type === 'system' || message.isSystem
          ? <p key={message.id} className="match-system-message">{message.content}</p>
          : <div className="match-message" key={message.id}>
            <strong>{message.senderUsername || message.sender?.username}</strong>
            <time>{new Date(message.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time>
            <p>{message.content}</p>
          </div>)}
      </div>
      {available ? <form className="match-compose" onSubmit={send}>
        <input aria-label={privateChat ? 'Message the Mafia' : 'Message the town'} value={drafts[channel]} maxLength={500}
          placeholder={privateChat ? 'Message your team…' : 'Message the town…'}
          onChange={event => setDrafts({ ...drafts, [channel]: event.target.value })} />
        <button aria-label="Send message" disabled={!drafts[channel].trim()}><FiSend /></button>
      </form> : <p className="match-chat-status"><FiLock aria-hidden="true" />{
        watching ? 'Spectators can read the conversation.' : !connected ? 'Reconnecting to chat…' :
        privateChat ? 'Mafia chat opens when the Mafia wake.' : 'Town chat opens for discussion and voting.'
      }</p>}
    </section>
  );
}
