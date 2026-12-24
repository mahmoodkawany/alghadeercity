import { guardAdmin } from './handler.ts';
Deno.serve(guardAdmin((k: string) => Deno.env.get(k)));
