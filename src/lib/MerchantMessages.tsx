import { Pressable, ScrollView, Text, TextInput, View, SafeAreaView } from './themedNative';
import { Ionicons } from '@expo/vector-icons';
import * as Crypto from 'expo-crypto';
import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import { Alert, KeyboardAvoidingView, Linking, Modal, Platform, StyleSheet } from 'react-native';

import { backend, message } from './backend';
import { merchantResult } from './merchantMobile';
import { usePublicData } from './publicPages';
import { Button, Field, styles } from './ui';

type Channel = 'customer' | 'ops';
type Thread = {
  order_id: string; order_status: string | null; customer_name: string | null;
  agent_name: string | null; rider_name: string | null; accessible_channels: Channel[];
  last_message_at: string | null; last_message_preview: string | null;
  last_message_sender_id: string | null; last_message_sender_name: string | null;
  last_message_channel: Channel | null; unread_count: number;
  customer_unread_count: number; ops_unread_count: number;
};
type Participant = { profile_id: string; full_name: string | null; role: string | null; phone: string | null; is_current_user: boolean };
type ChatMessage = { id: string; sender_id: string; sender_name: string | null; sender_role: string | null; created_at: string; body: string };
const orderNumber = (id: string) => '#' + id.slice(0, 8).toUpperCase();
const channelName = (channel: Channel) => channel === 'customer' ? 'Customer' : 'Order team';
const roleName = (role: string | null) => role ? role[0].toUpperCase() + role.slice(1).replaceAll('_', ' ') : 'Participant';
const person = (thread: Thread) => thread.customer_name || 'Order ' + orderNumber(thread.order_id);
const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map((word) => word[0]?.toUpperCase()).join('');
const time = (value: string) => new Date(value).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const day = (value: string) => new Date(value).toLocaleDateString([], { month: 'short', day: 'numeric' });

