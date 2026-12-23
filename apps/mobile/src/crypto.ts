import * as Crypto from 'expo-crypto';
// محرك Hermes على الهاتف بلا crypto، ومعرّفات منع التكرار تعتمد عليه. يُستورد أولاً في app/_layout.tsx.
if (!globalThis.crypto?.getRandomValues) Object.defineProperty(globalThis, 'crypto', { configurable: true, value: { ...globalThis.crypto, getRandomValues: Crypto.getRandomValues, randomUUID: Crypto.randomUUID } });
