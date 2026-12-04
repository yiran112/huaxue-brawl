import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_API_ORIGIN, wechatApiOrigin } from '../scripts/wechat-origin.js';

test('微信构建：默认打联机包，连正式服', () => {
  assert.equal(wechatApiOrigin({}, []), DEFAULT_API_ORIGIN);
  assert.match(DEFAULT_API_ORIGIN, /^https:\/\//);
});

test('微信构建：WECHAT_API_ORIGIN 换服务器，--offline 打单机包', () => {
  assert.equal(wechatApiOrigin({ WECHAT_API_ORIGIN: 'https://snow.example.com' }, []), 'https://snow.example.com');
  assert.equal(wechatApiOrigin({ WECHAT_API_ORIGIN: 'https://snow.example.com' }, ['--offline']), '');
  assert.throws(() => wechatApiOrigin({ WECHAT_API_ORIGIN: 'http://snow.example.com' }, []), /HTTPS/);
});
