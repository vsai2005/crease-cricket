import { app } from '@azure/functions';
import { MAX_BODY, Rendezvous } from './rendezvous.js';

const rendezvous = new Rendezvous();

app.http('link', {
  route: 'link',
  methods: ['GET', 'POST', 'DELETE'],
  authLevel: 'anonymous',
  handler: async request => {
    if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY) return { status: 413 };
    const { status, body } = rendezvous.handle({
      method: request.method, room: request.query.get('room'), side: request.query.get('side'),
      body: request.method === 'POST' ? await request.text() : '',
    });
    return { status, body, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } };
  },
});
