// Sample data shared by every page, saved in this browser so changes stay after a refresh.
// The assignor and referee pages read the same games, so they always agree.
const ME = 'Youssef R';
const STORE_KEY = 'whistle-demo-v1';

const slot = (role, ref = '', status = 'open', note = '') => ({ role, ref, status, note });
const FEES = { CR: 85, AR1: 60, AR2: 70 };

function sampleData() {
  const partial = (from, to) => ({ status: 'partial', from, to });
  return {
    games: [
      { id: 1, date: '2026-12-05', start: 540, home: 'Elk Grove Ravens', away: 'Davis Storm', level: 'U12 Boys', venue: 'Laguna Park', field: 'Field 2',
        slots: [slot('CR', 'Maya T', 'confirmed'), slot('AR1', 'Jon K', 'confirmed'), slot('AR2', 'Sam P', 'confirmed')] },
      { id: 2, date: '2026-12-05', start: 990, home: 'Elk Grove Surf', away: 'Davis Legacy', level: 'U19 Homegrown', venue: 'Cal Expo', field: 'Field 3', miles: 22,
        slots: [slot('CR', ME, 'confirmed'), slot('AR1', 'Maya T', 'offered'), slot('AR2')] },
      { id: 3, date: '2026-12-05', start: 1080, home: 'Sac Republic', away: 'Placer United', level: 'U17 Next', venue: 'Cal Expo', field: 'Field 1',
        slots: [slot('CR', 'Jon K', 'conflict', 'Jon K is not available after 5:00 PM.'), slot('AR1'), slot('AR2')] },
      { id: 4, date: '2026-12-06', start: 540, home: 'Roseville SC', away: 'Lodi United', level: 'U15 Boys', venue: 'Granite Park', field: 'Field 2',
        slots: [slot('CR', 'Priya N', 'offered'), slot('AR1', ME, 'offered'), slot('AR2')] },
      { id: 5, date: '2026-12-06', start: 660, home: 'Natomas FC', away: 'Folsom FC', level: 'U17 Boys', venue: 'Granite Park', field: 'Field 2',
        slots: [slot('CR', 'Sam P', 'confirmed'), slot('AR1'), slot('AR2', ME, 'offered')] },
    ],
    // Days that are not listed are empty. Times are minutes after midnight.
    availability: {
      '2026-12-01': { status: 'out' }, '2026-12-02': { status: 'all' }, '2026-12-03': partial(1020, 1260),
      '2026-12-04': partial(660, 1260), '2026-12-05': partial(720, 1260), '2026-12-06': partial(480, 960),
    },
  };
}

const Store = {
  data: null,
  load() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORE_KEY));
      this.data = saved && Array.isArray(saved.games) && saved.availability ? saved : sampleData();
    } catch {
      this.data = sampleData();
    }
    return this.data;
  },
  // Returns false if the browser would not let us save.
  save() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(this.data));
      return true;
    } catch {
      return false;
    }
  },
  reset() {
    try { localStorage.removeItem(STORE_KEY); } catch { /* nothing saved */ }
    location.reload();
  },
};
Store.load();
