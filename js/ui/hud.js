export class HUD {
  constructor(dataLoader, saveManager, battleEngine) {
    this.data = dataLoader;
    this.save = saveManager;
    this.battle = battleEngine;
    this.numFmt = new Intl.NumberFormat('es-ES');
  }

  toast(msg) {
    const t = document.getElementById('toast');
    if (!t) return;
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(t._timer);
    t._timer = setTimeout(() => t.classList.remove('show'), 2300);
  }

  updateTopBar(state) {
    const isInt = state.world.mapId && state.world.mapId.startsWith('int_');
    const reg = this.data.getRegion(state.world.regionId);
    const { mapMeta } = this.data.getMapMeta(state.world.mapId);
    document.getElementById('hudRegion').textContent = reg.name;
    document.getElementById('hudMapName').textContent = mapMeta.name;
    document.getElementById('hudRouteLevels').textContent = isInt ? '🏠 Interior' : `Nv. ${mapMeta.minLevel}–${mapMeta.maxLevel}`;
    document.getElementById('hudMoney').textContent = this.numFmt.format(state.money);
    document.getElementById('hudBadges').textContent = state.badges.length;
    document.getElementById('shopMoney').textContent = this.numFmt.format(state.money);

    const modeBtn = document.getElementById('btnModeToggle');
    const isAuto = state.settings.mode === 'auto';
    modeBtn.textContent = isAuto ? '🤖 AUTO' : '🎮 MANUAL';
    modeBtn.className = `mode-btn ${isAuto ? 'auto' : 'manual'}`;

    document.getElementById('manualControls').style.display = isAuto ? 'none' : 'flex';
    document.getElementById('autoStrip').style.display = isAuto ? 'flex' : 'none';
    document.getElementById('btnSpeed').textContent = `⚡ x${state.settings.speed}`;

    // Sync auto checkboxes
    document.getElementById('chkCatchNew').checked = !!state.settings.catchNew;
    document.getElementById('chkCatchShiny').checked = !!state.settings.catchShiny;
    document.getElementById('chkCatchAll').checked = !!state.settings.catchAll;
    document.getElementById('selAutoBall').value = state.settings.autoBall || 'pokeball';
    const selAv = document.getElementById('selAvatar');
    if (selAv) selAv.value = state.settings.avatar || 'brendan';
  }

  updateBattleHUD(state, customLog = null) {
    const lead = this.battle.getLeadPokemon(state) || state.team[0];
    if (lead) {
      const pSp = this.data.getSpecies(lead.speciesId);
      const pSt = this.save.computeStats(lead);
      const curXp = lead.xp - this.save.xpForLevel(lead.level);
      const needXp = Math.max(1, this.save.xpForLevel(lead.level + 1) - this.save.xpForLevel(lead.level));
      const xpPct = lead.level >= this.data.config.maxLevel ? 100 : Math.min(100, Math.max(0, Math.floor((curXp / needXp) * 100)));

      const pPct = Math.max(0, Math.floor((lead.currentHp / pSt.maxHp) * 100));
      document.getElementById('pName').textContent = `${lead.isShiny ? '✨ ' : ''}${pSp.name}`;
      document.getElementById('pLvl').textContent = `Nv.${lead.level}`;
      const pBar = document.getElementById('pHpBar');
      pBar.style.width = `${pPct}%`;
      pBar.className = 'hp-fill ' + (pPct > 50 ? 'hp-high' : (pPct > 20 ? 'hp-mid' : 'hp-low'));
      document.getElementById('pXpBar').style.width = `${xpPct}%`;
      document.getElementById('pHpText').textContent = `${lead.currentHp}/${pSt.maxHp} PS`;
      this.data.applySprite(document.getElementById('pSprite'), lead.speciesId, lead.isShiny);
    }

    const battle = this.battle.activeBattle;
    const actionsBox = document.getElementById('manualBattleActions');
    const battleCard = document.getElementById('battleCard');
    if (battleCard) battleCard.classList.toggle('in-battle', !!(battle && battle.enemy));

    if (battle && battle.enemy) {
      const e = battle.enemy;
      const eSp = this.data.getSpecies(e.speciesId);
      const eSt = this.save.computeStats(e);
      const ePct = Math.max(0, Math.floor((e.currentHp / eSt.maxHp) * 100));

      document.getElementById('eName').textContent = `${e.isShiny ? '✨ ' : ''}${eSp.name}`;
      document.getElementById('eLvl').textContent = `Nv.${e.level}`;
      const eBar = document.getElementById('eHpBar');
      eBar.style.width = `${ePct}%`;
      eBar.className = 'hp-fill enemy ' + (ePct > 50 ? 'hp-high' : (ePct > 20 ? 'hp-mid' : 'hp-low'));
      document.getElementById('eHpText').textContent = `${e.currentHp}/${eSt.maxHp} PS`;
      document.getElementById('vsBadge').textContent = battle.isBoss ? '🏆' : (battle.isTrainer ? '⚔️' : 'VS');
      this.data.applySprite(document.getElementById('eSprite'), e.speciesId, e.isShiny);
      document.getElementById('eSprite').style.visibility = 'visible';

      if (state.settings.mode === 'manual' && lead) {
        actionsBox.style.display = 'block';
        this.renderManualMoves(lead);
        document.getElementById('cntPokeball').textContent = state.bag.pokeball || 0;
        document.getElementById('cntSuperball').textContent = state.bag.superball || 0;
        document.getElementById('cntUltraball').textContent = state.bag.ultraball || 0;
      } else {
        actionsBox.style.display = 'none';
      }
    } else {
      document.getElementById('eName').textContent = 'Explorando...';
      document.getElementById('eLvl').textContent = '';
      document.getElementById('eHpBar').style.width = '0%';
      document.getElementById('eHpText').textContent = state.settings.mode === 'auto' ? 'Piloto automático activo' : 'Camina por la hierba';
      document.getElementById('vsBadge').textContent = '🌿';
      document.getElementById('eSprite').style.visibility = 'hidden';
      actionsBox.style.display = 'none';
    }

    if (customLog) {
      document.getElementById('battleLog').textContent = customLog;
    } else if (battle && battle.log) {
      document.getElementById('battleLog').textContent = battle.log;
    }
  }

  renderManualMoves(lead) {
    const sp = this.data.getSpecies(lead.speciesId);
    const grid = document.getElementById('movesGrid');
    grid.innerHTML = sp.moves.map((m, idx) => {
      const color = this.data.types.colors[m.type] || '#89b4fa';
      return `<button class="move-btn" data-move="${idx}" style="border-left:4px solid ${color}">
        <span>${m.name}</span>
        <small style="color:${color}">${m.type}</small>
      </button>`;
    }).join('');
  }

  renderTeamTab(state, onSelectTeam, onSelectPc) {
    document.getElementById('teamCount').textContent = state.team.length;
    document.getElementById('pcCount').textContent = state.pc.length;

    const teamEl = document.getElementById('teamList');
    teamEl.innerHTML = state.team.map((mon, idx) => {
      const sp = this.data.getSpecies(mon.speciesId);
      const st = this.save.computeStats(mon);
      const ivTotal = Object.values(mon.ivs || {}).reduce((a, b) => a + b, 0);
      const ivPct = Math.round((ivTotal / 186) * 100);
      const imgUrl = this.data.getSpriteUrl(mon.speciesId, mon.isShiny);
      const badges = sp.types.map(t => `<span class="type-badge" style="background:${this.data.types.colors[t] || '#ccc'}">${t}</span>`).join('');
      return `
        <div class="poke-card ${idx === 0 ? 'lead' : ''}" data-team-idx="${idx}">
          <img src="${imgUrl}" class="${mon.isShiny ? 'shiny' : ''}" alt="${sp.name}" />
          <div class="poke-card-info">
            <div><strong>${idx === 0 ? '⭐ ' : ''}${mon.isShiny ? '✨ ' : ''}${sp.name}</strong> <span class="f-lvl">Nv.${mon.level}</span></div>
            <div style="margin:2px 0;">${badges}</div>
            <div class="muted">${mon.currentHp}/${st.maxHp} PS · IV ${ivPct}% · ${mon.nature}</div>
          </div>
        </div>`;
    }).join('');

    teamEl.querySelectorAll('.poke-card').forEach(el => {
      el.addEventListener('click', () => onSelectTeam(Number(el.dataset.teamIdx)));
    });

    const pcEl = document.getElementById('pcList');
    if (state.pc.length === 0) {
      pcEl.innerHTML = '<div class="muted">Tu Caja PC está vacía. Los Pokémon capturados cuando el equipo tiene 6 aparecen aquí.</div>';
    } else {
      pcEl.innerHTML = state.pc.map((mon, idx) => {
        const sp = this.data.getSpecies(mon.speciesId);
        const imgUrl = this.data.getSpriteUrl(mon.speciesId, mon.isShiny);
        return `
          <div class="poke-card" data-pc-idx="${idx}">
            <img src="${imgUrl}" class="${mon.isShiny ? 'shiny' : ''}" alt="${sp.name}" />
            <div class="poke-card-info">
              <div><strong>${mon.isShiny ? '✨ ' : ''}${sp.name}</strong> <span class="f-lvl">Nv.${mon.level}</span></div>
              <div class="muted">${mon.nature} · Tocar para equipo</div>
            </div>
          </div>`;
      }).join('');
      pcEl.querySelectorAll('.poke-card').forEach(el => {
        el.addEventListener('click', () => onSelectPc(Number(el.dataset.pcIdx)));
      });
    }
  }

  renderRegionsTab(state, onSelectMap, onChallengeRegion) {
    const el = document.getElementById('regionsList');
    el.innerHTML = this.data.regions.map(reg => {
      const unlocked = !reg.requiredBadge || state.badges.includes(reg.requiredBadge);
      const cleared = state.badges.includes(reg.id);
      const routesHtml = reg.maps.map(m => {
        const isCurrent = state.world.mapId === m.id;
        return `<button class="route-btn ${isCurrent ? 'current' : ''}" data-map="${m.id}" ${unlocked ? '' : 'disabled'}>
          ${isCurrent ? '📍 ' : ''}${m.name} (Nv.${m.minLevel}–${m.maxLevel})
        </button>`;
      }).join('');

      return `
        <div class="region-card ${unlocked ? '' : 'locked'}">
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <strong>${unlocked ? (cleared ? '🏅 ' : '🌍 ') : '🔒 '}${reg.name}</strong>
            <span class="muted">Nv. ${reg.levelRange[0]}–${reg.levelRange[1]}</span>
          </div>
          <div class="region-routes">${routesHtml}</div>
          ${unlocked ? `<div style="margin-top:8px;">
            <button class="mini-btn boss-btn" data-boss="${reg.id}">
              🏆 ${cleared ? 'Revancha:' : 'Retar Líder:'} ${reg.boss.name}
            </button>
          </div>` : `<div class="muted" style="margin-top:6px;">Derrota al Líder de la región anterior para desbloquear.</div>`}
        </div>`;
    }).join('');

    el.querySelectorAll('[data-map]').forEach(btn => {
      btn.addEventListener('click', () => onSelectMap(btn.dataset.map));
    });
    el.querySelectorAll('[data-boss]').forEach(btn => {
      btn.addEventListener('click', () => onChallengeRegion(btn.dataset.boss));
    });
  }

  renderDexTab(state, query = '') {
    const q = query.trim().toLowerCase();
    const allSpecies = Object.values(this.data.pokemon).sort((a, b) => a.id - b.id);
    const caughtCount = Object.values(state.pokedex).filter(d => d.caught).length;
    const shinyCount = Object.values(state.pokedex).filter(d => d.shiny).length;
    document.getElementById('dexStats').textContent = `${caughtCount} capturados · ${shinyCount} ✨ (Base 1–1025)`;

    const filtered = allSpecies.filter(sp => {
      if (!q) return true;
      return sp.name.toLowerCase().includes(q) || String(sp.id).includes(q);
    });

    const el = document.getElementById('dexList');
    el.innerHTML = filtered.map(sp => {
      const entry = state.pokedex[String(sp.id)] || {};
      const imgUrl = this.data.getSpriteUrl(sp.id, !!entry.shiny);
      return `
        <div class="dex-cell ${entry.caught ? '' : 'uncaught'}">
          <div class="muted">#${String(sp.id).padStart(4, '0')} ${entry.shiny ? '✨' : ''}</div>
          <img src="${imgUrl}" loading="lazy" alt="${sp.name}" />
          <div><strong>${entry.seen || entry.caught ? sp.name : '???'}</strong></div>
          <div class="muted">${entry.caught ? 'Capturado' : (entry.seen ? 'Visto' : 'Sin ver')}</div>
        </div>`;
    }).join('');
  }

  renderShopTab(state, onBuy) {
    document.getElementById('shopMoney').textContent = this.numFmt.format(state.money);
    const el = document.getElementById('shopList');
    el.innerHTML = this.data.config.shopItems.map(item => {
      const owned = state.bag[item.id] || 0;
      const maxed = item.type === 'key' && owned > 0;
      const iconUrl = this.data.getItemIconUrl(item.id);
      return `
        <div class="shop-item">
          <div class="shop-item-left">
            <img src="${iconUrl}" class="gba-item-icon" alt="${item.name}" />
            <div>
              <strong>${item.name}</strong> <span class="muted">(Tienes: ${owned})</span>
              <div class="muted">${item.desc}</div>
            </div>
          </div>
          <button class="act-btn primary-btn" data-buy="${item.id}" ${maxed ? 'disabled' : ''}>
            ${maxed ? 'Comprado' : `💰 ${this.numFmt.format(item.price)}`}
          </button>
        </div>`;
    }).join('');

    el.querySelectorAll('[data-buy]').forEach(btn => {
      btn.addEventListener('click', () => onBuy(btn.dataset.buy));
    });
  }

  showOfflineSummary(summary) {
    const body = document.getElementById('offlineSummaryBody');
    const caughtText = summary.caughtList.length
      ? `<strong>Capturados (${summary.caughtList.length}):</strong> ${summary.caughtList.slice(0, 8).join(', ')}${summary.caughtList.length > 8 ? '...' : ''}`
      : 'No se capturaron nuevos Pokémon.';
    const evoText = summary.evolutions.length ? `<br/>${summary.evolutions.join('<br/>')}` : '';

    body.innerHTML = `
      <div>⏱ Tiempo fuera: <strong>${summary.minutes} min</strong> en <strong>${summary.routeName}</strong></div>
      <div>⚔️ Combates simulados: <strong>${summary.battles}</strong></div>
      <div>⭐ Experiencia ganada: <strong>+${this.numFmt.format(summary.totalXp)} XP</strong> (+${summary.levelsGained} niveles)</div>
      <div>💰 Dinero obtenido: <strong>+${this.numFmt.format(summary.totalMoney)}₽</strong></div>
      <div style="margin-top:6px;">${caughtText}${evoText}</div>
    `;
    document.getElementById('offlineModal').classList.add('open');
  }

  showDialog(title, text) {
    const box = document.getElementById('gbaDialog');
    if (!box) return;
    document.getElementById('gbaDialogTitle').textContent = title || 'MENSAJE';
    document.getElementById('gbaDialogText').textContent = text || '';
    box.classList.add('open');
  }

  hideDialog() {
    const box = document.getElementById('gbaDialog');
    if (box) box.classList.remove('open');
  }

  isDialogOpen() {
    const box = document.getElementById('gbaDialog');
    return !!(box && box.classList.contains('open'));
  }

  updateInteractHint(nearby) {
    const btn = document.getElementById('interactHint');
    if (!btn) return;
    if (!nearby || this.isDialogOpen()) {
      btn.classList.remove('show');
      return;
    }
    if (nearby.type === 'npc') {
      btn.textContent = `💬 Hablar con ${nearby.npc.name} (A)`;
    } else if (nearby.type === 'sign') {
      btn.textContent = `📜 Leer ${nearby.sign.title || 'cartel'} (A)`;
    }
    btn.classList.add('show');
  }
}
