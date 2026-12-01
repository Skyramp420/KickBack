const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const vdf = require('../src/main/library/vdf');
const steam = require('../src/main/library/steam');
const epic = require('../src/main/library/epic');
const fs = require('fs');

const fx = path.join(__dirname, 'fixtures');

test('vdf parses nesting, escapes and case-insensitive get', () => {
  const d = vdf.parse(fs.readFileSync(path.join(fx, 'steam/steamapps/appmanifest_570.acf'), 'utf8'));
  assert.strictEqual(vdf.get(d, 'appstate', 'NAME'), 'Dota "2"');
  const one = vdf.parse('"AppState" { "appid" "228980" "name" "X" }');
  assert.strictEqual(vdf.get(one, 'AppState', 'appid'), '228980');
});

test('steam library folders keep root and parse paths', () => {
  const root = path.join(fx, 'steam');
  const folders = steam._test.libraryFolders(root);
  assert.deepStrictEqual(folders, [root]); // other paths do not exist here
});

test('steam playtime from localconfig (Apps capitalised)', () => {
  const s = steam._test.playStats(path.join(fx, 'steam'));
  assert.strictEqual(s['570'].minutes, 4321);
  assert.strictEqual(s['570'].lastPlayed, 1764000000 * 1000);
});

test('steam local artwork in both old and new cache layouts', () => {
  const a = steam._test.localArt(path.join(fx, 'steam'), '570');
  assert.ok(a.hero.endsWith(path.join('570', 'abc', 'library_hero.jpg')));
  assert.ok(a.logo.endsWith('570_logo.png'));
});

test('steam scan finds the game and skips redistributables', async () => {
  process.env.STEAM_ROOT = path.join(fx, 'steam');
  const games = await steam.scan();
  assert.strictEqual(games.length, 1);
  assert.strictEqual(games[0].name, 'Dota "2"');
  assert.strictEqual(games[0].minutes, 4321);
  assert.strictEqual(games[0].launch.url, 'steam://rungameid/570');
});

test('epic manifests: games only, no DLC or engine', () => {
  const games = epic.scan(path.join(fx, 'epic'));
  assert.strictEqual(games.length, 1);
  assert.strictEqual(games[0].name, 'Rocket League');
  assert.match(games[0].launch.url, /^com\.epicgames\.launcher:\/\/apps\/9773aa1aa54f4f7b80e44bef04986cea%3A530145df28a24424923f5828cc9031a1%3ASugar\?action=launch&silent=true$/);
});
