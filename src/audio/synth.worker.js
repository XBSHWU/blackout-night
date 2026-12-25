// Computes the sounds in the background, so that the page does not freeze for a second.
import { corridorEcho, createBank } from './synth.js';

const data = { bank: createBank(), echo: corridorEcho() };
const buffers = [...Object.values(data.bank).flat(), data.echo].flatMap(({ channels }) => channels.map((c) => c.buffer));
postMessage(data, buffers);
