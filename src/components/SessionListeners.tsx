import { AudioLines, Orbit, Waypoints } from 'lucide-react';
import { LISTENERS, sessionObservations, type ListenerId, type SavedSession } from '@/music/sessionReview';
import './session-listeners.css';

const icons = { rasa: Orbit, laya: AudioLines, setu: Waypoints };

export function SessionListeners({ session, onAsk, surface }: {
  session?: SavedSession;
  onAsk: (listener: ListenerId) => void;
  surface: 'header' | 'stage';
}) {
  const observations = sessionObservations(session);
  return (
    <div className={`session-listeners session-listeners-${surface}`} role="group" aria-label="Session listeners">
      {(Object.keys(LISTENERS) as ListenerId[]).map(id => {
        const { name, role } = LISTENERS[id];
        const Icon = icons[id];
        const description = `listener-${surface}-${id}`;
        return (
          <div key={id} className={`session-listener listener-${id}`}>
            <button type="button" aria-label={`Ask ${name}`} aria-describedby={description} onClick={() => onAsk(id)}>
              <Icon size={17} aria-hidden="true" />
              {surface === 'header' && <span>{name}</span>}
            </button>
            <span className="session-listener-note" role="tooltip" id={description}>
              <strong>{name} · {role}</strong>
              <span className="session-listener-observation">{observations[id]}</span>
              {session && <span className="session-listener-source">Latest saved session · Local note log</span>}
            </span>
          </div>
        );
      })}
    </div>
  );
}
