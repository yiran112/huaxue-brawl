// 微信小游戏连哪个联机服务器。默认连正式服；WECHAT_API_ORIGIN 换成别的服务器，加 --offline 打不联机的单机包
export const DEFAULT_API_ORIGIN = 'https://game.gxvtds.online';

export function wechatApiOrigin(env = process.env, argv = process.argv) {
  if (argv.includes('--offline')) return '';
  const origin = env.WECHAT_API_ORIGIN || DEFAULT_API_ORIGIN;
  if (!/^https:\/\/[a-z0-9.-]+$/i.test(origin)) {
    throw new Error('WECHAT_API_ORIGIN 需要填写 HTTPS 服务域名，例如 https://snow.example.com');
  }
  return origin;
}
