import { formatDate, formatKm, formatTime } from '@fogahead/shared';
import { replayFixture as r } from '@fogahead/shared/replay';
import { ScrollView, Text } from 'react-native';

export default function Index() {
  return (
    <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={{ padding: 16, gap: 8 }}>
      <Text accessibilityRole="header">{r.route.name}</Text>
      <Text>Replay of an archived forecast, {formatDate(r.depart)}. {r.forecast.source}.</Text>
      {r.options.map((o) => (
        <Text key={o.depart}>
          Leave at {formatTime(o.depart)}: {formatKm(o.fog_km)} in dense fog
        </Text>
      ))}
    </ScrollView>
  );
}
