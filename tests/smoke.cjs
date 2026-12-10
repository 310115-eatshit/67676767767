const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const html = fs.readFileSync('index.html', 'utf8');
const match = html.match(/<script>([\s\S]*?)<\/script>/);
assert.ok(match, 'index.html must include the game script');
assert.match(html, /aria-describedby="game-message save-status"/);
assert.match(html, /自行車站旁按 <kbd>B<\/kbd> 租還，公車站旁按 <kbd>T<\/kbd> 搭乘/);
const gameScript = match[1];
new vm.Script(gameScript, { filename: 'index.html inline game script' });

function createGame(storage = new Map()) {
  const elements = new Map();
  const windowListeners = new Map();
  let activeElement = null;
  let frameCallback;
  let now = 0;

  function element(id) {
    if (!elements.has(id)) {
      elements.set(id, {
        id,
        textContent: '',
        hidden: false,
        disabled: false,
        dataset: {},
        handlers: {},
        addEventListener(name, handler) { this.handlers[name] = handler; },
        focus() { activeElement = this; },
        getBoundingClientRect() { return { left: 0, top: 0, width: 960, height: 540 }; }
      });
    }
    return elements.get(id);
  }

  const canvas = element('city');
  canvas.width = 960;
  canvas.height = 540;
  canvas.getContext = () => new Proxy({}, {
    get(target, name) {
      if (['roundRect', 'clearRect', 'fillRect', 'beginPath', 'fill', 'stroke', 'moveTo', 'lineTo', 'arc', 'ellipse', 'quadraticCurveTo', 'save', 'translate', 'rotate', 'restore', 'fillText', 'setLineDash'].includes(name)) return () => {};
      return target[name];
    },
    set(target, name, value) { target[name] = value; return true; }
  });

  element('quest-choices').hidden = true;
  element('incident-choices').hidden = true;
  const questButtons = ['return', 'desk'].map(choice => Object.assign(element(`quest-${choice}`), { dataset: { choice } }));
  const incidentButtons = ['join', 'help'].map(choice => Object.assign(element(`incident-${choice}`), { dataset: { incidentChoice: choice } }));
  const document = {
    querySelector(selector) { return element(selector.slice(1)); },
    querySelectorAll(selector) {
      if (selector === '[data-choice]') return questButtons;
      if (selector === '[data-incident-choice]') return incidentButtons;
      return [];
    }
  };

  vm.runInNewContext(gameScript, {
    document,
    window: { addEventListener(name, handler) { windowListeners.set(name, handler); } },
    localStorage: {
      getItem(key) { return storage.get(key) || null; },
      setItem(key, value) { storage.set(key, value); }
    },
    performance: { now: () => 0 },
    requestAnimationFrame(callback) { frameCallback = callback; },
    Math, Set, JSON, Number, Array
  });

  return {
    element,
    canvas,
    questButtons,
    incidentButtons,
    focusedId() { return activeElement?.id || null; },
    tick(frames) {
      for (let index = 0; index < frames; index += 1) {
        now += 40;
        const callback = frameCallback;
        frameCallback = null;
        if (callback) callback(now);
      }
    },
    key(key, eventName = 'keydown') {
      windowListeners.get(eventName)?.({ key, preventDefault() {} });
    }
  };
}

function move(game, key, frames) {
  game.key(key);
  game.tick(frames);
  game.key(key, 'keyup');
}

function reachIncident(game) {
  move(game, 'd', 12);
  move(game, 's', 18);
  game.key('e');
}

// Invalid or old save values should be ignored without corrupting game state.
{
  const storage = new Map([['free-city-prototype-v1', JSON.stringify({
    photos: ['未知地點', '青葉咖啡'],
    streetIncidentChoice: 'unexpected',
    trust: -3,
    policeAttention: 1.5
  })]]);
  const game = createGame(storage);
  assert.equal(game.element('photo-count').textContent, '1/9');
  assert.match(game.element('photo-album-status').textContent, /青葉咖啡/);
  assert.equal(game.element('trust-count').textContent, '0');
  assert.equal(game.element('police-count').textContent, '0');
  reachIncident(game);
  assert.equal(game.element('incident-choices').hidden, false);
}

// Storage restrictions should be visible while the game remains playable.
{
  const unavailableStorage = new Map();
  unavailableStorage.get = () => { throw new Error('storage read blocked'); };
  unavailableStorage.set = () => { throw new Error('storage write blocked'); };
  const game = createGame(unavailableStorage);
  assert.match(game.element('save-status').textContent, /本機儲存不可用/);
  reachIncident(game);
  game.incidentButtons.find(button => button.dataset.incidentChoice === 'help').handlers.click();
  assert.match(game.element('game-message').textContent, /居民信任 \+1/);
  assert.match(game.element('save-status').textContent, /重新整理後可能無法保留進度/);
}

// Blocked click targets should stop and explain how to continue.
{
  const game = createGame();
  game.canvas.handlers.pointerdown({ clientX: 575, clientY: 350 });
  game.tick(45);
  assert.match(game.element('game-message').textContent, /前方被建築或河岸擋住/);
}

