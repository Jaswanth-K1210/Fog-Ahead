import { ApiError, type CheckRequest, type CheckResult, type Language, type Mode } from '@fogahead/shared';
import { replayFixture } from '@fogahead/shared/replay';
import { Car, Motorbike, TriangleAlert } from 'lucide-react';
import { type FormEvent, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { checkTrip, OPENING_TRIP, sameTrip } from './api';
import Commutes from './Commutes';
import Result from './Result';

const DAY = 86_400_000;
/** Yesterday in IST, the latest day that has an archived forecast to replay. */
const yesterday = () => new Date(Date.now() + 5.5 * 3_600_000 - DAY).toISOString().slice(0, 10);

type State =
  | { is: 'done'; id: number; result: CheckResult; asked: CheckRequest }
  | { is: 'loading'; slow: boolean }
  | { is: 'failed'; message: string };

const onHash = (changed: () => void) => {
  window.addEventListener('hashchange', changed);
  return () => window.removeEventListener('hashchange', changed);
};

export default function App() {
  const commutes = useSyncExternalStore(onHash, () => location.hash === '#/commutes', () => false);
  const [language, setLanguage] = useState<Language>('en');
  const [from, setFrom] = useState(OPENING_TRIP.from);
  const [to, setTo] = useState(OPENING_TRIP.to);
  const [mode, setMode] = useState<Mode>(OPENING_TRIP.mode);
  const [replay, setReplay] = useState(true);
  const [date, setDate] = useState(OPENING_TRIP.replay_date!);
  const [state, setState] = useState<State>({ is: 'done', id: 0, result: replayFixture, asked: OPENING_TRIP });
  const heading = useRef<HTMLHeadingElement>(null);
  const submitted = useRef(false);
  const checkSeq = useRef(0);
  const pageTitle = useRef<HTMLHeadingElement>(null);
  const shown = useRef(commutes);

  useEffect(() => {
    document.title = commutes ? 'Saved commutes, FogAhead' : 'FogAhead: fog on your road, when you reach it';
    if (shown.current === commutes) return;
    shown.current = commutes;
    window.scrollTo(0, 0);
    pageTitle.current?.focus();
  }, [commutes]);

  const trip: CheckRequest = {
    from: from.trim(), to: to.trim(), mode,
    // A replay starts at 06:00 and tries 5 hours, because fog often lasts longer than the default 3.
    ...(replay && { replay_date: date, depart: `${date}T06:00:00+05:30`, window_hours: 5 }),
  };

  // After a check that the visitor asked for, move to the answer. Not on first load.
  useEffect(() => {
    if (state.is === 'done' && submitted.current) heading.current?.focus();
  }, [state]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (state.is === 'loading') return;
    submitted.current = true;
    if (trip.from.length < 2 || trip.to.length < 2) {
      return setState({ is: 'failed', message: 'Enter a place name of at least 2 letters in both fields.' });
    }
    if (trip.from.toLowerCase() === trip.to.toLowerCase()) {
      return setState({ is: 'failed', message: 'Choose two different places.' });
    }
    setState({ is: 'loading', slow: false });
    const slow = setTimeout(() => setState({ is: 'loading', slow: true }), 6000);
    try {
      const result = await checkTrip(trip);
      clearTimeout(slow);
      setState({ is: 'done', id: ++checkSeq.current, result, asked: trip });
    } catch (error) {
      clearTimeout(slow);
      setState({
        is: 'failed',
        message: error instanceof ApiError ? error.message : 'The answer could not be shown. Check the trip again.',
      });
    }
  }

  return (
    <>
      <header className="sign">
        <div>
          <nav aria-label="Pages">
            <p className="name">FogAhead</p>
            <a href="#/" aria-current={commutes ? undefined : 'page'}>Check a trip</a>
            <a href="#/commutes" aria-current={commutes ? 'page' : undefined}>Saved commutes</a>
          </nav>
          <h1 ref={pageTitle} tabIndex={-1}>
            {commutes ? 'Hear about the fog before you leave' : 'Know where the fog is before you reach it'}
          </h1>
          <p>
            {commutes
              ? `Save a commute and connect Telegram. On the days you choose, FogAhead checks the road before you leave
                and sends a message if dense fog is expected. No message is not a promise of a clear road.`
              : `On winter mornings in North India, a weather app tells you it is foggy at home, but not which part of
                your road will be in fog when you get there, or when to leave to meet less of it.`}
          </p>
        </div>
      </header>

      {commutes && <main><Commutes /></main>}
      {/* Hidden, not removed, so that the trip is still there when the visitor comes back. */}
      <main hidden={commutes}>
        <form onSubmit={submit} aria-label="Your trip">
          <div className="places">
            <label>From
              <input value={from} onChange={(e) => setFrom(e.target.value)} required maxLength={100} autoComplete="off" />
            </label>
            <label>To
              <input value={to} onChange={(e) => setTo(e.target.value)} required maxLength={100} autoComplete="off" />
            </label>
          </div>
          <fieldset className="switch">
            <legend>Travelling by</legend>
            <label><input type="radio" name="mode" checked={mode === 'car'} onChange={() => setMode('car')} />
              <Car size={22} aria-hidden="true" />Car</label>
            <label><input type="radio" name="mode" checked={mode === 'two_wheeler'} onChange={() => setMode('two_wheeler')} />
              <Motorbike size={22} aria-hidden="true" />Two-wheeler</label>
          </fieldset>
          <fieldset className="when">
            <legend>Forecast</legend>
            <label><input type="radio" name="when" checked={!replay} onChange={() => setReplay(false)} />
              Live, leaving from now</label>
            <label><input type="radio" name="when" checked={replay} onChange={() => setReplay(true)} />
              Replay of an archived forecast</label>
            <input type="date" aria-label="Replay date" value={date} max={yesterday()} required={replay}
              disabled={!replay} onChange={(e) => setDate(e.target.value)} />
          </fieldset>
          <div className="go">
            <button type="submit" aria-disabled={state.is === 'loading'}>Check this trip</button>
            {state.is === 'done' && !sameTrip(trip, state.asked) && (
              <p>You changed the trip. Check it to update the road below.</p>
            )}
          </div>
        </form>

        <div role="status" className="message">
          {state.is === 'loading' && (state.slow
            ? 'Still working. This can take up to 30 seconds.'
            : 'Finding the route and the forecast along it.')}
        </div>
        {state.is === 'failed' && (
          <p role="alert" className="message failed"><TriangleAlert size={22} aria-hidden="true" />{state.message}</p>
        )}
        {state.is === 'done' && <Result key={state.id} result={state.result} headingRef={heading}
          language={language} onLanguage={setLanguage} />}
      </main>

      <footer>
        <p>
          Dense fog means visibility under 200 m. A forecast describes an area, not a lane, and it can be wrong.
          Look at the road before you decide.
        </p>
        <p>Weather data by <a href="https://open-meteo.com/">Open-Meteo</a>, CC BY 4.0.</p>
      </footer>
    </>
  );
}
