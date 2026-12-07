// 微信版读美术模型：清单里的 path 指向 models-N 分包，先 wx.loadSubpackage 再从包里读文件
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

test('微信：模型在 models-N 分包里，先加载分包再读文件，同一个分包只加载一次', async (t) => {
  const loaded = [];
  const read = [];
  const { exportGlb } = await import('../scripts/lib/node-gltf.js');
  const { EXAMPLES } = await import('../scripts/lib/art-template.js');
  const scene = new THREE.Scene();
  scene.add(EXAMPLES['hat/0']());
  const hat = await exportGlb(scene);
  globalThis.__WECHAT_API_ORIGIN__ = '';
  globalThis.GameGlobal = {};
  globalThis.wx = {
    createCanvas: () => ({}),
    getWindowInfo: () => ({ windowWidth: 1280, windowHeight: 720 }),
    getStorageSync() {},
    setStorageSync() {},
    removeStorageSync() {},
    loadSubpackage({ name, success }) {
      loaded.push(name);
      setTimeout(success);
    },
    getFileSystemManager: () => ({
      readFile({ filePath, success, fail }) {
        read.push(filePath);
        if (!loaded.includes(filePath.split('/')[0])) fail(new Error('分包还没加载'));
        else success({ data: hat.slice().buffer });
      },
    }),
  };
  t.after(() => {
    delete globalThis.__WECHAT_API_ORIGIN__;
    delete globalThis.GameGlobal;
    delete globalThis.wx;
  });

  const { runtime } = await import('../wechat/runtime.js');
  const { loadArt, artAsset } = await import('../src/assets/registry.js');
  const list = [
    { slot: 'hat', id: '0', file: 'hat/0.glb', path: 'models-1/hat/0.glb' },
    { slot: 'hat', id: '1', file: 'hat/1.glb', path: 'models-1/hat/1.glb' },
  ];
  const status = await loadArt({ list, read: (url) => runtime.fetch(url).then((r) => r.arrayBuffer()) });
  assert.deepEqual(loaded, ['models-1']);
  assert.deepEqual(read.sort(), ['models-1/hat/0.glb', 'models-1/hat/1.glb']);
  assert.deepEqual(status.loaded.sort(), ['hat/0', 'hat/1']);
  assert.ok(artAsset('hat', '0').root.getObjectByName('beanie_top'));
});
