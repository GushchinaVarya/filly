import { createClient } from '@supabase/supabase-js';
import { AppState, Platform } from 'react-native';

// Клиент Supabase — общий для auth, базы и хранилища файлов.
// URL и ключ приходят из .env (локально) и из переменных окружения EAS
// (облачные сборки). Ключ публикуемый, секрета в нём нет.

if (Platform.OS !== 'web') {
  // Даёт нативным платформам localStorage (на SQLite) для хранения сессии;
  // на вебе localStorage есть и так, а модуль импортировать нельзя.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('expo-sqlite/localStorage/install');
}

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const key =
  process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
  process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

if (!url || !key) {
  throw new Error(
    'Supabase is not configured: set EXPO_PUBLIC_SUPABASE_URL and ' +
      'EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY in .env'
  );
}

export const supabase = createClient(url, key, {
  auth: {
    storage: (globalThis as unknown as { localStorage: Storage }).localStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});

// Обновлять токены, только пока приложение на экране.
AppState.addEventListener('change', (state) => {
  if (state === 'active') {
    supabase.auth.startAutoRefresh();
  } else {
    supabase.auth.stopAutoRefresh();
  }
});

// Публичная ссылка на файл в бакете media.
export function mediaUrl(path: string): string {
  return supabase.storage.from('media').getPublicUrl(path).data.publicUrl;
}
