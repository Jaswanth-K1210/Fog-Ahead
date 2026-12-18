import { type ApiError, type Commute, type CommuteRequest, type Day, type Language, type Mode } from '@fogahead/shared';
import { Car, CircleCheck, Motorbike, TriangleAlert } from 'lucide-react';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { deleteCommute, listCommutes, saveCommute } from './api';
import { useCall } from './useCall';

const DAYS: [Day, string][] = [
  ['mon', 'Monday'], ['tue', 'Tuesday'], ['wed', 'Wednesday'], ['thu', 'Thursday'], ['fri', 'Friday'],
  ['sat', 'Saturday'], ['sun', 'Sunday'],
];
const WEEKDAYS: Day[] = ['mon', 'tue', 'wed', 'thu', 'fri'];

export function daysInWords(days: Day[]) {
  if (days.length === 7) return 'every day';
  if (days.length === 5 && WEEKDAYS.every((d) => days.includes(d))) return 'Monday to Friday';
  return DAYS.filter(([d]) => days.includes(d)).map(([, name]) => name).join(', ');
}

/** No answer does not mean that nothing was saved: the answer itself can get lost. */
const maySaved = (e: ApiError) => e.code === 'network' || e.status === 503 || e.status === 504;

const Failed = ({ children }: { children: React.ReactNode }) => (
  <p role="alert" className="message failed"><TriangleAlert size={22} aria-hidden="true" /><span>{children}</span></p>
);

type Reload = () => Promise<Commute[] | undefined>;

function Telegram({ commute: { id, telegram }, reload }: { commute: Commute; reload: Reload }) {
  const [waiting, setWaiting] = useState(false);
  const [checking, setChecking] = useState(false);
  if (telegram.linked) {
    return (
      <p className="linked"><CircleCheck size={22} aria-hidden="true" />
        Telegram connected. A message comes before you leave if dense fog is expected.</p>
    );
  }
  async function check() {
    if (checking) return;
    setChecking(true);
    setWaiting(false);
    const list = await reload();
    setChecking(false);
    setWaiting(!!list?.some((c) => c.id === id && !c.telegram.linked));
  }
  return (
    <div className="telegram">
      <h4>Connect Telegram to get the morning message</h4>
      <ol>
        <li>
          {telegram.url
            ? <><a href={telegram.url} target="_blank" rel="noreferrer">Open the FogAhead bot in Telegram</a> and press Start.</>
            : 'Open the FogAhead bot in Telegram. This server has no link to it yet.'}
        </li>
        <li>If Telegram does not send the code for you, send this message to the bot:
          <code>/start {telegram.code}</code></li>
        <li>Come back here and check the connection.</li>
      </ol>
      <button type="button" className="quiet" aria-disabled={checking} onClick={check}>Check the connection</button>
      <p role="status">
        {checking && 'Checking the connection.'}
        {waiting && 'Not connected yet. Send the code to the bot, then check again.'}
      </p>
    </div>
  );
}

function Saved({ commute: c, reload, onDeleted }: { commute: Commute; reload: Reload; onDeleted: () => void }) {
  const { state, run } = useCall();
  const name = `${c.from} to ${c.to}`;

  async function remove() {
    if (state.is === 'loading') return;
    if (!confirm(`Delete the commute ${name}? Its morning messages stop too.`)) return;
    if (await run(() => deleteCommute(c.id))) onDeleted();
  }
  return (
    <li>
      <div className="commute-head">
        <h3 id={c.id} tabIndex={-1}>{name}</h3>
        <button type="button" className="quiet" aria-label={`Delete ${name}`} aria-disabled={state.is === 'loading'} onClick={remove}>Delete</button>
      </div>
      <p>Leaves at {c.leave_time}, {daysInWords(c.days)}, by {c.mode === 'car' ? 'car' : 'two-wheeler'}.
        Messages in {c.language === 'hi' ? 'Hindi' : 'English'}.</p>
      <p role="status">{state.is === 'loading' && (state.slow ? 'Still deleting. This can take up to 30 seconds.' : 'Deleting.')}</p>
      {state.is === 'failed' && <Failed>Not deleted: {state.error.message}</Failed>}
      <Telegram commute={c} reload={reload} />
    </li>
  );
}

