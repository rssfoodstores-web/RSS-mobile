import { Text, View } from './themedNative';
import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import { useEffect, useRef, useState } from 'react';
import { Platform, type KeyboardTypeOptions } from 'react-native';
import { backend, message } from './backend';
import { LoadingAnimation } from './LoadingAnimation';
import { submitRoleApplication, uploadApplicationFile, type ApplicationFile, type ApplicationRole } from './roleApplications';
import { Button, Field, styles } from './ui';

type Input = readonly [name: string, label: string, keyboard?: KeyboardTypeOptions];
type Document = readonly [name: string, label: string, optional?: boolean];
type Section = { title: string; inputs?: readonly Input[]; documents?: readonly Document[] };

const merchantContact: Section = { title: 'Store and contact details', inputs: [
  ['store_name', 'Store name'], ['business_email', 'Business email', 'email-address'],
  ['owner_name', 'Contact person'], ['owner_email', 'Contact email', 'email-address'],
  ['business_phone', 'Business phone', 'phone-pad'], ['business_address', 'Business address'],
] };
const merchantPremises: Document[] = [['kitchen_photo', 'Kitchen or premises photo'], ['food_handler_certificate', 'Food handler certificate', true]];
const merchantIndividual: Section[] = [merchantContact,
  { title: 'Next of kin', inputs: [['next_of_kin_name', 'Full name'], ['next_of_kin_phone', 'Phone number', 'phone-pad']] },
  { title: 'Documents', documents: [['valid_id', 'Government ID'], ['utility_bill', 'Proof of address'], ...merchantPremises] },
];
const merchantBusiness: Section[] = [merchantContact,
  { title: 'Business registration', inputs: [['incorporation_date', 'Date of incorporation (YYYY-MM-DD)'], ['rc_number', 'RC number'], ['tin', 'Tax identification number']] },
  { title: 'Documents', documents: [['cac_certificate', 'Certificate of incorporation'], ['cac_form_1_1', 'Form CAC 1.1'], ['director_id', 'Director’s government ID'], ...merchantPremises] },
];
const riderSections: Section[] = [
  { title: 'Personal details', inputs: [['full_name', 'Full name'], ['phone', 'Phone number', 'phone-pad'], ['address', 'Residential address']] },
  { title: 'Identity check', documents: [['passport_photo', 'Live face check'], ['id_card_front', 'Government ID front'], ['id_card_back', 'Government ID back', true]] },
  { title: 'Vehicle documents', documents: [['bike_license', 'Vehicle licence'], ['bike_insurance', 'Insurance certificate'], ['bike_roadworthiness', 'Roadworthiness certificate']] },
  { title: 'Guarantor', inputs: [['guarantor_name', 'Guarantor name'], ['guarantor_phone', 'Guarantor phone', 'phone-pad']],
    documents: [['guarantor_form', 'Signed guarantor form'], ['guarantor_id', 'Guarantor ID']] },
];
const agentSections: Section[] = [
  { title: 'Personal details', inputs: [['fullName', 'Full legal name'], ['phone', 'Phone number', 'phone-pad'], ['address', 'Residential address']],
    documents: [['id_card', 'Government ID']] },
  { title: 'Bank details', inputs: [['bankName', 'Bank name'], ['accountNumber', '10-digit account number', 'number-pad'], ['accountName', 'Account holder name']] },
  ...[1, 2].map((number): Section => ({ title: `Guarantor ${number}`, inputs: [
    [`guarantor${number}Name`, 'Full name'], [`guarantor${number}Phone`, 'Phone number', 'phone-pad'], [`guarantor${number}Address`, 'Address'],
  ] })),
];

function removeFile(file: ApplicationFile | undefined) {
  if (!file?.uri.startsWith('file:') || !file.uri.startsWith(`${Paths.cache.uri.replace(/\/$/, '')}/`)) return;
  try { new File(file.uri).delete(); } catch {}
}

