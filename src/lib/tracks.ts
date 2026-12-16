import { Asset } from 'expo-asset';

// Встроенные треки для музыки финального видео. Все — CC0 (public domain)
// с FreePD.com: лицензия явно разрешает включать музыку в приложение,
// которое генерирует видео пользователям; атрибуция не требуется.
// Файлы перекодированы в AAC (m4a), чтобы дорожка вставлялась в mp4
// без переконвертации.

export type Track = {
  id: string;
  title: string;
  mood: string; // короткая подсказка настроения в списке выбора
  module: number; // require() ассета из assets/tracks
};

export const TRACKS: Track[] = [
  {
    id: 'happy-whistling-ukulele',
    title: 'Happy Whistling Ukulele',
    mood: 'Cheerful',
    module: require('../../assets/tracks/happy-whistling-ukulele.m4a'),
  },
  {
    id: 'and-just-like-that',
    title: 'And Just Like That',
    mood: 'Upbeat',
    module: require('../../assets/tracks/and-just-like-that.m4a'),
  },
  {
    id: 'adding-the-sun',
    title: 'Adding the Sun',
    mood: 'Calm',
    module: require('../../assets/tracks/adding-the-sun.m4a'),
  },
  {
    id: 'lovely-piano-song',
    title: 'Lovely Piano Song',
    mood: 'Tender',
    module: require('../../assets/tracks/lovely-piano-song.m4a'),
  },
  {
    id: 'finally-see-the-light',
    title: 'Finally See the Light',
    mood: 'Groovy',
    module: require('../../assets/tracks/finally-see-the-light.m4a'),
  },
  {
    id: 'new-hero-in-town',
    title: 'New Hero in Town',
    mood: 'Epic',
    module: require('../../assets/tracks/new-hero-in-town.m4a'),
  },
];

export function trackById(id: string | undefined): Track | undefined {
  return TRACKS.find((t) => t.id === id);
}

// Случайный трек; excludeId — чтобы «удиви меня» не вернула тот же самый.
export function randomTrack(excludeId?: string): Track {
  const pool = TRACKS.filter((t) => t.id !== excludeId);
  const list = pool.length > 0 ? pool : TRACKS;
  return list[Math.floor(Math.random() * list.length)];
}

// Локальный file://-путь к треку: ассет при необходимости копируется в кеш.
export async function trackFileUri(track: Track): Promise<string> {
  const asset = Asset.fromModule(track.module);
  await asset.downloadAsync();
  if (!asset.localUri) throw new Error('Could not load the music track');
  return asset.localUri;
}
