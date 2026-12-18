import { BANDS, formatDate, formatKm, formatTime } from '@fogahead/shared';
import { replayFixture as r } from '@fogahead/shared/replay';

export default function App() {
  return (
    <main>
      <h1>FogAhead</h1>
      <h2>{r.route.name}</h2>
      <p>Replay of an archived forecast, {formatDate(r.depart)}. {r.forecast.source}.</p>
      <ul>
        {r.options.map((o) => (
          <li key={o.depart}>
            Leave at {formatTime(o.depart)}: {formatKm(o.fog_km)} in dense fog, starting in{' '}
            {BANDS[o.points[0].band].label.toLowerCase()}
          </li>
        ))}
      </ul>
    </main>
  );
}
