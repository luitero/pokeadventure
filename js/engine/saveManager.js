const SAVE_KEY = 'pokeidle200_save_v1';

const NATURES = [
  { name: 'Firme', atk: 1.1, spa: 0.9 },
  { name: 'Modesta', spa: 1.1, atk: 0.9 },
  { name: 'Alegre', spe: 1.1, spa: 0.9 },
  { name: 'Miedosa', spe: 1.1, atk: 0.9 },
  { name: 'Osada', def: 1.1, atk: 0.9 },
  { name: 'Serena', spd: 1.1, atk: 0.9 },
  { name: 'Fuerte', atk: 1.0, spa: 1.0 }
];

export class SaveManager {
  constructor(dataLoader) {
    this.data = dataLoader;
  }

  xpForLevel(level) {
    const { multiplier, exponent } = this.data.config.xpCurve;
    if (level <= 1) return 0;
    return Math.floor(multiplier * Math.pow(level, exponent));
  }

  computeStats(mon) {
    const sp = this.data.getSpecies(mon.speciesId);
    const L = mon.level;
    const ivs = mon.ivs || { hp: 15, atk: 15, def: 15, spa: 15, spd: 15, spe: 15 };
    const nat = NATURES.find(n => n.name === mon.nature) || NATURES[6];

    const calc = (base, iv, mult = 1) =>
      Math.floor((Math.floor(((2 * base + iv) * L) / 100) + 5) * mult);

    const maxHp = Math.floor(((2 * sp.stats.hp + ivs.hp) * L) / 100) + L + 10;
    return {
      maxHp,
      atk: calc(sp.stats.atk, ivs.atk, nat.atk || 1),
      def: calc(sp.stats.def, ivs.def, nat.def || 1),
      spa: calc(sp.stats.spa, ivs.spa, nat.spa || 1),
      spd: calc(sp.stats.spd, ivs.spd, nat.spd || 1),
      spe: calc(sp.stats.spe, ivs.spe, nat.spe || 1)
    };
  }

  createPokemon(speciesId, level, forceShiny = false) {
    const sp = this.data.getSpecies(speciesId);
    const iv = () => Math.floor(Math.random() * 32);
    const nature = NATURES[Math.floor(Math.random() * NATURES.length)].name;
    const mon = {
      uid: 'p_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7),
      speciesId: sp.id,
      level: Math.min(this.data.config.maxLevel, Math.max(1, level)),
      xp: this.xpForLevel(level),
      ivs: { hp: iv(), atk: iv(), def: iv(), spa: iv(), spd: iv(), spe: iv() },
      nature,
      isShiny: !!forceShiny,
      currentHp: 1
    };
    const st = this.computeStats(mon);
    mon.currentHp = st.maxHp;
    return mon;
  }

  createNewState() {
    return {
      schemaVersion: this.data.config.schemaVersion,
      createdAt: Date.now(),
      lastActiveAt: Date.now(),
      started: false,
      money: 1500,
      badges: [],
      bag: {
        pokeball: 15,
        superball: 3,
        ultraball: 0,
        masterball: 0,
        potion: 5,
        hyperpotion: 0,
        shinycharm: 0
      },
      world: {
        regionId: 'kanto',
        mapId: 'kanto_pallet',
        x: 7,
        y: 7,
        dir: 'down'
      },
      settings: {
        mode: 'auto',
        speed: 1,
        catchNew: true,
        catchShiny: true,
        catchAll: false,
        autoBall: 'pokeball'
      },
      team: [],
      pc: [],
      pokedex: {} // id -> { seen, caught, shiny, defeated }
    };
  }

  load() {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return this.createNewState();
      const parsed = JSON.parse(raw);
      return this.migrate(parsed);
    } catch {
      return this.createNewState();
    }
  }

  migrate(st) {
    const base = this.createNewState();
    return {
      ...base,
      ...st,
      bag: { ...base.bag, ...(st.bag || {}) },
      world: { ...base.world, ...(st.world || {}) },
      settings: { ...base.settings, ...(st.settings || {}) },
      team: Array.isArray(st.team) ? st.team : [],
      pc: Array.isArray(st.pc) ? st.pc : [],
      badges: Array.isArray(st.badges) ? st.badges : [],
      pokedex: st.pokedex || {}
    };
  }

  save(state) {
    state.lastActiveAt = Date.now();
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify(state));
    } catch (e) {
      console.warn('Save failed:', e);
    }
  }

  exportCode(state) {
    state.lastActiveAt = Date.now();
    const json = JSON.stringify(state);
    return btoa(unescape(encodeURIComponent(json)));
  }

  importCode(code) {
    const json = decodeURIComponent(escape(atob(code.trim())));
    const parsed = JSON.parse(json);
    if (!parsed || !Array.isArray(parsed.team)) throw new Error('Código inválido');
    const migrated = this.migrate(parsed);
    this.save(migrated);
    return migrated;
  }

  reset() {
    localStorage.removeItem(SAVE_KEY);
    return this.createNewState();
  }
}
