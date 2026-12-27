import { EventEmitter } from "node:events";

const g = globalThis as unknown as { __krikbus?: EventEmitter };

export const bus = g.__krikbus ?? (g.__krikbus = new EventEmitter());
bus.setMaxListeners(0);
