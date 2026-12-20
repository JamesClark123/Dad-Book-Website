/**
 * AdminDashboardPage: launch state + the FR-011d content checklist.
 * - Launching is disabled until every checklist item is set (the server
 *   re-checks inside the transaction either way).
 * - Taking a launched site offline opens a confirmation dialog that warns
 *   it is meant for short takedowns and requires typing the exact phrase,
 *   which the SERVER verifies (FR-011c; research R14).
 * - Posts plain document forms to `/admin/launch`; refusal codes arrive as
 *   props and render fixed messages, never free text.
 */

import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogCancel,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
  Button,
  Input,
  Label,
  buttonVariants,
} from '@tms/components-react';
import type { LaunchFieldStatus } from '@tms/domain';

export type LaunchErrorCode = 'gate' | 'phrase' | null;

export interface AdminDashboardPageProps {
  readonly launched: boolean;
  readonly launchedOnce: boolean;
  readonly checklist: readonly LaunchFieldStatus[];
  readonly launchError: LaunchErrorCode;
}

const LAUNCH_ERROR_MESSAGES: Record<Exclude<LaunchErrorCode, null>, string> = {
  gate: 'The site can’t launch yet — complete the checklist below first.',
  phrase:
    'The confirmation phrase didn’t match, so nothing changed. Type “take the site offline” exactly.',
};

const TakeOfflineDialog = () => (
  <AlertDialog>
    <AlertDialogTrigger asChild>
      <Button variant="destructive">Take the site offline</Button>
    </AlertDialogTrigger>
    <AlertDialogContent>
      <form method="post" action="/admin/launch" className="flex flex-col gap-4">
        <AlertDialogHeader>
          <AlertDialogTitle>Take the site offline?</AlertDialogTitle>
          <AlertDialogDescription>
            This is meant for short takedowns. Search engines treat the resulting
            “temporarily unavailable” response as temporary for only a day or two —
            keeping the site off longer can drop it from search results. Type{' '}
            <strong>take the site offline</strong> to confirm.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <input type="hidden" name="launched" value="false" />
        <div className="flex flex-col gap-2">
          <Label htmlFor="confirm-phrase">Confirmation phrase</Label>
          <Input id="confirm-phrase" name="confirm_phrase" autoComplete="off" />
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel type="button">Cancel</AlertDialogCancel>
          <Button type="submit" className={buttonVariants({ variant: 'destructive' })}>
            Take the site offline
          </Button>
        </AlertDialogFooter>
      </form>
    </AlertDialogContent>
  </AlertDialog>
);

export const AdminDashboardPage = ({
  launched,
  launchedOnce,
  checklist,
  launchError,
}: AdminDashboardPageProps) => {
  const ready = checklist.every((item) => item.set);
  return (
    <div className="flex flex-col gap-8">
      <section aria-label="Launch" className="flex flex-col gap-4">
        <h1 className="font-semibold text-2xl text-foreground">Dashboard</h1>
        {launchError !== null && (
          <p role="alert" className="text-destructive text-sm">
            {LAUNCH_ERROR_MESSAGES[launchError]}
          </p>
        )}
        <p className="text-muted-foreground text-sm">
          {launched
            ? 'The site is live.'
            : launchedOnce
              ? 'The site is OFF after a launch: visitors see “temporarily unavailable”.'
              : 'The site has not launched: visitors see the coming-soon page.'}
        </p>
        {launched ? (
          <div>
            <TakeOfflineDialog />
          </div>
        ) : (
          <form method="post" action="/admin/launch">
            <input type="hidden" name="launched" value="true" />
            <Button type="submit" disabled={!ready}>
              {launchedOnce ? 'Put the site back online' : 'Launch the site'}
            </Button>
          </form>
        )}
      </section>
      <section aria-label="Content checklist" className="flex flex-col gap-3">
        <h2 className="font-semibold text-foreground text-lg">
          Launch content checklist
        </h2>
        <ul className="flex flex-col gap-1">
          {checklist.map((item) => (
            <li key={item.field} className="flex items-center gap-2 text-sm">
              <span aria-hidden="true">{item.set ? '✓' : '○'}</span>
              <span className={item.set ? 'text-foreground' : 'text-muted-foreground'}>
                {item.label}
                {item.set ? '' : ' — not set'}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
};
