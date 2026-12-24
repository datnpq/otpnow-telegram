// One catalogue over all providers. SMSPool's list is the base; HeroSMS is a second source for
// the services both of them sell, plus the countries only HeroSMS has.
const norm = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

/** SMSPool service id -> HeroSMS code, where the names differ. Equal names are matched automatically. */
const SERVICES = { 395: 'go', 329: 'fb', 671: 'dr', 39: 'am', 1072: 'mm', 1371: 'acz', 951: 'ub', 70: 'bz' };
const COUNTRIES = {
  Czech: 'Czech Republic', USA: 'United States', UAE: 'United Arab Emirates', Salvador: 'El Salvador', Papua: 'Papua New Guinea',
};
/** Names that differ from the ones JavaScript knows. */
const ISO = {
  'Hong Kong': 'HK', Macao: 'MO', Macau: 'MO', Myanmar: 'MM', Turkey: 'TR', 'Czech Republic': 'CZ', 'Ivory Coast': 'CI', Bosnia: 'BA',
  Palestine: 'PS', Swaziland: 'SZ', Congo: 'CG', 'DR Congo': 'CD', 'Antigua and Barbuda': 'AG', 'Trinidad and Tobago': 'TT',
  'Saint Lucia': 'LC', 'Saint Kitts and Nevis': 'KN', 'Saint Vincent and the Grenadines': 'VC', 'Sao Tome and Principe': 'ST',
};
/** Countries unknown to SMSPool get ids above this. */
const HERO_ONLY = 100_000;

let isoByName;
function iso(name) {
  if (!isoByName) {
    isoByName = new Map();
    const names = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' });
    const letters = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
    for (const a of letters) for (const b of letters) if (names.of(a + b)) {
      // Canonical codes only: "UK" is an alias of GB.
      isoByName.set(norm(names.of(a + b)), new Intl.Locale(`und-${a + b}`).region);
    }
    for (const [other, code] of Object.entries(ISO)) isoByName.set(norm(other), code);
  }
  return isoByName.get(norm(name)) ?? '';
}

export class Catalog {
  /** `blocked` lists ISO country codes that are never sold. */
  constructor({ smspool, herosms }, blocked = []) { Object.assign(this, { smspool, herosms, blocked }); }

  services() { return this.smspool.services(); }

  async #heroCode(service) {
    const services = await this.herosms.services();
    const wanted = SERVICES[service.id];
    return services.find((s) => (wanted ? s.id === wanted : norm(s.name) === norm(service.name)))?.id;
  }

  /** Cheapest first. `refs` holds each provider's own ids. A provider that fails is left out. */
  async countries(service) {
    const [pool, hero] = await Promise.allSettled([
      this.smspool.countries(service.id),
      (async () => {
        const code = this.herosms && await this.#heroCode(service);
        return code ? (await this.herosms.countries(code)).map((c) => ({ ...c, code })) : [];
      })(),
    ]);
    if (hero.status === 'rejected') console.error('HeroSMS catalogue:', hero.reason.message);
    if (pool.status === 'rejected') {
      if (!hero.value?.length) throw pool.reason;
      console.error('SMSPool catalogue:', pool.reason.message);
    }
    const merged = new Map((pool.value ?? []).map((c) => [norm(c.name), { ...c, refs: { smspool: [service.id, c.id] } }]));
    for (const c of hero.value ?? []) {
      const name = COUNTRIES[c.name] ?? c.name;
      const ref = [c.code, c.id];
      const same = merged.get(norm(name));
      if (same) { same.refs.herosms = ref; same.cost = Math.min(same.cost, c.cost); }
      else merged.set(norm(name), { id: HERO_ONLY + c.id, name, iso: iso(name), cost: c.cost, refs: { herosms: ref } });
    }
    return [...merged.values()].filter((c) => !this.blocked.includes(c.iso.slice(0, 2))).sort((a, b) => a.cost - b.cost || a.name.localeCompare(b.name));
  }

  /** Live offers for one entry of countries(). Customers see "server 1/2", not the provider's name. */
  async offers(country) {
    const all = await Promise.allSettled(Object.entries(country.refs).map(async ([provider, [serviceRef, countryRef]]) => {
      const price = await this[provider].price(serviceRef, countryRef);
      return price && price.stock !== 0 && { ...price, provider, serviceRef, countryRef, server: provider === 'smspool' ? 1 : 2 };
    }));
    const offers = all.filter((r) => r.value).map((r) => r.value);
    const failed = all.find((r) => r.status === 'rejected');
    if (failed && !offers.length) throw failed.reason;
    return offers;
  }
}