export function RoleApplicationForm({ role, email, name, phone, onSubmit, onBack }: {
  role: ApplicationRole; email: string; name: string; phone: string; onSubmit: () => void; onBack: () => void;
}) {
  const [values, setValues] = useState<Record<string, string>>({
    merchant_type: 'individual', owner_name: name, owner_email: email, business_phone: phone, full_name: name, fullName: name, phone,
  });
  const files = useRef<Record<string, ApplicationFile>>({});
  const proofs = useRef<Record<string, Awaited<ReturnType<typeof uploadApplicationFile>>>>({});
  const [documents, setDocuments] = useState<Record<string, ApplicationFile>>({});
  const [Camera, setCamera] = useState<typeof import('./RiderFaceCapture').RiderFaceCapture | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const task = useRef(false);
  const mounted = useRef(false);
  const sections = role === 'rider' ? riderSections : role === 'agent' ? agentSections
    : values.merchant_type === 'business' ? merchantBusiness : merchantIndividual;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      Object.values(files.current).forEach(removeFile);
    };
  }, []);

  function setFile(field: string, file: ApplicationFile) {
    if (!mounted.current) { removeFile(file); return; }
    removeFile(files.current[field]);
    delete proofs.current[field];
    files.current = { ...files.current, [field]: file };
    setDocuments(files.current);
    setError('');
  }

  async function openCamera() {
    if (task.current) return;
    if (Platform.OS === 'web') {
      setError('Open the RSS Foods phone app to complete the face check.');
      return;
    }
    task.current = true;
    setError('');
    try {
      const { RiderFaceCapture } = await import('./RiderFaceCapture');
      if (mounted.current) setCamera(() => RiderFaceCapture);
    } catch {
      if (mounted.current) setError('Update RSS Foods to use the rider face check.');
    } finally {
      task.current = false;
    }
  }

  async function pick(field: string) {
    if (task.current) return;
    task.current = true;
    setBusy('Opening files…');
    setError('');
    try {
      const result = await DocumentPicker.getDocumentAsync({ type: ['application/pdf', 'image/jpeg', 'image/png'], copyToCacheDirectory: true });
      if (result.canceled) return;
      const asset = result.assets[0];
      const extension = /\.(pdf|jpe?g|png)$/i.exec(asset.name)?.[1].toLowerCase();
      const type = extension === 'pdf' ? 'application/pdf' : extension === 'png' ? 'image/png' : 'image/jpeg';
      const file = { uri: asset.uri, name: asset.name, type };
      if (!extension || (asset.size ?? 0) > 10 * 1024 * 1024) {
        removeFile(file);
        throw new Error('Choose a PDF, JPG, or PNG no larger than 10 MB.');
      }
      setFile(field, file);
    } catch (error) {
      if (mounted.current) setError(message(error));
    } finally {
      task.current = false;
      if (mounted.current) setBusy('');
    }
  }

  async function submit() {
    if (task.current) return;
    const fields = sections.flatMap((section) => section.inputs ?? []);
    const requiredFiles = sections.flatMap((section) => section.documents ?? []);
    const missing = fields.find(([name]) => !values[name]?.trim());
    if (missing) { setError(`Enter ${missing[1].toLowerCase()}.`); return; }
    const invalidEmail = fields.find(([name, , type]) => type === 'email-address' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values[name].trim()));
    if (invalidEmail) { setError(`Enter a valid ${invalidEmail[1].toLowerCase()}.`); return; }
    if (role === 'agent' && !/^\d{10}$/.test(values.accountNumber.trim())) { setError('Enter a 10-digit account number.'); return; }
    const missingFile = requiredFiles.find(([field, , optional]) => !optional && !documents[field]);
    if (missingFile) { setError(`Complete or attach: ${missingFile[1]}.`); return; }
    setError('');
    task.current = true;
    try {
      const uploads: typeof proofs.current = {};
      for (const [field, label] of requiredFiles) {
        const file = files.current[field];
        if (!file) continue;
        setBusy(`Uploading ${label.toLowerCase()}…`);
        proofs.current[field] ??= await uploadApplicationFile(role, field, file);
        uploads[field] = proofs.current[field];
        if (!mounted.current) return;
      }
      setBusy('Submitting application…');
      const result = await submitRoleApplication(role, values, uploads);
      if (result.success && mounted.current) {
        onSubmit();
        void backend().auth.refreshSession();
      }
    } catch (error) {
      if (mounted.current) setError(message(error));
    } finally {
      task.current = false;
      if (mounted.current) setBusy('');
    }
  }

  return <>
    {role === 'merchant' ? <View style={styles.card}>
      <Text style={styles.label}>Store type</Text>
      <View style={styles.row}>
        {(['individual', 'business'] as const).map((type) => <Button key={type}
          title={type === 'individual' ? 'Individual store' : 'Registered business'} secondary={values.merchant_type !== type}
          disabled={!!busy} action={() => { setError(''); setValues((current) => ({ ...current, merchant_type: type })); }} />)}
      </View>
    </View> : null}
    {sections.map((section) => <View key={section.title} style={styles.card}>
      <Text style={styles.label}>{section.title}</Text>
      {section.inputs?.map(([field, label, keyboard]) => <View key={field} style={{ gap: 5 }}>
        <Text style={styles.body}>{label}</Text>
        <Field accessibilityLabel={label} keyboardType={keyboard} maxLength={field === 'accountNumber' ? 10 : 500}
          editable={!busy} value={values[field] ?? ''} autoCapitalize={keyboard === 'email-address' ? 'none' : 'sentences'}
          onChangeText={(value) => setValues((current) => ({ ...current, [field]: value }))} />
      </View>)}
      {section.documents?.map(([field, label, optional]) => <View key={field} style={{ gap: 5 }}>
        <Text style={styles.body}>{label}{optional ? ' (optional)' : ''}</Text>
        {documents[field] ? <Text style={styles.body}>{field === 'passport_photo' ? 'Live photo captured' : documents[field].name}</Text> : null}
        <Button title={field === 'passport_photo' ? documents[field] ? 'Repeat face check' : 'Verify face'
          : documents[field] ? `Replace ${label.toLowerCase()}` : `Attach ${label.toLowerCase()}`}
          secondary disabled={!!busy} action={() => field === 'passport_photo' ? void openCamera() : void pick(field)} />
      </View>)}
    </View>)}
    {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
    {busy ? <LoadingAnimation label={busy} variant="account" size={58} /> : null}
    <Button title={busy || 'Submit application'} disabled={!!busy} action={() => void submit()} />
    <Button title="Back to roles" secondary disabled={!!busy} action={onBack} />
    {Camera ? <Camera onClose={() => setCamera(null)}
      onCapture={(file) => { setFile('passport_photo', file); setCamera(null); }} /> : null}
  </>;
}
