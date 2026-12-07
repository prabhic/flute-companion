import { useEffect, useState } from 'react';
import { groupSessions, loadSessionRecordings, loadTurns, TURN_ARCHIVE_CHANGED } from '@/audio/agentArchive';
import type { SavedSession } from '@/music/sessionReview';

export function useLatestReview(enabled: boolean) {
  const [session, setSession] = useState<SavedSession>();
  useEffect(() => {
    if (!enabled) return;
    let current = 0;
    const refresh = async () => {
      const revision = ++current;
      try {
        const [turns, recordings] = await Promise.all([loadTurns(), loadSessionRecordings()]);
        if (revision === current) setSession(groupSessions(turns, recordings)[0]);
      } catch {
        if (revision === current) setSession(undefined);
      }
    };
    void refresh();
    window.addEventListener(TURN_ARCHIVE_CHANGED, refresh);
    return () => {
      current++;
      window.removeEventListener(TURN_ARCHIVE_CHANGED, refresh);
    };
  }, [enabled]);
  return session;
}

