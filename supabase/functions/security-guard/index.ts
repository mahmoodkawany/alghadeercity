import { securityGuard } from './handler.ts';
Deno.serve(securityGuard((k:string)=>Deno.env.get(k)));
