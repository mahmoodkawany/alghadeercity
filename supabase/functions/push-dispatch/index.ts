import { pushDispatch } from './handler.ts';
Deno.serve(pushDispatch((k: string) => Deno.env.get(k)));
