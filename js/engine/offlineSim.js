export class OfflineSim {
  constructor(dataLoader, saveManager, battleEngine) {
    this.data = dataLoader;
    this.save = saveManager;
    this.battle = battleEngine;
  }

  simulate(state) {
    if (!state.started || !state.lastActiveAt || state.team.length === 0) return null;
    const now = Date.now();
    const elapsedMs = now - state.lastActiveAt;
    if (elapsedMs < 60 * 1000) return null; // Less than 1 minute -> skip

    const maxMs = this.data.config.offlineMaxHours * 3600 * 1000;
    const cappedMs = Math.min(elapsedMs, maxMs);
    const minutes = Math.floor(cappedMs / 60000);
    const battles = Math.max(1, Math.floor(minutes * this.data.config.offlineBattlesPerMinute));

    const { mapMeta } = this.data.getMapMeta(state.world.mapId);
    const pool = mapMeta.encounters && mapMeta.encounters.length ? mapMeta.encounters : [16, 19];
    const lead = state.team[0];

    let totalXp = 0;
    let totalMoney = 0;
    let caughtList = [];
    let shinyCount = 0;
    const startLvl = lead.level;

    const shinyRate = this.data.config.shinyChance * (state.bag.shinycharm > 0 ? this.data.config.shinyCharmMultiplier : 1);

    for (let i = 0; i < battles; i++) {
      const spId = pool[Math.floor(Math.random() * pool.length)];
      const sp = this.data.getSpecies(spId);
      const lvl = Math.floor(Math.random() * (mapMeta.maxLevel - mapMeta.minLevel + 1)) + mapMeta.minLevel;
      const isShiny = Math.random() < shinyRate;

      this.battle.registerPokedex(state, spId, { seen: true, defeated: true });

      const xp = Math.max(8, Math.floor((sp.baseXp * lvl * this.data.config.xpCurve.battleXpScale) / 4));
      const money = Math.floor(lvl * 22 + 30);
      totalXp += xp;
      totalMoney += money;

      // Auto-catch check
      const ball = state.settings.autoBall || 'pokeball';
      const dex = state.pokedex[String(spId)];
      const wantCatch = (state.bag[ball] || 0) > 0 && (
        (state.settings.catchShiny && isShiny) ||
        state.settings.catchAll ||
        (state.settings.catchNew && (!dex || !dex.caught))
      );

      if (wantCatch && Math.random() < 0.65) {
        state.bag[ball]--;
        const mon = this.save.createPokemon(spId, lvl, isShiny);
        this.battle.registerPokedex(state, spId, { seen: true, caught: true, shiny: isShiny });
        if (state.team.length < 6) state.team.push(mon);
        else state.pc.push(mon);
        caughtList.push(`${isShiny ? '✨ ' : ''}${sp.name} (Nv.${lvl})`);
        if (isShiny) shinyCount++;
      }
    }

    state.money += totalMoney;
    const lvlMsgs = this.battle.awardXp(state, lead, totalXp);
    this.battle.healTeam(state);

    return {
      minutes,
      routeName: mapMeta.name,
      battles,
      totalXp,
      totalMoney,
      levelsGained: lead.level - startLvl,
      caughtList,
      shinyCount,
      evolutions: lvlMsgs.filter(m => m.includes('evolucionó'))
    };
  }
}
