// 美术模型预览的微信版模拟：npm run art:lab:wechat
// 和 scripts/build-wechat.js 一样把 three 换成微信用的 r162，页面用 WebGL1 画（?webgl1），检查蒙皮兼容（src/assets/load.js）在微信的条件下对不对
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

export default defineConfig({
  root: fileURLToPath(new URL('..', import.meta.url)),
  publicDir: 'public',
  cacheDir: 'node_modules/.vite-wechat-sim',
  server: { port: 5180 },
  resolve: {
    alias: [
      { find: /^three$/, replacement: 'three-wechat' },
      { find: /^three\/addons\//, replacement: 'three-wechat/addons/' },
    ],
  },
});
