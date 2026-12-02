import type { Status } from './app';

export type OpenRouterKeyCard = 'organization' | 'global' | null;

/**
 * Which OpenRouter key card the Settings page shows.
 * - A bring-your-own-key organization always manages its own key.
 * - Self-hosted installs set the instance-wide (global) key here; it is also the first-run screen.
 * - On the hosted app (app.mentionmoth.com) the global key is not managed from Settings.
 */
export function openRouterKeyCard(status: Pick<Status, 'free_quota' | 'hosted'> | null | undefined): OpenRouterKeyCard {
  if (status?.free_quota) return 'organization';
  return status?.hosted ? null : 'global';
}
