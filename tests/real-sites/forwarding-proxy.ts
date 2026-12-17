/**
 * Mandataire qui laisse passer les connexions et les note, pour les essais sur des sites réels :
 * chaque tunnel ouvert par Chrome (hôte, port, heure) est journalisé. Si un mandataire amont est
 * donné (variable HTTPS_PROXY), les tunnels passent par lui ; sinon ils vont directement au site.
 * Le chiffrement reste de bout en bout entre Chrome et le site (ou le mandataire amont).
 */
import { createServer, type IncomingMessage } from 'node:http';
import { connect, type AddressInfo, type Socket } from 'node:net';

export interface TunnelEntry {
  at: number;
  target: string;
}

export interface ForwardingProxy {
  port: number;
  log: TunnelEntry[];
  close(): Promise<void>;
}

function splitTarget(target: string): { host: string; port: number } {
  const separator = target.lastIndexOf(':');
  return { host: target.slice(0, separator), port: Number(target.slice(separator + 1)) };
}

/** Ouvre le tunnel vers `target`, directement ou par le mandataire amont. */
function openTunnel(target: string, upstream: URL | null, onReady: (socket: Socket) => void) {
  if (!upstream) {
    const { host, port } = splitTarget(target);
    const socket = connect(port, host, () => {
      onReady(socket);
    });
    return socket;
  }
  const socket = connect(Number(upstream.port), upstream.hostname, () => {
    socket.write(`CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\n\r\n`);
  });
  let buffer = Buffer.alloc(0);
  const onData = (chunk: Buffer) => {
    buffer = Buffer.concat([buffer, chunk]);
    const end = buffer.indexOf('\r\n\r\n');
    if (end === -1) return;
    socket.off('data', onData);
    const status = buffer.subarray(0, end).toString('latin1').split(' ')[1];
    if (status !== '200') {
      socket.destroy();
      return;
    }
    const rest = buffer.subarray(end + 4);
    if (rest.length > 0) socket.unshift(rest);
    onReady(socket);
  };
  socket.on('data', onData);
  return socket;
}

export async function startForwardingProxy(upstreamUrl?: string): Promise<ForwardingProxy> {
  const upstream = upstreamUrl ? new URL(upstreamUrl) : null;
  const log: TunnelEntry[] = [];
  const sockets = new Set<Socket>();
  // Seuls les tunnels (HTTPS) sont relayés ; une requête HTTP en clair est refusée et notée.
  const server = createServer((req, res) => {
    log.push({ at: Date.now(), target: `${req.method ?? '?'} ${req.url ?? ''}` });
    res.statusCode = 403;
    res.end();
  });
  server.on('connect', (req: IncomingMessage, client: Socket, head: Buffer) => {
    const target = req.url ?? '';
    log.push({ at: Date.now(), target });
    const remote = openTunnel(target, upstream, (socket) => {
      client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head.length > 0) socket.write(head);
      socket.pipe(client);
      client.pipe(socket);
    });
    sockets.add(remote);
    remote.on('close', () => {
      sockets.delete(remote);
      client.destroy();
    });
    remote.on('error', () => client.destroy());
    client.on('error', () => remote.destroy());
    client.on('close', () => remote.destroy());
  });
  server.on('connection', (socket: Socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  const port = await new Promise<number>((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve((server.address() as AddressInfo).port);
    });
  });
  return {
    port,
    log,
    close: () => {
      for (const socket of sockets) socket.destroy();
      return new Promise((resolve) => {
        server.close(() => {
          resolve();
        });
      });
    },
  };
}
