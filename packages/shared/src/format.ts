// IST has no daylight saving, so a fixed shift is exact and needs no time zone data on the phone.
const IST_MS = 5.5 * 60 * 60 * 1000;
const ist = (iso: string) => new Date(Date.parse(iso) + IST_MS).toISOString();

/** "07:53" in IST, whatever the offset of the input or the device. */
export const formatTime = (iso: string) => ist(iso).slice(11, 16);

/** "30 Dec 2025" in IST. */
export function formatDate(iso: string) {
  const [y, m, d] = ist(iso).slice(0, 10).split('-').map(Number) as [number, number, number];
  return `${d} ${'JanFebMarAprMayJunJulAugSepOctNovDec'.slice(m * 3 - 3, m * 3)} ${y}`;
}

export const formatKm = (km: number) => `${Math.round(km)} km`;
