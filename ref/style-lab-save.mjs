// 调试用：接收 style-lab 发来的画布截图（dataURL），存成 PNG。
// 用法：node ref/style-lab-save.mjs <输出目录>
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const out = path.resolve(process.argv[2] || 'style-shots');
fs.mkdirSync(out, { recursive: true });
http
  .createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Headers', '*');
      res.end();
      return;
    }
    const u = new URL(req.url, 'http://x');
    const name = (u.searchParams.get('name') || 'shot').replace(/[^\w一-龥\-]/g, '_');
    let body = '';
    req.setEncoding('utf8');
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const b64 = body.replace(/^data:image\/\w+;base64,/, '');
      const buf = Buffer.from(b64, 'base64');
      // 文件被别的程序占着（比如正在看图）时换个名字存，别让服务挂掉
      for (const file of [name, name + '-' + Date.now()]) {
        try {
          fs.writeFileSync(path.join(out, file + '.png'), buf);
          res.end('ok ' + file);
          return;
        } catch (e) {
          console.error('write failed', file, e.code);
        }
      }
      res.statusCode = 500;
      res.end('fail ' + name);
    });
  })
  .listen(5197, () => console.log('style-lab save server on 5197 ->', out));
