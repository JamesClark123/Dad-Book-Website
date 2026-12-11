/**
 * AdminPlaceholderView (T052; FR-011c): the "not set" marker a signed-in
 * admin sees on public pages for missing content. NEVER shown to visitors —
 * callers render it only when the request was admin-rendered.
 */

export const AdminPlaceholderView = ({ label }: { readonly label: string }) => (
  <p className="rounded border border-border border-dashed px-3 py-2 text-muted-foreground text-sm italic">
    {label} not set — add it in the admin panel.
  </p>
);
