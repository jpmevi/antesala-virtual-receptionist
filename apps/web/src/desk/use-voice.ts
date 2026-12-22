'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { Locale } from '@antesala/contracts';

interface Recognition extends EventTarget {
  lang: string;
  interimResults: boolean;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type Constructor = new () => Recognition;
const find = () => {
  const w = window as unknown as { SpeechRecognition?: Constructor; webkitSpeechRecognition?: Constructor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
};
const never = () => () => {};

/** Speech to text with the browser's own service. Nothing is recorded or stored by this site. */
export function useVoice(locale: Locale, { onText, onDone, onProblem }: { onText(text: string): void; onDone(text: string): void; onProblem(kind: 'blocked' | 'missing'): void }) {
  const supported = useSyncExternalStore(never, () => Boolean(find()), () => true);
  const [listening, setListening] = useState(false);
  const active = useRef<Recognition | null>(null);

  const stop = useCallback(() => active.current?.stop(), []);
  const start = useCallback(() => {
    const Recognizer = find();
    if (!Recognizer) return onProblem('missing');
    const recognizer = new Recognizer();
    let heard = '';
    recognizer.lang = locale === 'es' ? 'es-GT' : 'en-US';
    recognizer.interimResults = true;
    recognizer.onresult = ({ results }) => {
      heard = Array.from(results, (r) => r[0]!.transcript).join(' ').trim();
      onText(heard);
    };
    recognizer.onerror = ({ error }) => {
      if (error === 'not-allowed' || error === 'service-not-allowed') onProblem('blocked');
    };
    recognizer.onend = () => {
      setListening(false);
      active.current = null;
      if (heard) onDone(heard);
    };
    active.current = recognizer;
    setListening(true);
    recognizer.start();
  }, [locale, onText, onDone, onProblem]);

  useEffect(() => () => active.current?.abort(), []);
  return { supported, listening, start, stop };
}

export function speak(text: string, locale: Locale) {
  if (!('speechSynthesis' in window)) return;
  window.speechSynthesis.cancel();
  const words = new SpeechSynthesisUtterance(text);
  words.lang = locale === 'es' ? 'es-MX' : 'en-US';
  window.speechSynthesis.speak(words);
}
