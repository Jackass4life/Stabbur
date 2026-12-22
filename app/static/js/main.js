// Indgang: indlæs kun de moduler serveren har slået til, lad dem registrere sig, og start.
import { createApp } from './core/app.js';

const app = createApp();
window.__bk = app;

const modules = (await fetch('/api/modules').then((r) => r.json()).catch(() => [])).filter((m) => m.frontend);
// Hent alle modulfiler parallelt, men registrér dem i serverens rækkefølge (afhængigheder først)
const loaded = await Promise.all(modules.map((m) => import(`./modules/${m.frontend}.js`).catch((e) => {
  console.error(`Modulet ${m.name} kunne ikke indlæses`, e);
  return null;
})));
loaded.forEach((mod) => mod?.default(app));
await app.emit('ready');
await app.boot?.();
