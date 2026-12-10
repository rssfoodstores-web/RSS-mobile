import { backend } from './backend';

export const ROLE_REGISTRATION_SETTINGS_KEY = 'role_registration_settings';

export type RoleRegistrationSettings = { allowMultipleRoles: boolean };

export function normalizeRoleRegistrationSettings(value: unknown): RoleRegistrationSettings {
  const raw = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  return { allowMultipleRoles: raw.allow_multiple_roles !== false };
}

export async function loadRoleRegistrationSettings(): Promise<RoleRegistrationSettings> {
  const { data, error } = await backend().from('app_settings').select('value').eq('key', ROLE_REGISTRATION_SETTINGS_KEY).maybeSingle();
  if (error) throw error;
  return normalizeRoleRegistrationSettings(data?.value);
}
