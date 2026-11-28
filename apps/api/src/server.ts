import { createServer } from 'node:http';

const port = Number(process.env.PORT ?? 8080);
const host = process.env.HOST ?? '0.0.0.0';

const server = createServer((request, response) => {
  if (request.method === 'GET' && request.url === '/healthz') {
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ status: 'ok', service: 'sketchtalk-api' }));
    return;
  }

  response.writeHead(404, { 'content-type': 'application/problem+json' });
  response.end(
    JSON.stringify({
      title: 'Not found',
      status: 404,
      detail: 'Product API routes will be added in the implementation plan.',
    }),
  );
});

server.listen(port, host, () => {
  console.log(`SketchTalk API scaffold listening on http://127.0.0.1:${port}`);
});
