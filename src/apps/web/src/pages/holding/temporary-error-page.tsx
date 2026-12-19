/**
 * TemporaryErrorPage: the FR-018f surface for a store that cannot be read
 * or holds no admin accounts. Deliberately detail-free: the reason and the
 * store identity go to the server logs, never to this public response.
 */

export const TemporaryErrorPage = () => (
  <main className="flex min-h-screen flex-col items-center justify-center gap-4 px-4 text-center">
    <h1 className="font-semibold text-2xl text-foreground">
      This site is temporarily unavailable
    </h1>
    <p className="text-muted-foreground">Please try again in a few minutes.</p>
  </main>
);
