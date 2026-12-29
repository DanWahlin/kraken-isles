import { decodeStraight, type StraightReply, type StraightRequest } from './straight-alpha';

const reply = (message: StraightReply, transfer: Transferable[] = []) =>
  (self as unknown as { postMessage(m: StraightReply, t: Transferable[]): void }).postMessage(
    message,
    transfer,
  );

self.onmessage = async ({ data }: MessageEvent<StraightRequest>) => {
  try {
    const res = await fetch(data.url);
    if (!res.ok) throw new Error(`${data.url}: ${res.status}`);
    const pixels = await decodeStraight(await res.arrayBuffer(), data.width, data.height);
    reply({ pixels }, [pixels.buffer]);
  } catch (e) {
    reply({ error: String(e) });
  }
};
