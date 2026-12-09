export class DataLoader {
  constructor() {
    this.config = null;
    this.types = null;
    this.regions = [];
    this.pokemon = {};
    this.mapsCache = {};
    this.localSpriteAvailability = new Map();
  }

  async init() {
    const [config, types, regions, pokemonBase] = await Promise.all([
      fetch('./data/config.json').then(r => r.json()),
      fetch('./data/types.json').then(r => r.json()),
      fetch('./data/regions.json').then(r => r.json()),
      fetch('./data/pokemon_base.json').then(r => r.json())
    ]);
    this.config = config;
    this.types = types;
    this.regions = regions;
    this.pokemon = pokemonBase;
  }

  getSpecies(id) {
    const key = String(id);
    if (this.pokemon[key]) return this.pokemon[key];
    // Fallback generic entry for any ID 1..1025 not yet in pokemon_base.json
    return {
      id: Number(id),
      name: `Pokémon #${id}`,
      types: ['Normal'],
      stats: { hp: 70, atk: 70, def: 70, spa: 70, spd: 70, spe: 70 },
      catchRate: 75,
      baseXp: 120,
      evo: null,
      moves: [{ name: 'Placaje', type: 'Normal', power: 50 }]
    };
  }

  getRegion(regionId) {
    return this.regions.find(r => r.id === regionId) || this.regions[0];
  }

  getMapMeta(mapId) {
    for (const reg of this.regions) {
      const m = reg.maps.find(x => x.id === mapId);
      if (m) return { region: reg, mapMeta: m };
    }
    return { region: this.regions[0], mapMeta: this.regions[0].maps[0] };
  }

  async loadMap(mapId) {
    if (this.mapsCache[mapId]) return this.mapsCache[mapId];
    const { region, mapMeta } = this.getMapMeta(mapId);
    if (mapMeta.file) {
      try {
        const res = await fetch(mapMeta.file);
        if (res.ok) {
          const data = await res.json();
          this.mapsCache[mapId] = { ...data, theme: region.theme };
          return this.mapsCache[mapId];
        }
      } catch (e) {
        console.warn('Map load fallback for', mapId, e);
      }
    }
    // Procedural pixel-art route fallback so all 9 regions are immediately playable
    const generated = this.generateProceduralRoute(mapMeta, region);
    this.mapsCache[mapId] = generated;
    return generated;
  }

  generateProceduralRoute(mapMeta, region) {
    const w = 16, h = 12;
    const tiles = [];
    for (let y = 0; y < h; y++) {
      const row = [];
      for (let x = 0; x < w; x++) {
        if (y === 0 || y === h - 1 || x === 0 || x === w - 1) {
          row.push(1); // border trees
        } else if (x === 7 || x === 8) {
          row.push(3); // central path
        } else if ((y >= 2 && y <= 4 && (x <= 5 || x >= 10)) || (y >= 6 && y <= 9 && (x <= 5 || x >= 10))) {
          row.push(2); // tall grass patches
        } else {
          row.push(0); // normal grass
        }
      }
      tiles.push(row);
    }
    // Place Pokémon Center and Gym on the route
    tiles[5][5] = 5;
    tiles[5][6] = 3;
    tiles[5][10] = 6;
    tiles[5][9] = 3;

    return {
      id: mapMeta.id,
      name: mapMeta.name,
      width: w,
      height: h,
      spawn: { x: 7, y: 8 },
      warps: [],
      theme: region.theme,
      tiles
    };
  }

  getSpriteUrl(id, isShiny = false) {
    const padded = String(id).padStart(4, '0');
    const localKey = `${padded}_${isShiny ? 's' : 'n'}`;
    if (this.localSpriteAvailability.get(localKey) === true) {
      return `${this.config.spriteSources.localBase}${padded}${isShiny ? '_shiny' : ''}.png`;
    }
    const tpl = isShiny ? this.config.spriteSources.remoteShiny : this.config.spriteSources.remoteNormal;
    return tpl.replace('{id}', String(id));
  }

  // Apply sprite to <img> with automatic local-first -> remote fallback
  applySprite(imgEl, id, isShiny = false) {
    if (!imgEl || !id) return;
    const padded = String(id).padStart(4, '0');
    const localUrl = `${this.config.spriteSources.localBase}${padded}${isShiny ? '_shiny' : ''}.png`;
    const remoteTpl = isShiny ? this.config.spriteSources.remoteShiny : this.config.spriteSources.remoteNormal;
    const remoteUrl = remoteTpl.replace('{id}', String(id));
    const localKey = `${padded}_${isShiny ? 's' : 'n'}`;

    imgEl.classList.toggle('shiny', !!isShiny);

    if (this.localSpriteAvailability.get(localKey) === false) {
      if (imgEl.src !== remoteUrl) imgEl.src = remoteUrl;
      return;
    }

    imgEl.onerror = () => {
      this.localSpriteAvailability.set(localKey, false);
      imgEl.onerror = null;
      imgEl.src = remoteUrl;
    };
    imgEl.onload = () => {
      if (imgEl.src.includes(padded)) {
        this.localSpriteAvailability.set(localKey, true);
      }
    };
    imgEl.src = localUrl;
  }
}
