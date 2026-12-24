/**
 * Route-side wiring for the intents routing-agnostic pages and views raise
 * (react-routing skill §2): `onNavigate(href)` becomes a client-side
 * navigation and `onSubmit(form)` a client-side form submission, so the
 * document — and module-level state such as the upload queue — survives.
 * `useSubmissionPending()` says whether a form submission is still under
 * way, so a page can disable its submit buttons against a double submit.
 * Only route modules call these; pages and views never import the router.
 */

import { useCallback } from 'react';
import { useNavigate, useNavigation, useSubmit } from 'react-router';
import type { NavigateIntent } from '../views/in-app-link.js';

export type SubmitIntent = (form: HTMLFormElement) => void;

export const useNavigateIntent = (): NavigateIntent => {
  const navigate = useNavigate();
  return useCallback((href: string) => void navigate(href), [navigate]);
};

export const useSubmitIntent = (): SubmitIntent => {
  const submit = useSubmit();
  return useCallback((form: HTMLFormElement) => void submit(form), [submit]);
};

/** True from a submission's start until its action AND the revalidation or
 * redirect after it have finished (the page still shows the old result
 * until then, so a second click there would resubmit the same form). */
export const useSubmissionPending = (): boolean => {
  const navigation = useNavigation();
  return navigation.state !== 'idle' && navigation.formMethod !== undefined;
};
