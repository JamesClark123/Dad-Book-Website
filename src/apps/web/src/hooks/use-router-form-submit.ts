/**
 * useRouterFormSubmit: an `onSubmit` handler for a page's plain
 * `<form method="post">` that sends it through React Router (a navigation
 * submission) instead of a full-page POST. The route's action data and
 * revalidation work as for `<Form>`, a `clientAction` (e.g.
 * `withSessionEnded`) sees the result, and the page stays mounted, so typed
 * values survive a refusal. Before hydration the form still posts natively.
 * Pages stay routing-agnostic: they receive this as a plain callback.
 */

import type { FormEvent } from 'react';
import { useCallback } from 'react';
import { type SubmitFunction, useSubmit } from 'react-router';

export type FormSubmitHandler = (event: FormEvent<HTMLFormElement>) => void;

const submitThroughRouter = (
  submit: SubmitFunction,
  event: FormEvent<HTMLFormElement>,
): void => {
  event.preventDefault();
  void submit(event.currentTarget);
};

export const useRouterFormSubmit = (): FormSubmitHandler => {
  const submit = useSubmit();
  return useCallback(
    (event: FormEvent<HTMLFormElement>) => submitThroughRouter(submit, event),
    [submit],
  );
};
