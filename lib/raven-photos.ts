export const within = (lat: number, lng: number) =>
  Number.isFinite(lat) &&
  Number.isFinite(lng) &&
  lat >= 30.3 &&
  lat <= 30.48 &&
  lng >= -86.56 &&
  lng <= -85.95;
export const grid = (n: number) => Math.round(n * 200) / 200;
export const today = () =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Chicago" }).format(
    new Date(),
  );
export type Listing = { key: string; date: string; lat: number; lng: number };
export const keyPattern =
  /^(\d{4}-\d\d-\d\d)_(30\.\d{3})_(-8[56]\.\d{3})_([a-f0-9-]{36})\.json$/;
export function listing(key: string): Listing | null {
  const parts = keyPattern.exec(key);
  if (!parts || !within(+parts[2], +parts[3])) return null;
  return { key, date: parts[1], lat: grid(+parts[2]), lng: grid(+parts[3]) };
}
