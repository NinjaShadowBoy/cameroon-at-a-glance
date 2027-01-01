// Serves the finished build (.output/public) on this machine only: bun run preview [port]
import { join, normalize } from 'node:path'
const root = join(import.meta.dir, '.output/public'), port = Number(process.argv[2] ?? 3000)
Bun.serve({
  port, hostname: '127.0.0.1',
  async fetch(req) {
    let path: string
    try { path = normalize(decodeURIComponent(new URL(req.url).pathname)) } catch { return new Response('Bad request', { status: 400 }) }
    for (const p of [path, join(path, 'index.html')]) {
      const full = join(root, p), file = Bun.file(full)
      if (full.startsWith(root + '/') && await file.exists()) {
        return new Response(file, { headers: { 'cache-control': path.startsWith('/_nuxt/') ? 'public, max-age=31536000, immutable' : 'no-cache' } })
      }
    }
    return new Response(Bun.file(join(root, '404.html')), { status: 404 })
  }
})
console.log(`http://localhost:${port}`)
