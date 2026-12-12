import { DataLoader } from './engine/dataLoader.js';
import { SaveManager } from './engine/saveManager.js';
import { MapEngine } from './engine/mapEngine.js';
import { BattleEngine } from './engine/battleEngine.js';
import { IdleAI } from './engine/idleAI.js';
import { OfflineSim } from './engine/offlineSim.js';
import { HUD } from './ui/hud.js';

class PokeIdleGame {
  constructor() {
    this.data = new DataLoader();
    this.save = null;
    this.map = null;
    this.battle = null;
    this.ai = null;
    this.offline = null;
    this.hud = null;
    this.state = null;
    this.loopTimer = null;
    this.activeTab = 'tabGame';
    this.pendingDialogAction = null;
  }

  async start() {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').then((reg) => {
        reg.update().catch(() => {});
      }).catch(() => {});
    }

    await this.data.init();
    this.save = new SaveManager(this.data);
    this.map = new MapEngine(document.getElementById('mapCanvas'), this.data);
    this.battle = new BattleEngine(this.data, this.save);
    this.ai = new IdleAI(this.map, this.battle, this.data);
    this.offline = new OfflineSim(this.data, this.save, this.battle);
    this.hud = new HUD(this.data, this.save, this.battle);

    this.state = this.save.load();
    await this.map.setMap(this.state.world.mapId, this.state, {
      x: this.state.world.x,
      y: this.state.world.y
    });

    this.bindUI();

    if (!this.state.started || this.state.team.length === 0) {
      document.getElementById('starterModal').classList.add('open');
    } else {
      const summary = this.offline.simulate(this.state);
      if (summary) {
        this.save.save(this.state);
        this.hud.showOfflineSummary(summary);
      }
    }

    this.refreshAll();
    this.restartLoop();

    // Smooth 60fps GBA render loop (walking animation, shimmering water, swaying flowers)
    const rafRender = () => {
      if (this.activeTab === 'tabGame' && this.map && this.state) {
        this.map.render(this.state);
    this.hud.updateInteractHint(this.state.settings.mode === 'manual' ? this.map.getNearbyInteractable(this.state) : null);
      }
      requestAnimationFrame(rafRender);
    };
    requestAnimationFrame(rafRender);

    // Auto-save periodically & when app goes to background
    setInterval(() => this.save.save(this.state), 10000);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        this.save.save(this.state);
      } else if (this.state.started) {
        const sum = this.offline.simulate(this.state);
        if (sum) {
          this.save.save(this.state);
          this.hud.showOfflineSummary(sum);
          this.refreshAll();
        }
      }
    });
  }

  restartLoop() {
    if (this.loopTimer) clearInterval(this.loopTimer);
    const ms = Math.max(150, Math.floor(this.data.config.baseTickMs / (this.state.settings.speed || 1)));
    this.loopTimer = setInterval(() => {
      if (this.state.started && this.state.settings.mode === 'auto') {
        const res = this.ai.step(this.state);
        if (res && res.exitInterior) {
          this.exitInteriorToReturn();
          return;
        }
        this.map.render(this.state);
        this.hud.updateTopBar(this.state);
        this.hud.updateBattleHUD(this.state, res?.log || null);
      } else {
        this.map.render(this.state);
      }
    }, ms);
  }

  refreshAll(customLog = null) {
    this.hud.updateTopBar(this.state);
    this.hud.updateBattleHUD(this.state, customLog);
    this.map.render(this.state);
    if (this.activeTab === 'tabTeam') this.renderTeam();
    if (this.activeTab === 'tabRegions') this.renderRegions();
    if (this.activeTab === 'tabDex') this.hud.renderDexTab(this.state, document.getElementById('dexSearch').value);
    if (this.activeTab === 'tabShop') this.renderShop();
  }

  async exitInteriorToReturn() {
    const ret = this.state.world.returnPos || { mapId: 'kanto_pallet', x: 9, y: 7 };
    this.hud.hideDialog();
    await this.map.setMap(ret.mapId, this.state, { x: ret.x, y: ret.y });
    this.state.world.dir = 'down';
    this.save.save(this.state);
    this.refreshAll();
  }

  closeDialogAndRunAction() {
    this.hud.hideDialog();
    const act = this.pendingDialogAction;
    this.pendingDialogAction = null;
    if (act === 'shop') {
      this.switchTab('tabShop');
    } else if (act === 'boss') {
      this.challengeCurrentBoss();
    } else if (act && act.type === 'trainer') {
      const b = this.battle.startTrainerBattle(this.state, act.trainer);
      if (b) {
        this.switchTab('tabGame');
        this.refreshAll(b.log);
        return;
      }
    }
    this.refreshAll();
  }

  triggerInteractable(inter) {
    if (!inter) return;
    if (inter.type === 'sign') {
      this.pendingDialogAction = null;
      this.hud.showDialog(`📜 ${inter.sign.title || 'CARTEL'}`, inter.sign.text);
      this.hud.updateInteractHint(null);
      return;
    }
    if (inter.type === 'npc') {
      const npc = inter.npc;
      let text = npc.dialogue;
      this.pendingDialogAction = null;

      if (npc.action === 'heal') {
        this.battle.healTeam(this.state);
        this.save.save(this.state);
        this.hud.toast('❤️ Equipo curado al 100%');
      } else if (npc.action === 'pokedex_check') {
        const caught = Object.values(this.state.pokedex).filter(d => d.caught).length;
        const shinies = Object.values(this.state.pokedex).filter(d => d.shiny).length;
        text = `¡Hola Bruno! Llevas ${caught} especies capturadas${shinies > 0 ? ` (${shinies} ✨ Shiny)` : ''} y ${this.state.badges.length}/9 medallas. ¡Sigue entrenando hacia el Nivel 200!`;
      } else if (npc.action === 'shop') {
        this.pendingDialogAction = 'shop';
      } else if (npc.action === 'boss') {
        const reg = this.data.getRegion(this.state.world.regionId);
        text = `¡Bienvenido al Estadio de ${reg.name}! Soy ${reg.boss.name}. Prepárate... ¡que comience el combate de Gimnasio!`;
        this.pendingDialogAction = 'boss';
      } else if (npc.action === 'trainer' && npc.trainer) {
        this.pendingDialogAction = { type: 'trainer', trainer: npc.trainer };
      }

      this.hud.showDialog(`💬 ${npc.name.toUpperCase()}`, text);
      this.hud.updateInteractHint(null);
      this.hud.updateBattleHUD(this.state);
    }
  }

  async handleManualMove(dir) {
    if (!this.state.started) return;
    if (this.hud.isDialogOpen()) {
      this.closeDialogAndRunAction();
      return;
    }
    if (this.state.settings.mode === 'auto') {
      this.state.settings.mode = 'manual';
      this.hud.toast('Cambiado a modo MANUAL');
    }
    if (this.battle.activeBattle) {
      this.hud.toast('Termina el combate o pulsa Huir');
      return;
    }

    const res = this.map.tryMove(this.state, dir);
    if (res.enterInterior) {
      this.state.world.returnPos = res.enterInterior.returnPos;
      await this.map.setMap(res.enterInterior.toMap, this.state);
      this.hud.toast(`Entrando en ${this.map.currentMap.name}`);
      this.save.save(this.state);
      this.refreshAll();
      return;
    }
    if (res.interactable) {
      this.triggerInteractable(res.interactable);
      return;
    }
    if (res.warp) {
      if (res.warp.toMap === '__RETURN__') {
        await this.exitInteriorToReturn();
        this.hud.toast(`Volviendo a ${this.map.currentMap.name}`);
        return;
      }
      await this.map.setMap(res.warp.toMap, this.state, { x: res.warp.toX, y: res.warp.toY });
      this.hud.toast(`Entrando en ${this.map.currentMap.name}`);
      this.save.save(this.state);
      this.refreshAll();
      return;
    }
    if (res.moved && res.inTallGrass && Math.random() < this.data.config.encounterRatePerGrassStep) {
      this.battle.startWildBattle(this.state);
    }
    this.refreshAll();
  }

  challengeCurrentBoss() {
    if (!this.state.started) return;
    this.battle.healTeam(this.state);
    const b = this.battle.startBossBattle(this.state);
    if (b) {
      this.switchTab('tabGame');
      this.refreshAll(b.log);
    }
  }

  switchTab(tabId) {
    this.activeTab = tabId;
    document.querySelectorAll('.tab-view').forEach(s => s.classList.toggle('active', s.id === tabId));
    document.querySelectorAll('.nav-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === tabId));
    this.refreshAll();
  }

  renderTeam() {
    this.hud.renderTeamTab(
      this.state,
      (teamIdx) => {
        if (teamIdx === 0) {
          if (this.state.team.length > 1) {
            const removed = this.state.team.splice(0, 1)[0];
            this.state.pc.push(removed);
            this.hud.toast('Movido a la Caja PC');
          } else {
            this.hud.toast('Debes llevar al menos 1 Pokémon');
          }
        } else {
          // Promote to lead (slot 0)
          const chosen = this.state.team.splice(teamIdx, 1)[0];
          this.state.team.unshift(chosen);
          this.hud.toast('Ahora es tu Pokémon líder ⭐');
        }
        this.save.save(this.state);
        this.refreshAll();
      },
      (pcIdx) => {
        if (this.state.team.length >= 6) {
          // Swap with last team member
          const fromPc = this.state.pc.splice(pcIdx, 1)[0];
          const toPc = this.state.team.pop();
          this.state.team.push(fromPc);
          this.state.pc.push(toPc);
          this.hud.toast('Intercambiado con el último del equipo');
        } else {
          const fromPc = this.state.pc.splice(pcIdx, 1)[0];
          this.state.team.push(fromPc);
          this.hud.toast('Añadido a tu equipo');
        }
        this.save.save(this.state);
        this.refreshAll();
      }
    );
  }

  renderRegions() {
    this.hud.renderRegionsTab(
      this.state,
      async (mapId) => {
        this.battle.activeBattle = null;
        await this.map.setMap(mapId, this.state);
        this.save.save(this.state);
        this.switchTab('tabGame');
        this.hud.toast(`Viajaste a ${this.map.currentMap.name}`);
      },
      async (regionId) => {
        const reg = this.data.getRegion(regionId);
        this.battle.activeBattle = null;
        await this.map.setMap(reg.maps[0].id, this.state);
        this.challengeCurrentBoss();
      }
    );
  }

  renderShop() {
    this.hud.renderShopTab(this.state, (itemId) => {
      const item = this.data.config.shopItems.find(i => i.id === itemId);
      if (!item) return;
      if (this.state.money < item.price) {
        this.hud.toast('No tienes suficiente dinero');
        return;
      }
      this.state.money -= item.price;
      this.state.bag[itemId] = (this.state.bag[itemId] || 0) + 1;
      this.save.save(this.state);
      this.hud.toast(`Compraste ${item.name} ✓`);
      this.refreshAll();
    });
  }

  bindUI() {
    // Starter selection
    document.querySelectorAll('.starter-card').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = Number(btn.dataset.starter);
        const starter = this.save.createPokemon(id, 5, false);
        this.state.team = [starter];
        this.state.started = true;
        this.battle.registerPokedex(this.state, id, { seen: true, caught: true });
        this.save.save(this.state);
        document.getElementById('starterModal').classList.remove('open');
        this.hud.toast('¡Aventura comenzada!');
        this.refreshAll('¡Tu aventura comienza en Pueblo Paleta!');
      });
    });

    // Offline modal close
    document.getElementById('btnCloseOffline').addEventListener('click', () => {
      document.getElementById('offlineModal').classList.remove('open');
    });

    // Bottom Nav
    document.querySelectorAll('.nav-btn').forEach(btn => {
      btn.addEventListener('click', () => this.switchTab(btn.dataset.tab));
    });

    // Mode Toggle AUTO / MANUAL
    document.getElementById('btnModeToggle').addEventListener('click', () => {
      this.state.settings.mode = this.state.settings.mode === 'auto' ? 'manual' : 'auto';
      this.save.save(this.state);
      this.refreshAll();
    });

    // Speed toggle x1 / x2 / x4
    document.getElementById('btnSpeed').addEventListener('click', () => {
      const next = this.state.settings.speed === 1 ? 2 : (this.state.settings.speed === 2 ? 4 : 1);
      this.state.settings.speed = next;
      this.save.save(this.state);
      this.restartLoop();
      this.refreshAll();
    });

    // Quick heal & Boss challenge
    const doHeal = () => {
      this.battle.healTeam(this.state);
      this.save.save(this.state);
      this.hud.toast('❤️ Equipo curado al 100%');
      this.refreshAll();
    };
    document.getElementById('btnHealQuick').addEventListener('click', doHeal);
    document.getElementById('btnHealTeamTab').addEventListener('click', doHeal);
    document.getElementById('btnChallengeBoss').addEventListener('click', () => this.challengeCurrentBoss());

    // Auto catch rules
    document.getElementById('chkCatchNew').addEventListener('change', (e) => {
      this.state.settings.catchNew = e.target.checked;
      this.save.save(this.state);
    });
    document.getElementById('chkCatchShiny').addEventListener('change', (e) => {
      this.state.settings.catchShiny = e.target.checked;
      this.save.save(this.state);
    });
    document.getElementById('chkCatchAll').addEventListener('change', (e) => {
      this.state.settings.catchAll = e.target.checked;
      this.save.save(this.state);
    });
    document.getElementById('selAutoBall').addEventListener('change', (e) => {
      this.state.settings.autoBall = e.target.value;
      this.save.save(this.state);
    });
    const selAv = document.getElementById('selAvatar');
    if (selAv) {
      selAv.addEventListener('change', (e) => {
        this.state.settings.avatar = e.target.value;
        this.save.save(this.state);
        this.hud.toast('Personaje actualizado ✓');
        this.refreshAll();
      });
    }

    // Manual D-pad & A/B buttons
    document.querySelectorAll('.d-btn').forEach(btn => {
      btn.addEventListener('click', () => this.handleManualMove(btn.dataset.dir));
    });
    const handleActionA = () => {
      if (this.hud.isDialogOpen()) {
        this.closeDialogAndRunAction();
        return;
      }
      if (this.battle.activeBattle) {
        const res = this.battle.executePlayerMove(this.state, 0);
        this.save.save(this.state);
        this.refreshAll(res?.log);
      } else {
        const nearby = this.map.interactFacing(this.state);
        if (nearby) this.triggerInteractable(nearby);
        else this.hud.toast('Acércate a un cartel, personaje o puerta');
      }
    };

    document.getElementById('btnManualA').addEventListener('click', handleActionA);
    document.getElementById('gbaDialog').addEventListener('click', () => this.closeDialogAndRunAction());
    document.getElementById('interactHint').addEventListener('click', handleActionA);

    document.getElementById('btnManualB').addEventListener('click', () => {
      if (this.hud.isDialogOpen()) {
        this.closeDialogAndRunAction();
        return;
      }
      if (this.battle.activeBattle) {
        const res = this.battle.runAway();
        this.refreshAll(res?.log);
      }
    });

    // Keyboard controls (Arrows/WASD + Enter/Space to read signs & talk!)
    window.addEventListener('keydown', (e) => {
      if (document.activeElement && ['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) return;
      const mapKey = { ArrowUp: 'up', w: 'up', ArrowDown: 'down', s: 'down', ArrowLeft: 'left', a: 'left', ArrowRight: 'right', d: 'right' };
      if (mapKey[e.key]) {
        e.preventDefault();
        this.handleManualMove(mapKey[e.key]);
      } else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        handleActionA();
      }
    });

    // Manual battle moves & catch buttons (event delegation)
    document.getElementById('movesGrid').addEventListener('click', (e) => {
      const btn = e.target.closest('.move-btn');
      if (!btn) return;
      const res = this.battle.executePlayerMove(this.state, Number(btn.dataset.move));
      this.save.save(this.state);
      this.refreshAll(res?.log);
    });

    document.querySelectorAll('.ball-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const res = this.battle.tryCatch(this.state, btn.dataset.ball);
        this.save.save(this.state);
        this.refreshAll(res?.log);
      });
    });

    document.getElementById('btnRun').addEventListener('click', () => {
      const res = this.battle.runAway();
      this.refreshAll(res?.log);
    });

    // Pokédex search
    document.getElementById('dexSearch').addEventListener('input', (e) => {
      this.hud.renderDexTab(this.state, e.target.value);
    });

    // Export / Import / Reset Save
    document.getElementById('btnExportSave').addEventListener('click', async () => {
      const code = this.save.exportCode(this.state);
      document.getElementById('saveCodeBox').value = code;
      try {
        await navigator.clipboard.writeText(code);
        this.hud.toast('Código copiado al portapapeles ✓');
      } catch {
        this.hud.toast('Código generado abajo');
      }
    });

    document.getElementById('btnImportSave').addEventListener('click', async () => {
      const code = document.getElementById('saveCodeBox').value.trim();
      if (!code) {
        this.hud.toast('Pega primero tu código en el recuadro');
        return;
      }
      try {
        this.state = this.save.importCode(code);
        this.battle.activeBattle = null;
        await this.map.setMap(this.state.world.mapId, this.state, { x: this.state.world.x, y: this.state.world.y });
        this.restartLoop();
        this.refreshAll('¡Partida importada con éxito!');
        this.hud.toast('Partida cargada ✓');
      } catch {
        this.hud.toast('Error: código inválido');
      }
    });

    document.getElementById('btnResetSave').addEventListener('click', async () => {
      if (!confirm('¿Seguro que quieres borrar toda tu partida y empezar desde cero?')) return;
      this.state = this.save.reset();
      this.battle.activeBattle = null;
      await this.map.setMap(this.state.world.mapId, this.state);
      document.getElementById('starterModal').classList.add('open');
      this.refreshAll();
    });
  }
}

const game = new PokeIdleGame();
game.start();