export function MerchantMessages({ userId, initialOrder, role = 'merchant' }: { userId: string; initialOrder: string | null; role?: 'merchant' | 'rider' | 'agent' }) {
  const [selected, setSelected] = useState(initialOrder);
  const [query, setQuery] = useState('');
  const [unreadOnly, setUnreadOnly] = useState(false);
  const load = useCallback(async () => {
    const results = await backend().rpc('list_order_chat_threads').eq(role === 'merchant' ? 'merchant_id' : role === 'rider' ? 'rider_id' : 'agent_id', userId);
    return ((merchantResult(results) ?? []) as Thread[]).filter((thread) => thread.accessible_channels?.length)
      .sort((a, b) => (b.last_message_at ?? '').localeCompare(a.last_message_at ?? ''));
  }, [role, userId]);
  const inbox = usePublicData(load, []);
  const refresh = useRef(inbox.retry);
  useEffect(() => { refresh.current = inbox.retry; }, [inbox.retry]);
  useEffect(() => {
    const db = backend();
    const updates = db.channel(role + '-inbox-' + userId).on('postgres_changes', {
      event: '*', schema: 'public', table: 'notifications', filter: 'user_id=eq.' + userId,
    }, () => refresh.current()).subscribe();
    return () => { void db.removeChannel(updates); };
  }, [role, userId]);
  const selectedThread = inbox.data.find((thread) => thread.order_id === selected);
  const unread = inbox.data.filter((thread) => thread.unread_count > 0).length;
  const search = query.trim().toLowerCase().replace(/^#/, '');
  const threads = inbox.data.filter((thread) => (!unreadOnly || thread.unread_count > 0)
    && [thread.order_id, thread.customer_name, thread.agent_name, thread.rider_name, thread.last_message_sender_name, thread.last_message_preview]
      .some((value) => value?.toLowerCase().includes(search)));
  return <>
    <View style={chat.headingRow}>
      <Text style={styles.body}>{unread ? `${unread} unread ${unread === 1 ? 'conversation' : 'conversations'}` : 'Order conversations'}</Text>
      <Pressable style={chat.iconButton} accessibilityRole="button" accessibilityLabel="Refresh inbox" disabled={inbox.loading} onPress={inbox.retry}>
        <Ionicons name="refresh" size={21} color="#853d0e" />
      </Pressable>
    </View>
    <Field accessibilityLabel="Search conversations" placeholder="Search names, orders or messages" value={query}
      onChangeText={setQuery} autoCorrect={false} returnKeyType="search" />
    <View style={chat.segment}>
      {[false, true].map((value) => <Pressable key={String(value)} accessibilityRole="tab"
        accessibilityState={{ selected: unreadOnly === value }} onPress={() => setUnreadOnly(value)}
        style={[chat.segmentButton, unreadOnly === value && chat.segmentSelected]}>
        <Text style={styles.link}>{value ? `Unread${unread ? ' · ' + unread : ''}` : 'All conversations'}</Text>
      </Pressable>)}
    </View>
    {inbox.error ? <Text style={styles.error} accessibilityRole="alert">{inbox.error}</Text> : null}
    {!inbox.error && !threads.length ? <View style={styles.card}><Text style={styles.body}>{inbox.loading ? 'Loading conversations…'
      : search ? 'No conversations match your search.' : unreadOnly ? 'You’re all caught up.'
        : 'Conversations appear here when you receive orders.'}</Text></View> : null}
    {selected && !selectedThread && !inbox.loading && !inbox.error ? <Text style={styles.body}>This order’s conversation is unavailable.</Text> : null}
    {threads.map((thread) => {
      const sender = thread.last_message_sender_id === userId ? 'You' : thread.last_message_sender_name;
      const title = person(thread);
      return <Pressable key={thread.order_id} accessibilityRole="button" onPress={() => setSelected(thread.order_id)}
        style={[chat.thread, thread.unread_count > 0 && chat.unreadThread]}>
        <View style={chat.avatar}><Text style={styles.link}>{initials(title)}</Text></View>
        <View style={chat.grow}>
          <View style={chat.headingRow}>
            <Text numberOfLines={1} style={[styles.label, chat.grow]}>{title}</Text>
            {thread.last_message_at ? <Text style={chat.meta}>{day(thread.last_message_at)}</Text> : null}
          </View>
          <Text style={chat.meta}>Order {orderNumber(thread.order_id)}{thread.last_message_channel ? ' · ' + channelName(thread.last_message_channel) : ''}</Text>
          <Text numberOfLines={2} style={styles.body}>{thread.last_message_preview
            ? (sender ? sender + ': ' : '') + thread.last_message_preview : 'Start a conversation'}</Text>
        </View>
        {thread.unread_count > 0 ? <Text accessibilityLabel={thread.unread_count + ' unread messages'} style={chat.badge}>{thread.unread_count}</Text>
          : <Ionicons name="chevron-forward" size={17} color="#675673" />}
      </Pressable>;
    })}
    {selectedThread ? <MerchantConversation key={selectedThread.order_id} thread={selectedThread} userId={userId}
      close={() => { setSelected(null); inbox.retry(); }} /> : null}
  </>;
}

function MerchantConversation({ thread, userId, close }: { thread: Thread; userId: string; close: () => void }) {
  const preferred = thread.last_message_channel;
  const [channel, setChannel] = useState<Channel>(preferred && thread.accessible_channels.includes(preferred)
    ? preferred : thread.accessible_channels.includes('customer') ? 'customer' : thread.accessible_channels[0]);
  const [drafts, setDrafts] = useState<Partial<Record<Channel, string>>>({});
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [showPeople, setShowPeople] = useState(false);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const pending = useRef<{ id: string; body: string; channel: Channel } | null>(null);
  const lock = useRef(false);
  const followLatest = useRef(true);
  const orderId = thread.order_id;
  const body = drafts[channel] ?? '';
  const load = useCallback(async () => {
    const db = backend();
    const args = { p_order_id: orderId, p_channel: channel };
    const [messages, people] = await Promise.all([
      db.rpc('get_order_chat_messages', args), db.rpc('get_order_chat_participants', args),
    ]);
    const rows = ((merchantResult(messages) ?? []) as ChatMessage[]).sort((a, b) => a.created_at.localeCompare(b.created_at));
    const last = rows.at(-1);
    if (last) await db.rpc('read_order_chat_through_message', { ...args, p_message_id: last.id });
    return { channel, rows, people: (people.data ?? []) as Participant[], peopleError: Boolean(people.error) };
  }, [orderId, channel]);
  const conversation = usePublicData(load, null);
  const refresh = useRef(conversation.retry);
  useEffect(() => { refresh.current = conversation.retry; }, [conversation.retry]);
  useEffect(() => {
    const db = backend();
    const sub = db.channel('merchant-chat-' + orderId).on('postgres_changes', {
      event: 'INSERT', schema: 'public', table: 'order_messages', filter: 'order_id=eq.' + orderId,
    }, () => refresh.current()).subscribe();
    return () => { void db.removeChannel(sub); };
  }, [orderId]);
  const current = conversation.data?.channel === channel ? conversation.data : null;
  const ready = current && !conversation.error && thread.accessible_channels.includes(channel);
  const team = current?.people.filter((entry) => !entry.is_current_user) ?? [];
  const displayName = channel === 'customer' ? thread.customer_name || 'Customer' : 'Order team';
  const replyTo = channel === 'customer' ? thread.customer_name || 'customer' : 'order team';

  async function send() {
    const text = body.trim();
    if (!ready || !text || lock.current) return;
    lock.current = true;
    setSending(true);
    setError('');
    try {
      const db = backend();
      if (!merchantResult(await db.rpc('can_access_order_chat', { p_order_id: orderId, p_channel: channel }))) {
        throw new Error('This conversation is unavailable.');
      }
      if (pending.current?.body !== text || pending.current.channel !== channel) {
        pending.current = { id: Crypto.randomUUID(), body: text, channel };
      }
      merchantResult(await db.from('order_messages').upsert({
        id: pending.current.id, order_id: orderId, channel, sender_id: userId, body: text,
      }, { onConflict: 'id', ignoreDuplicates: true }));
      pending.current = null;
      setDrafts((previous) => ({ ...previous, [channel]: '' }));
      followLatest.current = true;
      conversation.retry();
    } catch (cause) { setError(message(cause)); }
    finally { lock.current = false; setSending(false); }
  }

  return <Modal visible animationType="slide" onRequestClose={() => { if (!sending) close(); }}>
    <SafeAreaView style={chat.screen}>
      <KeyboardAvoidingView style={chat.grow} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <View style={chat.conversationHeader}>
          <Pressable accessibilityRole="button" accessibilityLabel="Back to conversations" onPress={close}
            disabled={sending} style={chat.iconButton}><Ionicons name="arrow-back" size={24} color="#251d40" /></Pressable>
          <View style={chat.grow}><Text accessibilityRole="header" style={styles.label}>{displayName}</Text>
            <Text style={chat.meta}>Order {orderNumber(orderId)}{thread.order_status ? ' · ' + thread.order_status.replaceAll('_', ' ') : ''}</Text></View>
          <Pressable accessibilityRole="button" accessibilityLabel="Conversation participants" accessibilityState={{ expanded: showPeople }}
            onPress={() => setShowPeople(!showPeople)} style={chat.iconButton}><Ionicons name="people-outline" size={23} color="#853d0e" /></Pressable>
        </View>
        {thread.accessible_channels.length > 1 ? <View style={[chat.segment, chat.channelSegment]}>
          {thread.accessible_channels.map((item) => {
            const count = item === 'customer' ? thread.customer_unread_count : thread.ops_unread_count;
            return <Pressable key={item} accessibilityRole="tab" accessibilityState={{ selected: channel === item }}
              disabled={sending} style={[chat.segmentButton, channel === item && chat.segmentSelected]}
              onPress={() => { setChannel(item); setShowPeople(false); setError(''); followLatest.current = true; }}>
              <Text style={styles.link}>{channelName(item)}{item !== channel && count > 0 ? ' · ' + count : ''}</Text>
            </Pressable>;
          })}
        </View> : null}
        {showPeople ? <View style={chat.people}>
          <Text style={styles.label}>People in this chat</Text>
          {team.map((entry) => <View key={entry.profile_id} style={chat.headingRow}>
            <Text style={[styles.body, chat.grow]}>{entry.full_name || roleName(entry.role)}{entry.full_name && entry.role ? ' · ' + roleName(entry.role) : ''}</Text>
            {entry.phone && /^\+?\d{7,15}$/.test(entry.phone) ? <Pressable accessibilityRole="button"
              accessibilityLabel={'Call ' + (entry.full_name || roleName(entry.role))} style={chat.iconButton}
              onPress={() => { void Linking.openURL('tel:' + entry.phone).catch(() => Alert.alert('Could not open the dialer')); }}>
              <Ionicons name="call-outline" size={21} color="#853d0e" />
            </Pressable> : null}
          </View>)}
          {!team.length ? <Text style={styles.body}>{current?.peopleError ? 'Participants couldn’t load.' : 'No other participants listed yet.'}</Text> : null}
        </View> : null}
        <ScrollView ref={scroll} style={chat.timeline} contentContainerStyle={chat.timelineContent} keyboardShouldPersistTaps="handled"
          onScroll={({ nativeEvent: event }) => { followLatest.current = event.contentSize.height - event.layoutMeasurement.height - event.contentOffset.y < 130; }}
          scrollEventThrottle={32}
          onLayout={() => { if (followLatest.current) scroll.current?.scrollToEnd({ animated: false }); }}
          onContentSizeChange={() => { if (followLatest.current) scroll.current?.scrollToEnd({ animated: false }); }}>
          {conversation.error ? <><Text accessibilityRole="alert" style={styles.error}>{conversation.error}</Text>
            <Button title="Retry conversation" secondary action={conversation.retry} /></> : null}
          {!current && !conversation.error ? <Text style={styles.body}>Loading conversation…</Text> : null}
          {current && !current.rows.length ? <Text style={styles.body}>No messages yet. Send a message to start this conversation.</Text> : null}
          {current?.rows.map((entry, index) => {
            const mine = entry.sender_id === userId;
            const previous = current.rows[index - 1];
            const newDay = !previous || new Date(previous.created_at).toDateString() !== new Date(entry.created_at).toDateString();
            return <View key={entry.id} style={chat.messageRow}>
              {newDay ? <Text style={chat.day}>{day(entry.created_at)}</Text> : null}
              <View style={[chat.bubble, mine && chat.mine]}>
                {!mine ? <Text style={styles.link}>{entry.sender_name || roleName(entry.sender_role)}{entry.sender_name && entry.sender_role
                  ? ' · ' + roleName(entry.sender_role) : ''}</Text> : null}
                <Text selectable style={chat.messageText}>{entry.body}</Text>
                <Text style={chat.messageTime}>{time(entry.created_at)}</Text>
              </View>
            </View>;
          })}
        </ScrollView>
        <View style={chat.composer}>
          {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
          <View style={chat.composerRow}>
            <TextInput multiline accessibilityLabel={'Message ' + replyTo} placeholder={'Message ' + replyTo}
              placeholderTextColor="#665d70" maxLength={2000} editable={Boolean(ready) && !sending} style={chat.input}
              value={body} onChangeText={(text) => setDrafts((previous) => ({ ...previous, [channel]: text }))} />
            <Pressable accessibilityRole="button" accessibilityLabel={sending ? 'Sending message' : 'Send message'}
              disabled={!ready || !body.trim() || sending}
              onPress={() => void send()} style={[chat.send, (!ready || !body.trim() || sending) && styles.dim]}>
              <Ionicons name={sending ? 'time-outline' : 'send'} size={22} color="white" />
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  </Modal>;
}

const chat = StyleSheet.create({
  grow: { flex: 1 },
  screen: { flex: 1, backgroundColor: '#fff' },
  headingRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 },
  iconButton: { minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center' },
  segment: { flexDirection: 'row', padding: 4, gap: 4, backgroundColor: '#f3eef7', borderRadius: 14 },
  segmentButton: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 44, padding: 5, borderRadius: 10 },
  segmentSelected: { backgroundColor: '#ffe9d6' },
  thread: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderWidth: 1, borderRadius: 14, borderColor: '#ece5ef' },
  unreadThread: { backgroundColor: '#fff8f1', borderColor: '#f2c8a3' },
  avatar: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', backgroundColor: '#ffead8', borderRadius: 20 },
  meta: { fontSize: 12, color: '#645a70' },
  badge: { minWidth: 24, textAlign: 'center', backgroundColor: '#9c470d', paddingHorizontal: 5, paddingVertical: 4,
    color: 'white', borderRadius: 12, overflow: 'hidden', fontWeight: '800', fontSize: 11 },
  conversationHeader: { paddingHorizontal: 8, paddingVertical: 6, flexDirection: 'row', alignItems: 'center', gap: 8 },
  channelSegment: { marginHorizontal: 14, marginBottom: 8 },
  people: { marginHorizontal: 14, marginBottom: 8, backgroundColor: '#f3eef7', borderRadius: 12, padding: 12, gap: 5 },
  timeline: { backgroundColor: '#f6f3f8', flex: 1 },
  timelineContent: { padding: 14, gap: 9, flexGrow: 1, justifyContent: 'flex-end' },
  messageRow: { gap: 9 },
  day: { alignSelf: 'center', color: '#645a70', fontSize: 12, paddingVertical: 5 },
  bubble: { maxWidth: '88%', alignSelf: 'flex-start', backgroundColor: '#fff', borderRadius: 16, padding: 11, gap: 3 },
  mine: { alignSelf: 'flex-end', backgroundColor: '#ffe9d6' },
  messageText: { fontSize: 16, color: '#271f3c', lineHeight: 22 },
  messageTime: { fontSize: 11, color: '#645a70', alignSelf: 'flex-end' },
  composer: { padding: 10, borderTopWidth: 1, borderColor: '#ece5ef', gap: 6 },
  composerRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  input: { flex: 1, minHeight: 46, maxHeight: 116, paddingHorizontal: 12, paddingVertical: 10,
    borderColor: '#cfc2d3', borderWidth: 1, borderRadius: 16, fontSize: 16, color: '#251d40' },
  send: { width: 46, height: 46, borderRadius: 23, backgroundColor: '#91420e', alignItems: 'center', justifyContent: 'center' },
});