// Both incident outcomes should update the saved world state and survive a reload.
for (const [choice, expectedMessage, savedField, savedValue] of [
  ['help', '居民信任 +1', 'trust', 1],
  ['join', '警方關注 +1', 'policeAttention', 1]
]) {
  const storage = new Map();
  let game = createGame(storage);
  reachIncident(game);
  assert.equal(game.element('incident-choices').hidden, false);
  assert.equal(game.focusedId(), 'incident-join');
  game.incidentButtons.find(button => button.dataset.incidentChoice === choice).handlers.click();
  assert.ok(game.element('game-message').textContent.includes(expectedMessage));
  assert.equal(game.focusedId(), 'city');
  assert.equal(game.element('police-count').textContent, String(savedField === 'policeAttention' ? 1 : 0));
  assert.equal(game.element('trust-count').textContent, String(savedField === 'trust' ? 1 : 0));
  assert.equal(JSON.parse(storage.get('free-city-prototype-v1'))[savedField], savedValue);

  game = createGame(storage);
  reachIncident(game);
  assert.match(game.element('game-message').textContent, /受害者已到服務站報案|警方仍在調查/);
  assert.equal(game.element('police-count').textContent, String(savedField === 'policeAttention' ? 1 : 0));
  assert.equal(game.element('trust-count').textContent, String(savedField === 'trust' ? 1 : 0));
}

// Keyboard users should land on quest choices and return to the map after choosing.
{
  const game = createGame();
  move(game, 'd', 8);
  move(game, 'w', 6);
  game.key('e');
  assert.match(game.element('game-message').textContent, /找到一本素描本/);
  move(game, 'a', 8);
  move(game, 's', 3);
  game.key('e');
  assert.equal(game.focusedId(), 'quest-return');
  game.questButtons[0].handlers.click();
  assert.equal(game.focusedId(), 'city');
  assert.equal(game.element('trust-count').textContent, '1');
}

// The two new landmarks should be reachable and included in the photo total.
{
  const storage = new Map();
  let game = createGame(storage);
  assert.equal(game.element('photo-count').textContent, '0/9');
  assert.equal(game.element('photo-album-status').textContent, '尚未拍攝照片；走近地點後按 E 可拍下城市照片。');
  move(game, 's', 8);
  move(game, 'a', 33);
  game.key('e');
  assert.match(game.element('game-message').textContent, /中央轉運路口/);
  assert.equal(game.element('photo-count').textContent, '1/9');
  assert.match(game.element('photo-album-status').textContent, /中央轉運路口/);
  move(game, 'd', 48);
  game.key('e');
  assert.match(game.element('game-message').textContent, /港灣十字路口/);
  assert.equal(game.element('photo-count').textContent, '2/9');
  assert.match(game.element('photo-album-status').textContent, /中央轉運路口、港灣十字路口/);
  game.key('e');
  assert.equal(game.element('photo-count').textContent, '2/9');
  game = createGame(storage);
  assert.match(game.element('photo-album-status').textContent, /中央轉運路口、港灣十字路口/);
}

// Residents rotate activities, while the closest cafe interaction remains available.
{
  const game = createGame();
  move(game, 's', 8);
  move(game, 'd', 24);
  game.key('e');
  assert.match(game.element('game-message').textContent, /公車時刻/);
  game.tick(800);
  game.key('e');
  assert.match(game.element('game-message').textContent, /港灣路散步/);
}
{
  const game = createGame();
  move(game, 'w', 6);
  move(game, 'a', 41);
  game.key('e');
  assert.match(game.element('game-message').textContent, /阿晴.*搭公車/);
  move(game, 'a', 4);
  move(game, 's', 2);
  game.key('e');
  assert.match(game.element('game-message').textContent, /青葉咖啡.*拍下照片/);
}

// The suburb path and the industrial landmark are walkable.
{
  const game = createGame();
  move(game, 's', 8);
  move(game, 'a', 54);
  move(game, 's', 23);
  game.key('e');
  assert.match(game.element('game-message').textContent, /郊區小菜園/);
}
{
  const game = createGame();
  move(game, 'w', 6);
  move(game, 'd', 24);
  game.key('e');
  assert.match(game.element('game-message').textContent, /港區貨運廣場/);
}

// Bike rental is station-bound; buses connect both districts and disallow riding a bike aboard.
{
  const game = createGame();
  assert.equal(game.element('ride-toggle').disabled, true);
  move(game, 's', 8);
  move(game, 'a', 25);
  assert.equal(game.element('ride-toggle').disabled, false);
  game.key('b');
  assert.equal(game.element('travel-mode').textContent, '騎乘中');
  move(game, 'a', 2);
  game.key('e');
  assert.match(game.element('game-message').textContent, /中央轉運路口/);
}
{
  const game = createGame();
  move(game, 's', 8);
  move(game, 'a', 16);
  assert.equal(game.element('bus-ride').disabled, false);
  game.key('t');
  assert.match(game.element('game-message').textContent, /抵達港灣站/);
  assert.equal(game.element('district-label').textContent, '海邊');
  game.element('bus-ride').handlers.click();
  assert.match(game.element('game-message').textContent, /抵達中央轉運站/);
  assert.equal(game.element('district-label').textContent, '市中心');
}
{
  const game = createGame();
  move(game, 's', 8);
  move(game, 'a', 25);
  game.key('b');
  move(game, 'd', 7);
  game.key('t');
  assert.match(game.element('game-message').textContent, /歸還自行車/);
}

console.log('Game smoke checks passed.');
