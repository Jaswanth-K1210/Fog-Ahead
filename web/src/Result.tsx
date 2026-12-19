import { BANDS, type CheckResult, formatDate, formatKm, formatTime, type Language, type Option, type Point } from '@fogahead/shared';
import { type Ref, useState } from 'react';
import Explanation from './Explanation';
import { BAND_ICONS } from './icons';
import { advice, coldest, milestones, stretches, timeOn, worse } from './trip';

const metres = (m: number) => `${m.toLocaleString('en-IN')} m`;
const degrees = (c: number) => `${c.toFixed(1)} °C`;

function fogSummary(o: Option) {
  if (o.unknown_km > 0) return `${formatKm(o.fog_km)} in dense fog, ${formatKm(o.unknown_km)} with no forecast`;
  return o.fog_km > 0 ? `${formatKm(o.fog_km)} in dense fog` : 'No dense fog expected';
}

/** The route as a road, to scale. Hidden from screen readers: the list below it says the same in words. */
function Road({ points }: { points: Point[] }) {
  const end = points.at(-1)!.km;
  const marks = milestones(points);
  return (
    <div className="road-wrap" aria-hidden="true">
      <div className="road" data-testid="road">
        {points.slice(1).map((p, i) => {
          const band = worse(points[i].band, p.band);
          return (
            <div key={i} className="tarmac" data-band={band}
              style={{ flexGrow: p.km - points[i].km, backgroundColor: BANDS[band].colour }} />
          );
        })}
        <div className="road-labels">
          {stretches(points).map((s) => {
            const Icon = BAND_ICONS[s.band];
            return (
              <div key={s.from.km} className="road-label" style={{ flexGrow: s.to.km - s.from.km }}>
                <Icon size={20} /><span>{BANDS[s.band].label}</span>
              </div>
            );
          })}
        </div>
      </div>
      <div className="stones">
        {marks.map((p, i) => (
          <div key={p.km} className={i % 2 && i < marks.length - 1 && marks.length > 3 ? 'stone wide-only' : 'stone'}
            style={{ left: `${(p.km / end) * 100}%` }}>
            <b>{formatKm(p.km)}</b><span>{formatTime(p.eta)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function Cold({ points }: { points: Point[] }) {
  const p = coldest(points);
  return (
    <p className="cold">
      {p
        ? <>Coldest on the ride: feels like <b>{degrees(p.feels_like_c!)}</b> at {formatKm(p.km)}, {formatTime(p.eta)}.
          {p.temp_c !== null && ` The air is ${degrees(p.temp_c)}.`}</>
        : 'Feels-like cold: no forecast of temperature and wind for this ride.'}
    </p>
  );
}

interface Props {
  result: CheckResult;
  headingRef: Ref<HTMLHeadingElement>;
  language: Language;
  onLanguage: (language: Language) => void;
}

export default function Result({ result: r, headingRef, language, onLanguage }: Props) {
  const [index, setIndex] = useState(0);
  const chosen = r.options[index];
  const best = r.options.findIndex((o) => o.depart === r.best_leave?.depart);
  const { title, detail } = advice(r);
  const twoWheeler = r.mode === 'two_wheeler';
  const { source, made_at, replay } = r.forecast;

  return (
    <section className="result" aria-labelledby="result-title">
      <header>
        <h2 id="result-title" ref={headingRef} tabIndex={-1}>
          {r.route.name} by {twoWheeler ? 'two-wheeler' : 'car'}, {formatKm(r.route.km)}
        </h2>
        <p className="source" data-testid="source">
          <b>{replay ? 'Replay of an archived forecast' : 'Live forecast'}</b> for {formatDate(r.depart)}.{' '}
          Source: {source}. {made_at ? `Fetched at ${formatTime(made_at)}, ${formatDate(made_at)}.` : 'Time of the forecast not recorded.'}
        </p>
        <p className="source">{r.route.approximate && <b>Approximate route. </b>}Route: {r.route.source}.</p>
      </header>

      <div className="advice" data-testid="advice">
        <div>
          <h3>{title}</h3>
          <p>{detail}</p>
        </div>
        {best >= 0 && best !== index && (
          <button type="button" className="quiet" onClick={() => setIndex(best)}>
            Show {formatTime(r.options[best].depart)} on the road
          </button>
        )}
      </div>

      <div className="slider">
        <label htmlFor="depart">If you leave at <output htmlFor="depart">{timeOn(chosen.depart, r.depart)}</output></label>
        <p data-testid="summary"><b>{fogSummary(chosen)}</b>, arriving at {timeOn(chosen.arrive, r.depart)}</p>
        <input id="depart" type="range" min={0} max={r.options.length - 1} step={1} value={index}
          aria-valuetext={`${timeOn(chosen.depart, r.depart)}, ${fogSummary(chosen)}`}
          onChange={(e) => setIndex(Number(e.target.value))} />
        <div className="ends" aria-hidden="true">
          <span>{formatTime(r.options[0].depart)}</span>
          <span>{formatTime(r.options.at(-1)!.depart)}</span>
        </div>
      </div>

      <Road points={chosen.points} />

      <ol className="stretches" aria-label={`The road if you leave at ${formatTime(chosen.depart)}`}>
        {stretches(chosen.points).map((s) => {
          const Icon = BAND_ICONS[s.band];
          return (
            <li key={s.from.km} data-band={s.band}>
              <span className="band" style={{ color: BANDS[s.band].colour }}>
                <Icon size={22} aria-hidden="true" />{BANDS[s.band].label}
              </span>
              <span>km {Math.round(s.from.km)} to {Math.round(s.to.km)}</span>
              <span>{formatTime(s.from.eta)} to {formatTime(s.to.eta)}</span>
              <span>
                {s.lowest_m !== null && <>Lowest visibility <span className="nowrap">{metres(s.lowest_m)}</span></>}
                {s.gap && s.band !== 'no_forecast' && ', part has no forecast'}
                {s.gap && s.band === 'no_forecast' && s.lowest_m !== null && ' where known'}
              </span>
            </li>
          );
        })}
      </ol>

      {twoWheeler && <Cold points={chosen.points} />}

      <details>
        <summary>Forecast at each point of the route</summary>
        <div className="scroll" tabIndex={0} role="region" aria-label="Forecast at each point">
          <table>
            <thead>
              <tr>
                <th scope="col">Distance</th><th scope="col">You pass at</th><th scope="col">Visibility</th>
                <th scope="col">Fog</th><th scope="col">Air</th>{twoWheeler && <th scope="col">Feels like</th>}
              </tr>
            </thead>
            <tbody>
              {chosen.points.map((p) => (
                <tr key={p.km}>
                  <td>{formatKm(p.km)}</td><td>{formatTime(p.eta)}</td>
                  <td>{p.visibility_m === null ? 'No forecast' : metres(p.visibility_m)}</td>
                  <td>{BANDS[p.band].label}</td>
                  <td>{p.temp_c === null ? 'No forecast' : degrees(p.temp_c)}</td>
                  {twoWheeler && <td>{p.feels_like_c === null ? 'No forecast' : degrees(p.feels_like_c)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>

      <Explanation result={r} language={language} onLanguage={onLanguage} />
    </section>
  );
}
