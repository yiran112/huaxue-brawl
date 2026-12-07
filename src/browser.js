import { Account } from './account.js';
import { Game } from './main.js';
import { RaceHud } from './racehud.js';
import { Touch } from './touch.js';
import { UI } from './ui.js';
import { applyGameIcons } from './ui/web-icons.js';
import { loadArt } from './assets/registry.js';
import './ui/web-icons.css';
import './ui/side-nav.css';
import './ui/side-nav.css';

applyGameIcons(document.body);
const preview = import.meta.env.DEV && new URLSearchParams(location.search).has('results-preview');
function start() {
  window.game = new Game({ Account, UI, RaceHud, Touch, preview });
  if (preview) {
    import('../ref/results-preview.js').then(({ previewResults }) => previewResults(window.game));
  }
}
// 美术模型（src/assets/catalog.js 登记的）要在造第一个角色之前读好；一个都没有时直接开游戏
const art = loadArt();
if (art) art.then(start, start);
else start();
