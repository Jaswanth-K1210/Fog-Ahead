import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { useEffect } from 'react';
import { toRequest } from '../trip';

/** Opens the trip check when a reminder is tapped, also when the tap started the app. Not for web. */
export function ReminderTap() {
  const response = Notifications.useLastNotificationResponse();
  useEffect(() => {
    if (!response) return;
    Notifications.clearLastNotificationResponse(); // or the next start would open it again
    const { from, to, mode } = response.notification.request.content.data ?? {};
    const trip = toRequest({ from, to, mode });
    if (trip) router.push({ pathname: '/trip', params: { from: trip.from, to: trip.to, mode: trip.mode } });
  }, [response]);
  return null;
}
