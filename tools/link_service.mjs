/** The website's link service (api/) on the dev server and the local preview, so that the phone link can be tried here. */
import { MAX_BODY, Rendezvous } from '../api/src/rendezvous.js';

/** @returns {import('vite').Connect.NextHandleFunction} */
export function linkService() {
  const rendezvous = new Rendezvous();
  return (req, res, next) => {
    const url = new URL(req.url ?? '', 'http://local');
    if (url.pathname !== '/api/link') return next();
    let body = '';
    req.setEncoding('utf8');
    req.on('data', chunk => { body += chunk; if (body.length > MAX_BODY) req.destroy(); });
    req.on('end', () => {
      const answer = rendezvous.handle({ method: req.method ?? '', room: url.searchParams.get('room'), side: url.searchParams.get('side'), body });
      res.writeHead(answer.status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(answer.body);
    });
  };
}
