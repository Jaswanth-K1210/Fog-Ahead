import type { Commute, Day } from '@fogahead/shared';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

/** Minutes before the usual leave time, the same as the Telegram alert. */
export const REMIND_MIN = 45;

const CHANNEL = 'commute';
const IST_MS = 5.5 * 60 * 60 * 1000;
const WEEK: Day[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const prefix = (id: string) => `commute:${id}:`;

/**
 * When to remind, on the phone's own clock, because weekly triggers use that. The leave time is in IST.
 * ponytail: a phone that changes time zone keeps the old clock time until the reminder is switched off and on.
 */
export function reminderTime(day: Day, leave: string, now = Date.now()) {
  const today = new Date(now + IST_MS); // its UTC fields read as IST
  const [h, m] = leave.split(':').map(Number) as [number, number];
  const ahead = (WEEK.indexOf(day) - today.getUTCDay() + 7) % 7;
  const at = new Date(
    Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + ahead, h, m - REMIND_MIN) - IST_MS);
  return { weekday: at.getDay() + 1, hour: at.getHours(), minute: at.getMinutes() }; // weekday: 1 is Sunday
}

/** Schedules the local notifications. False when the user does not allow notifications. */
export async function remind(c: Commute): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  // Android 13 asks for permission only once a channel exists.
  if (Platform.OS === 'android')
    await Notifications.setNotificationChannelAsync(CHANNEL, { name: 'Commute reminders', importance: Notifications.AndroidImportance.HIGH });
  const { granted } = await Notifications.getPermissionsAsync();
  if (!granted && !(await Notifications.requestPermissionsAsync()).granted) return false;

  const schedule = (name: string, trigger: Notifications.SchedulableNotificationTriggerInput) =>
    Notifications.scheduleNotificationAsync({
      identifier: prefix(c.id) + name,
      content: {
        title: 'Check the fog before you leave',
        body: `${c.from} to ${c.to}. You usually leave at ${c.leave_time}.`,
        data: { from: c.from, to: c.to, mode: c.mode },
      },
      trigger,
    });
  const { DAILY, WEEKLY } = Notifications.SchedulableTriggerInputTypes;
  try {
    if (c.days.length === WEEK.length) {
      // One trigger instead of seven: iOS keeps at most 64, and there can be 10 commutes.
      const { hour, minute } = reminderTime('mon', c.leave_time);
      await schedule('daily', { type: DAILY, channelId: CHANNEL, hour, minute });
    } else
      for (const day of c.days) await schedule(day, { type: WEEKLY, channelId: CHANNEL, ...reminderTime(day, c.leave_time) });
  } catch (e) {
    await forget(c.id); // some days without the others would look like a working reminder
    throw e;
  }
  return true;
}

const scheduled = async () =>
  Platform.OS === 'web' ? [] : (await Notifications.getAllScheduledNotificationsAsync()).map((n) => n.identifier);

const cancel = (ids: string[]) => Promise.all(ids.map((id) => Notifications.cancelScheduledNotificationAsync(id)));

export async function forget(commuteId: string) {
  await cancel((await scheduled()).filter((id) => id.startsWith(prefix(commuteId))));
}

/** The ids of the commutes with a reminder. Also cancels reminders of commutes that no longer exist. */
export async function syncReminders(commutes: Commute[]): Promise<Set<string>> {
  const all = (await scheduled()).filter((id) => id.startsWith('commute:'));
  const owner = (id: string) => commutes.find((c) => id.startsWith(prefix(c.id)));
  await cancel(all.filter((id) => !owner(id)));
  return new Set(all.flatMap((id) => owner(id)?.id ?? []));
}
