/**
 * Per-request CSP nonce (contracts/http.md Headers): the server entry
 * generates it, `entry.server.tsx` provides it around `<ServerRouter>`, and
 * `root.tsx` reads it for `<Scripts>`/`<ScrollRestoration>`. On the client
 * the default empty string is correct — nonces only matter in the served
 * document.
 */

import { createContext, useContext } from 'react';

export const NonceContext = createContext<string>('');

export const useNonce = (): string => useContext(NonceContext);
