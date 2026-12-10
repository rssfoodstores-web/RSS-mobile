import { backend } from './backend';

export type CustomerProfile = {
  full_name: string | null;
  company_name: string | null;
  phone: string | null;
  avatar_url: string | null;
};

export async function getCustomerProfile(userId: string): Promise<CustomerProfile | null> {
  const { data, error } = await backend().from('profiles')
    .select('full_name,company_name,phone,avatar_url').eq('id', userId).maybeSingle();
  if (error) throw error;
  return data;
}

export async function saveCustomerProfile(userId: string, fields: Omit<CustomerProfile, 'avatar_url'>) {
  const client = backend();
  const { data, error } = await client.from('profiles')
    .update({ ...fields, updated_at: new Date().toISOString() })
    .eq('id', userId).select('id').maybeSingle();
  if (error) throw error;
  if (!data) throw new Error('Your profile could not be found. Please sign in again.');
  try {
    const { error: metadataError } = await client.auth.updateUser({ data: { full_name: fields.full_name } });
    return !metadataError;
  } catch {
    return false;
  }
}