function CommuteForm({ onSaved, onUnsure }: { onSaved: (c: Commute) => void; onUnsure: () => void }) {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [mode, setMode] = useState<Mode>('car');
  const [time, setTime] = useState('07:00');
  const [days, setDays] = useState<Day[]>(WEEKDAYS);
  const [language, setLanguage] = useState<Language>('en');
  const [problem, setProblem] = useState('');
  const { state, run } = useCall();

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (state.is === 'loading') return;
    const commute: CommuteRequest = { from: from.trim(), to: to.trim(), mode, leave_time: time, days, language };
    const wrong =
      commute.from.length < 2 || commute.to.length < 2 ? 'Enter a place name of at least 2 letters in both fields.'
      : commute.from.toLowerCase() === commute.to.toLowerCase() ? 'Choose two different places.'
      : days.length === 0 ? 'Choose at least one day.' : '';
    setProblem(wrong);
    if (wrong) return;
    const saved = await run(async () => {
      try {
        return await saveCommute(commute);
      } catch (error) {
        if (maySaved(error as ApiError)) onUnsure();
        throw error;
      }
    });
    if (!saved) return;
    setFrom('');
    setTo('');
    onSaved(saved.data);
  }

  return (
    <form className="commute-form" onSubmit={submit} aria-labelledby="save-title">
      <h2 id="save-title">Save a commute</h2>
      <div className="places">
        <label>From
          <input value={from} onChange={(e) => setFrom(e.target.value)} required maxLength={100} autoComplete="off" />
        </label>
        <label>To
          <input value={to} onChange={(e) => setTo(e.target.value)} required maxLength={100} autoComplete="off" />
        </label>
        <label>Leave at, India time
          <input type="time" value={time} onChange={(e) => setTime(e.target.value)} required />
        </label>
      </div>
      <fieldset className="switch">
        <legend>Travelling by</legend>
        <label><input type="radio" name="commute-mode" checked={mode === 'car'} onChange={() => setMode('car')} />
          <Car size={22} aria-hidden="true" />Car</label>
        <label><input type="radio" name="commute-mode" checked={mode === 'two_wheeler'} onChange={() => setMode('two_wheeler')} />
          <Motorbike size={22} aria-hidden="true" />Two-wheeler</label>
      </fieldset>
      <fieldset className="days">
        <legend>Days</legend>
        {DAYS.map(([day, name]) => (
          <label key={day}>
            <input type="checkbox" checked={days.includes(day)} onChange={(e) =>
              setDays(DAYS.map(([d]) => d).filter((d) => (d === day ? e.target.checked : days.includes(d))))} />
            {name}
          </label>
        ))}
      </fieldset>
      <fieldset className="switch">
        <legend>Language of the message</legend>
        <label lang="en"><input type="radio" name="commute-language" checked={language === 'en'} onChange={() => setLanguage('en')} />English</label>
        <label lang="hi"><input type="radio" name="commute-language" checked={language === 'hi'} onChange={() => setLanguage('hi')} />हिन्दी</label>
      </fieldset>
      <div><button type="submit" aria-disabled={state.is === 'loading'}>Save commute</button></div>
      <p role="status">{state.is === 'loading' && (state.slow ? 'Still saving. This can take up to 30 seconds.' : 'Saving the commute.')}</p>
      {problem ? <Failed>{problem}</Failed> : state.is === 'failed' && (
        <Failed>{state.error.message}{maySaved(state.error) && ' It may have been saved already, so look at your saved commutes before you save it again.'}</Failed>
      )}
    </form>
  );
}

export default function Commutes() {
  const [list, setList] = useState<Commute[] | null>(null);
  const [note, setNote] = useState('');
  const [focusId, setFocusId] = useState('');
  const title = useRef<HTMLHeadingElement>(null);
  // Goes up with every change, so that a list asked for before the change cannot overwrite it.
  const version = useRef(0);
  const { state, run } = useCall();

  const load: Reload = async () => {
    const asked = ++version.current;
    const got = await run(listCommutes);
    if (!got || asked !== version.current) return undefined;
    setList(got.data);
    return got.data;
  };
  useEffect(() => { void load(); }, []);
  useEffect(() => { if (focusId) document.getElementById(focusId)?.focus(); }, [focusId, list]);

  function saved(commute: Commute) {
    version.current++;
    setNote('Commute saved.');
    setFocusId(commute.id);
    if (list) setList([...list.filter((c) => c.id !== commute.id), commute]);
    else void load();
  }
  function deleted(id: string) {
    version.current++;
    setNote('Commute deleted.');
    setFocusId('');
    setList((old) => old && old.filter((c) => c.id !== id));
    title.current?.focus();
  }

  return (
    <div className="commutes">
      <section aria-labelledby="saved-title">
        <h2 id="saved-title" ref={title} tabIndex={-1}>Saved commutes</h2>
        <p role="status">
          {list === null && state.is === 'loading'
            ? (state.slow ? 'Still loading. This can take up to 30 seconds.' : 'Loading your saved commutes.')
            : note}
        </p>
        {state.is === 'failed' && (
          <>
            <Failed>{state.error.message}</Failed>
            {state.error.code !== 'no_server' &&
              <button type="button" className="quiet" onClick={load}>Load saved commutes again</button>}
          </>
        )}
        {list?.length === 0 && <p>None yet. Save the trip you make most mornings, then connect Telegram.</p>}
        {!!list?.length && (
          <ul className="saved" aria-labelledby="saved-title">
            {list.map((c) => <Saved key={c.id} commute={c} reload={load} onDeleted={() => deleted(c.id)} />)}
          </ul>
        )}
        <p className="source">
          Only this browser can open these commutes. If you clear its data, you can no longer see or delete them here.
        </p>
      </section>
      <CommuteForm onSaved={saved} onUnsure={load} />
    </div>
  );
}
