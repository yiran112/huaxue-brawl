// 调试用：美术风格实验专用的 Vite 配置——关掉热更新和文件监听，
// 别的改动写进 src 时不会把正在截图的页面刷新掉。
import base from '../vite.config.js'

export default {
  ...base,
  server: { ...base.server, port: 5181, strictPort: false, hmr: false, watch: { ignored: ['**/*'] } },
}
