import { useEffect, useRef, useState } from 'react';

interface Recognition {
  continuous: boolean;
  lang: string;
  onend: (() => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onresult: ((event: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  start(): void;
  abort(): void;
}

export function useVoiceCommands(active: boolean, onText: (text: string) => void) {
  const browser = window as Window & {
    SpeechRecognition?: new () => Recognition;
    webkitSpeechRecognition?: new () => Recognition;
  };
  const Recognizer = browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
  const callback = useRef(onText);
  callback.current = onText;
  const [error, setError] = useState('');
  useEffect(() => {
    if (!active || !Recognizer) return;
    setError('');
    const recognition = new Recognizer();
    let stopped = false;
    let restart: number | undefined;
    recognition.continuous = true;
    recognition.lang = 'en-IN';
    const start = () => {
      try { recognition.start(); }
      catch {
        stopped = true;
        setError('Voice recognition could not start.');
      }
    };
    recognition.onresult = ({ resultIndex, results }) => {
      if (stopped) return;
      for (let i = resultIndex; i < results.length; i++) {
        if (results[i].isFinal) callback.current(results[i][0].transcript);
      }
    };
    recognition.onerror = ({ error }) => {
      if (stopped || error === 'no-speech') return;
      stopped = true;
      setError('Voice recognition is unavailable. Check your browser and microphone permissions.');
    };
    recognition.onend = () => {
      if (!stopped) restart = window.setTimeout(start, 300);
    };
    start();
    return () => {
      stopped = true;
      window.clearTimeout(restart);
      recognition.abort();
    };
  }, [active, Recognizer]);
  return { supported: Boolean(Recognizer), error };
}
