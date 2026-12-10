import { backend } from './backend';
import { site } from './publicPages';
import { loadRoleRegistrationSettings } from './roleRegistrationSettings';

declare const process: { env: { EXPO_PUBLIC_ROLE_APPLICATION_API?: string } };

export type ApplicationRole = 'merchant' | 'rider' | 'agent';
export type ApplicationFile = { uri: string; name: string; type: string };
type UploadProof = { publicId: string; secureUrl: string; version: number; signature: string };
type UploadTicket = { cloudName: string; apiKey: string; timestamp: number; signature: string; folder: string; publicId: string };

async function request<T>(body: object): Promise<T> {
  const { data, error } = await backend().auth.getSession();
  if (error || !data.session) throw new Error('Sign in again to continue your application.');
  const endpoint = process.env.EXPO_PUBLIC_ROLE_APPLICATION_API || `${site}/api/mobile/role-applications`;
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { Authorization: `Bearer ${data.session.access_token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload) throw new Error(payload?.error || 'Applications are temporarily unavailable. Try again in a moment.');
  return payload as T;
}

export async function uploadApplicationFile(role: ApplicationRole, field: string, file: ApplicationFile): Promise<UploadProof> {
  const ticket = await request<UploadTicket>({ action: 'sign-upload', role, field, fileName: file.name });
  if (!/^[\w-]+$/.test(ticket.cloudName)) throw new Error('The document upload could not start.');
  const body = new FormData();
  body.append('file', file as unknown as Blob);
  body.append('api_key', ticket.apiKey);
  body.append('timestamp', String(ticket.timestamp));
  body.append('signature', ticket.signature);
  body.append('folder', ticket.folder);
  body.append('public_id', ticket.publicId);
  const media = field === 'passport_photo' ? 'image' : 'auto';
  const response = await fetch(`https://api.cloudinary.com/v1_1/${ticket.cloudName}/${media}/upload`, { method: 'POST', body });
  const payload = await response.json();
  if (!response.ok || !payload.public_id || !payload.secure_url || !payload.signature || typeof payload.version !== 'number') {
    throw new Error(`Could not upload ${file.name}.`);
  }
  return { publicId: payload.public_id, secureUrl: payload.secure_url, version: payload.version, signature: payload.signature };
}

export async function submitRoleApplication(role: ApplicationRole, values: Record<string, string>, documents: Record<string, UploadProof>) {
  const settings = await loadRoleRegistrationSettings();
  const client = backend();
  const { data: { user } } = await client.auth.getUser();
  if (!user) throw new Error('Sign in again to continue your application.');
  const [roles, merchant, rider, agent] = await Promise.all([
    client.from('user_roles').select('role').eq('user_id', user.id),
    client.from('merchants').select('status').eq('id', user.id).maybeSingle(),
    client.from('rider_profiles').select('status').eq('id', user.id).maybeSingle(),
    client.from('agent_profiles').select('status').eq('id', user.id).maybeSingle(),
  ]);
  const hasExistingRole = (roles.data ?? []).some((row) => ['merchant', 'rider', 'agent'].includes(row.role))
    || Boolean(merchant.data || rider.data || agent.data);
  const hasTargetApplication = role === 'merchant' ? Boolean(merchant.data) : role === 'rider' ? Boolean(rider.data) : Boolean(agent.data);
  if ((!settings.allowMultipleRoles && hasExistingRole) || hasTargetApplication) {
    throw new Error(!settings.allowMultipleRoles ? 'This account already has an operational role registered.' : 'You have already registered for this role.');
  }
  return request<{ success: true }>({ action: 'submit', role, values, documents });
}
