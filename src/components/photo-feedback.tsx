import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import {
  COMMENT_MAX,
  PhotoFeedback,
  Reaction,
  REACTIONS,
} from '@/lib/feedback';
import { palette } from '@/lib/theme';

type Props = {
  feedback: PhotoFeedback;
  username: string;
  onReact: (emoji: Reaction | null) => void;
  onComment: (text: string) => Promise<boolean>;
  onDeleteComment: (id: string) => void;
};

function timeAgo(iso: string): string {
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 1) return 'now';
  if (mins < 60) return `${mins}m`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h`;
  return `${Math.round(hours / 24)}d`;
}

// Панель под фото в просмотрщике: реакции участников и комментарии.
export function PhotoFeedbackPanel({
  feedback,
  username,
  onReact,
  onComment,
  onDeleteComment,
}: Props) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);

  const mine = feedback.reactions[username];
  const counts = new Map<Reaction, string[]>();
  for (const [user, emoji] of Object.entries(feedback.reactions)) {
    counts.set(emoji, [...(counts.get(emoji) ?? []), user]);
  }
  const commentCount = feedback.comments.length;

  async function send() {
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    const ok = await onComment(body);
    setSending(false);
    if (ok) setText('');
    else Alert.alert('Could not post comment', 'Check your connection and try again.');
  }

  function confirmDelete(id: string) {
    Alert.alert('Delete comment?', undefined, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => onDeleteComment(id) },
    ]);
  }

  return (
    <View style={styles.panel}>
      <View style={styles.reactionsRow}>
        {REACTIONS.map((emoji) => {
          const who = counts.get(emoji) ?? [];
          const selected = mine === emoji;
          return (
            <Pressable
              key={emoji}
              onPress={() => onReact(selected ? null : emoji)}
              style={({ pressed }) => [
                styles.reaction,
                selected && styles.reactionSelected,
                pressed && { opacity: 0.7 },
              ]}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              accessibilityLabel={`${emoji} reaction, ${who.length}`}
            >
              <Text style={styles.reactionEmoji}>{emoji}</Text>
              {who.length > 0 && <Text style={styles.reactionCount}>{who.length}</Text>}
            </Pressable>
          );
        })}
        <Pressable
          onPress={() => setOpen((v) => !v)}
          style={({ pressed }) => [
            styles.reaction,
            open && styles.reactionSelected,
            pressed && { opacity: 0.7 },
          ]}
          accessibilityRole="button"
          accessibilityLabel={`Comments, ${commentCount}`}
        >
          <Ionicons name="chatbubble-outline" size={18} color="#fff" />
          {commentCount > 0 && <Text style={styles.reactionCount}>{commentCount}</Text>}
        </Pressable>
      </View>

      {counts.size > 0 && (
        <Text style={styles.reactedBy} numberOfLines={2}>
          {Object.entries(feedback.reactions)
            .map(([user, emoji]) => `${emoji} ${user}`)
            .join('   ')}
        </Text>
      )}

      {open && (
        <View style={styles.comments}>
          <ScrollView
            style={styles.commentsList}
            contentContainerStyle={{ gap: 10 }}
            keyboardShouldPersistTaps="handled"
          >
            {commentCount === 0 && (
              <Text style={styles.noComments}>No comments yet. Be the first!</Text>
            )}
            {feedback.comments.map((c) => (
              <Pressable
                key={c.id}
                onLongPress={c.author === username ? () => confirmDelete(c.id) : undefined}
                style={styles.comment}
              >
                <Text style={styles.commentText}>
                  <Text style={styles.commentAuthor}>{c.author} </Text>
                  {c.body}
                </Text>
                <Text style={styles.commentTime}>{timeAgo(c.createdAt)}</Text>
              </Pressable>
            ))}
          </ScrollView>

          <View style={styles.inputRow}>
            <TextInput
              value={text}
              onChangeText={setText}
              placeholder="Add a comment…"
              placeholderTextColor="rgba(255,255,255,0.5)"
              style={styles.input}
              maxLength={COMMENT_MAX}
              multiline
              editable={!sending}
            />
            <Pressable
              onPress={send}
              disabled={!text.trim() || sending}
              style={({ pressed }) => [
                styles.sendButton,
                (!text.trim() || sending) && { opacity: 0.4 },
                pressed && { opacity: 0.7 },
              ]}
              accessibilityRole="button"
              accessibilityLabel="Post comment"
            >
              {sending ? (
                <ActivityIndicator color="#fff" size="small" />
              ) : (
                <Ionicons name="arrow-up" size={18} color="#fff" />
              )}
            </Pressable>
          </View>
          {text.length > 0 && (
            <Text style={styles.counter}>
              {text.length}/{COMMENT_MAX}
            </Text>
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    marginTop: 12,
  },
  reactionsRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  reaction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minWidth: 44,
    height: 38,
    justifyContent: 'center',
    paddingHorizontal: 10,
    borderRadius: 19,
    backgroundColor: 'rgba(255,255,255,0.12)',
    borderWidth: 1.5,
    borderColor: 'transparent',
  },
  reactionSelected: {
    backgroundColor: 'rgba(255,255,255,0.22)',
    borderColor: palette.ochre300,
  },
  reactionEmoji: {
    fontSize: 18,
  },
  reactionCount: {
    fontSize: 13,
    fontWeight: '600',
    color: '#fff',
  },
  reactedBy: {
    marginTop: 8,
    textAlign: 'center',
    fontSize: 12,
    color: 'rgba(255,255,255,0.6)',
  },
  comments: {
    marginTop: 12,
  },
  commentsList: {
    maxHeight: 180,
  },
  noComments: {
    fontSize: 14,
    color: 'rgba(255,255,255,0.6)',
    textAlign: 'center',
    paddingVertical: 6,
  },
  comment: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  commentText: {
    flex: 1,
    fontSize: 14,
    lineHeight: 19,
    color: '#fff',
  },
  commentAuthor: {
    fontWeight: '700',
  },
  commentTime: {
    fontSize: 12,
    color: 'rgba(255,255,255,0.5)',
    marginTop: 1,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    marginTop: 12,
  },
  input: {
    flex: 1,
    minHeight: 40,
    maxHeight: 100,
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 10,
    fontSize: 15,
    color: '#fff',
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  sendButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: palette.blue500,
    alignItems: 'center',
    justifyContent: 'center',
  },
  counter: {
    marginTop: 4,
    marginRight: 48,
    textAlign: 'right',
    fontSize: 11,
    color: 'rgba(255,255,255,0.5)',
  },
});
