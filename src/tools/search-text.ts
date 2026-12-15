import { open } from 'node:fs/promises';

const CHUNK_BYTES = 64 * 1024;

/** Probe binary content before decoding a potentially enormous package.
 * The probe is an I/O chunk, not a text-file size limit: text is read in full
 * from the same open descriptor without re-opening small/medium files. */
export async function readSearchText(file: string, signal?: AbortSignal): Promise<string | undefined> {
  signal?.throwIfAborted();
  const handle = await open(file, 'r');
  try {
    const probe = Buffer.allocUnsafe(4096);
    const { bytesRead } = await handle.read(probe, 0, probe.length, 0);
    const head = probe.subarray(0, bytesRead);
    if (head.includes(0)) return undefined;
    signal?.throwIfAborted();
    if (bytesRead === 0) return '';
    const { size } = await handle.stat();
    if (size <= bytesRead) return head.toString('utf8');
    const chunks: Buffer[] = [Buffer.from(head)];
    let offset = bytesRead;
    while (offset < size) {
      signal?.throwIfAborted();
      const toRead = Math.min(CHUNK_BYTES, size - offset);
      const buf = Buffer.allocUnsafe(toRead);
      const { bytesRead: readNow } = await handle.read(buf, 0, toRead, offset);
      if (readNow <= 0) break;
      const view = buf.subarray(0, readNow);
      if (view.includes(0)) return undefined;
      chunks.push(Buffer.from(view));
      offset += readNow;
    }
    return Buffer.concat(chunks).toString('utf8');
  } finally {
    await handle.close();
  }
}
