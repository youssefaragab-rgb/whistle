// Turning a street address into a spot on the map, and measuring how far apart two spots are.
// There are two "geocoders", like the two email drivers:
//   census  the US Census Bureau's free address lookup (no account or key). US street addresses only.
//   off     does nothing; addresses are saved but never located
// The rest of the site only calls geocoder.lookup(address), so a different service can be swapped in later.
// A looked-up spot is saved, so each address is sent out once, not every time a distance is needed.

const CENSUS_URL = 'https://geocoding.geo.census.gov/geocoder/locations/onelineaddress';
// OpenStreetMap's free search is the backup for PARKS only (public places). It finds newer roads the Census does not know yet,
// but often only to the street, not the exact building. Referees' home addresses are never sent to it.
const OSM_URL = 'https://nominatim.openstreetmap.org/search';

// Finding a park's street address from its NAME. Google Places is used when GOOGLE_MAPS_API_KEY is set (it knows parks by name far
// better); otherwise OpenStreetMap's search. Results are only suggestions for the assignor to pick from. The chosen address is saved
// as the assignor's own entry, and the map spot is still found by the lookup below, so no Google coordinates are stored.
const GOOGLE_PLACES_URL = 'https://places.googleapis.com/v1/places:searchText';

function censusGeocoder({ fetchFn = fetch, timeoutMs = 8000, googleKey = '' } = {}) {
  return {
    driver: 'census',
    placeSearch: googleKey ? 'google' : 'openstreetmap',
    // Returns up to 5 { name, address } matches for text like "Bartholomew Sports Park Elk Grove". Throws if the service is unreachable.
    async search(query) {
      return googleKey ? googleSearch(query) : osmSearch(query);
    },
    // Returns { lat, lng }, or null when the address is not found. Throws when the service itself could not be reached.
    // With { publicPlace: true } (a park), an address the Census does not know is tried on OpenStreetMap.
    async lookup(address, { publicPlace = false } = {}) {
      const spot = await census(address);
      if (spot || !publicPlace) return spot;
      return osm(address);
    },
  };
  async function census(address) {
    {
      const url = `${CENSUS_URL}?${new URLSearchParams({ address, benchmark: 'Public_AR_Current', format: 'json' })}`;
      const response = await fetchFn(url, { signal: AbortSignal.timeout(timeoutMs) });
      if (!response.ok) throw new Error(`the address service answered ${response.status}`);
      const match = ((await response.json()).result || {}).addressMatches?.[0];
      const spot = match && match.coordinates;
      if (!spot || !Number.isFinite(spot.x) || !Number.isFinite(spot.y)) return null;
      return { lat: spot.y, lng: spot.x };
    }
  }
  async function googleSearch(query) {
    const response = await fetchFn(GOOGLE_PLACES_URL, { method: 'POST', signal: AbortSignal.timeout(timeoutMs),
      headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': googleKey, 'X-Goog-FieldMask': 'places.displayName,places.formattedAddress' },
      body: JSON.stringify({ textQuery: query, maxResultCount: 5, regionCode: 'US' }) });
    if (!response.ok) throw new Error(`Google Places answered ${response.status}`);
    return (((await response.json()).places) || []).map((p) => ({ name: (p.displayName && p.displayName.text) || '', address: p.formattedAddress || '' })).filter((p) => p.address);
  }
  async function osmSearch(query) {
    const url = `${OSM_URL}?${new URLSearchParams({ q: query, format: 'jsonv2', limit: '5', countrycodes: 'us', addressdetails: '1' })}`;
    const response = await fetchFn(url, { signal: AbortSignal.timeout(timeoutMs), headers: { 'User-Agent': 'Whistle referee scheduling (address lookup)' } });
    if (!response.ok) throw new Error(`the search service answered ${response.status}`);
    return (await response.json()).map((hit) => {
      const a = hit.address || {};
      const street = [a.house_number, a.road].filter(Boolean).join(' ');
      const address = [street, a.city || a.town || a.village, [a.state, a.postcode].filter(Boolean).join(' ')].filter(Boolean).join(', ');
      return { name: hit.name || hit.display_name.split(',')[0], address: address || hit.display_name };
    });
  }
  async function osm(address) {
    const url = `${OSM_URL}?${new URLSearchParams({ q: address, format: 'jsonv2', limit: '1', countrycodes: 'us' })}`;
    const response = await fetchFn(url, { signal: AbortSignal.timeout(timeoutMs), headers: { 'User-Agent': 'Whistle referee scheduling (address lookup)' } });
    if (!response.ok) throw new Error(`the backup address service answered ${response.status}`);
    const hit = (await response.json())[0];
    const lat = hit && Number(hit.lat);
    const lng = hit && Number(hit.lon);
    return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
  }
}

const offGeocoder = () => ({ driver: 'off', placeSearch: 'none', async lookup() { return null; }, async search() { return []; } });

function createGeocoder(driver, { googleKey = '' } = {}) {
  if (driver === 'census') return censusGeocoder({ googleKey });
  if (driver === 'off' || !driver) return offGeocoder();
  throw new Error(`GEOCODER must be "census" or "off", not "${driver}".`);
}

// Straight-line distance in miles between two spots ("as the crow flies"), to one decimal place.
function milesBetween(a, b) {
  if (!a || !b || [a.lat, a.lng, b.lat, b.lng].some((n) => n === null || n === undefined)) return null;
  const rad = (d) => (d * Math.PI) / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return Math.round(2 * 3958.8 * Math.asin(Math.min(1, Math.sqrt(h))) * 10) / 10;
}

module.exports = { createGeocoder, censusGeocoder, offGeocoder, milesBetween };
