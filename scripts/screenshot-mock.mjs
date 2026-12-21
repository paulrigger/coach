// Nur für scripts/screenshots.mjs: simuliertes Wetter (Open-Meteo) und Ortssuche, damit Screenshots ohne Netz gleich aussehen.
// Wird per `node --import` in den Testserver geladen. Nie im Betrieb verwenden.
const real = globalThis.fetch;
globalThis.fetch = async (url, opts) => {
  const u = String(url);
  const now = Date.now();
  if (u.includes('geocoding-api.open-meteo.com')) {
    return new Response(JSON.stringify({ results: [
      { name: 'Dornbirn', latitude: 47.41427, longitude: 9.74195, admin1: 'Vorarlberg', country_code: 'AT' },
      { name: 'Lustenau', latitude: 47.4264, longitude: 9.6586, admin1: 'Vorarlberg', country_code: 'AT' },
    ] }), { status: 200 });
  }
  if (u.includes('//api.open-meteo.com')) {
    const h = Math.floor(now / 3600e3) * 3600;
    const time = [...Array(9)].map((_, i) => h + i * 3600);
    return new Response(JSON.stringify({
      current: { temperature_2m: 7.2, weather_code: 2, wind_speed_10m: 12, precipitation: 0 },
      hourly: { time, precipitation_probability: [10, 15, 20, 35, 60, 75, 40, 20, 10], temperature_2m: [7, 8, 8, 7, 6, 5, 4, 3, 3], weather_code: [2, 2, 3, 3, 61, 63, 61, 3, 3] },
      daily: { sunrise: [Math.floor(now / 1000) - 3 * 3600], sunset: [Math.floor(now / 1000) + Math.round(2.4 * 3600)] },
    }), { status: 200 });
  }
  return real(url, opts);
};
