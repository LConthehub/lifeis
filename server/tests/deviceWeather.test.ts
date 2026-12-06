/**
 * Weather is not in the phone app keeping things on the phone: Open-Meteo's free service is for non-commercial use,
 * and the app is sold. The app's own answers (frontend/src/device/answer.js) hold it back, even when a place was
 * saved (for example in a backup from a Life Is the person hosts), and never ask an open-meteo.com address.
 */
import { expect, it } from 'vitest';
import { garden, migrate, weather, type Db, type Fetcher } from '../../core/src/index.ts';
import { memoryDb } from '../../core/tests/memoryDb.ts';
// @ts-expect-error -- plain JavaScript, no types
import { deviceAnswers, withoutOpenMeteo } from '../../frontend/src/device/answer.js';

type Reply = { status: number; data: any };
const SAID = 'Weather is only in a Life Is you host, not in the phone app.';

/** A phone whose way out records every address asked, and answers each with a forecast-shaped nothing. */
async function phone() {
  const db: Db = memoryDb();
  await migrate(db);
  const asked: string[] = [];
  const fetcher: Fetcher = async (url) => { asked.push(url); return { status: 200, json: async () => ({}), text: async () => '{}', bytes: async () => new Uint8Array() } as never; };
  const answer = (await deviceAnswers(db, { fetcher })) as (method: string, address: string, body?: unknown) => Promise<Reply>;
  await answer('GET', '/api/auth/status'); // makes the one person of a device
  const me = (await db.get<{ id: number }>('SELECT id FROM users ORDER BY id LIMIT 1'))!.id;
  return { db, answer, asked, me };
}

it('keeps weather out of the phone app: nothing is turned on, looked up or asked, and nothing is asked of open-meteo.com', async () => {
  const { db, answer, asked, me } = await phone();
  // A place a backup from a hosted Life Is brought along, with a forecast kept from there.
  await db.run('INSERT INTO user_settings (user_id, key, value) VALUES (?, ?, ?)', [me, 'weather_place', JSON.stringify({ name: 'Springfield', latitude: 37.2, longitude: -93.29, units: 'f' })]);
  await db.run('INSERT INTO user_settings (user_id, key, value) VALUES (?, ?, ?)', [me, 'weather_forecast', JSON.stringify({ now: { temperature: 50, words: 'Clear', icon: '☀️' }, days: [], at: new Date().toISOString() })]);

  const status = (await answer('GET', '/api/weather')).data;
  expect(status).toMatchObject({ available: false, place: null, saved: null, forecast: null });

  for (const [method, path, body] of [
    ['GET', '/api/weather/places?q=Springfield', undefined],
    ['PUT', '/api/weather', { name: 'Springfield', latitude: 37.2, longitude: -93.29 }],
    ['POST', '/api/weather/resume', {}],
    ['POST', '/api/garden/frost/work-out', {}],
  ] as const) {
    const reply = await answer(method, path, body);
    expect(reply.status, `${method} ${path}`).toBe(400);
    expect(reply.data.detail).toBe(SAID);
  }

  // Home has no weather card, and Customize Home does not list one.
  const home = (await answer('GET', '/api/home')).data;
  expect(home.weather ?? null).toBeNull();
  expect(JSON.stringify(home.cards)).not.toContain('weather');
  expect(JSON.stringify((await answer('GET', '/api/home/cards')).data)).not.toContain('"weather"');

  // The garden: no weather, no rain, no warnings; typed frost dates still work.
  const yard = (await answer('GET', '/api/garden')).data;
  expect(yard.weather).toMatchObject({ on: false, available: false, place: null });
  expect((await answer('GET', '/api/garden/card')).status).toBe(200);
  const typed = await answer('PUT', '/api/garden/frost', { last_spring: '04-15', first_fall: '10-20' });
  expect(typed.status).toBe(200);
  expect(typed.data).toMatchObject({ last_spring: '04-15', first_fall: '10-20', how: 'typed' });

  expect(asked.filter((url) => url.includes('open-meteo.com'))).toEqual([]);
});

it('the way out of the phone refuses any open-meteo.com address and lets others through', async () => {
  const seen: string[] = [];
  const way = withoutOpenMeteo(async (url: string) => { seen.push(url); return { status: 200 }; });
  for (const url of ['https://api.open-meteo.com/v1/forecast', 'https://geocoding-api.open-meteo.com/v1/search?name=x', 'https://archive-api.open-meteo.com/v1/archive', 'https://open-meteo.com/']) {
    await expect(way(url, {})).rejects.toThrow();
  }
  await way('https://openlibrary.org/api/books', {});
  expect(seen).toEqual(['https://openlibrary.org/api/books']);
});

it('a hosted Life Is is unchanged: the same saved place gives a forecast', async () => {
  const { db, asked, me } = await phone();
  const fetcher: Fetcher = async (url) => { asked.push(url); return { status: 200, json: async () => ({ current: { temperature_2m: 50, weather_code: 0 }, daily: { time: ['2046-03-05'], weather_code: [0], temperature_2m_max: [60], temperature_2m_min: [40], precipitation_probability_max: [0] } }) } as never; };
  const skies = weather(db, me, () => new Date(), fetcher);
  await skies.turnOn({ name: 'Springfield', latitude: 37.2, longitude: -93.29 });
  expect((await skies.status()).forecast?.now.temperature).toBe(50);
  expect(asked.some((url) => url.includes('api.open-meteo.com'))).toBe(true);
  await expect(garden(db, me, () => new Date(), { fetcher, noWeather: true }).workOutFrost()).rejects.toThrow(SAID);
});
