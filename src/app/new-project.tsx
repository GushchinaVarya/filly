import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { ComponentRef, useEffect, useRef, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppHeader } from '@/components/app-header';
import { colors, FieldLabel, FormInput, PrimaryButton } from '@/components/auth-ui';
import { getSession, searchUsernames } from '@/lib/auth';
import { syncProjectReminders } from '@/lib/notifications';
import { createProject, formatDay, toISODate } from '@/lib/projects';
import { palette } from '@/lib/theme';

const MAX_CO_CREATORS = 3; // группа 1–4 человека вместе с автором

// Индикатор шагов в стиле логотипа: пройденные — синие, текущий — охра,
// будущие — пунктирные.
function StepDots({ step }: { step: number }) {
  return (
    <View style={styles.stepsRow}>
      {[1, 2, 3, 4, 5].map((i) => (
        <View
          key={i}
          style={[
            styles.stepSquare,
            i < step && { backgroundColor: palette.blue200 },
            i === step && { backgroundColor: palette.ochre300 },
            i > step && styles.stepSquareEmpty,
          ]}
        />
      ))}
      <Text style={styles.stepsText}>Step {step} of 5</Text>
    </View>
  );
}

const WEEKDAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

// Ячейки месяца неделями с понедельника; null — пустая ячейка по краям.
function monthCells(year: number, month: number): (number | null)[] {
  const lead = (new Date(year, month, 1).getDay() + 6) % 7;
  const count = new Date(year, month + 1, 0).getDate();
  const cells: (number | null)[] = Array.from({ length: lead }, () => null);
  for (let d = 1; d <= count; d++) cells.push(d);
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

// Календарь на месяц: прошедшие дни недоступны, выбранный — синий.
function Calendar({
  year,
  month,
  selected,
  todayIso,
  onSelect,
  onMonthChange,
}: {
  year: number;
  month: number;
  selected: string;
  todayIso: string;
  onSelect: (iso: string) => void;
  onMonthChange: (year: number, month: number) => void;
}) {
  const cells = monthCells(year, month);
  const currentIso = `${year}-${pad2(month + 1)}`;
  const canGoBack = currentIso > todayIso.slice(0, 7);

  function shift(delta: number) {
    const d = new Date(year, month + delta, 1);
    onMonthChange(d.getFullYear(), d.getMonth());
  }

  return (
    <View style={styles.calendar}>
      <View style={styles.calHeader}>
        <Pressable
          onPress={() => canGoBack && shift(-1)}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Previous month"
        >
          <Ionicons
            name="chevron-back"
            size={20}
            color={canGoBack ? palette.blue500 : palette.grey200}
          />
        </Pressable>
        <Text style={styles.calTitle}>
          {MONTH_NAMES[month]} {year}
        </Text>
        <Pressable
          onPress={() => shift(1)}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Next month"
        >
          <Ionicons name="chevron-forward" size={20} color={palette.blue500} />
        </Pressable>
      </View>

      <View style={styles.calGrid}>
        {WEEKDAYS.map((w) => (
          <View key={w} style={styles.calCell}>
            <Text style={styles.calWeekday}>{w}</Text>
          </View>
        ))}
        {cells.map((day, i) => {
          if (day === null) return <View key={`e-${i}`} style={styles.calCell} />;
          const iso = `${year}-${pad2(month + 1)}-${pad2(day)}`;
          const past = iso < todayIso;
          const isSelected = iso === selected;
          const isToday = iso === todayIso;
          return (
            <View key={iso} style={styles.calCell}>
              <Pressable
                disabled={past}
                onPress={() => onSelect(iso)}
                style={[
                  styles.calDay,
                  isToday && !isSelected && styles.calDayToday,
                  isSelected && styles.calDaySelected,
                ]}
                accessibilityRole="button"
                accessibilityLabel={`${MONTH_NAMES[month]} ${day}`}
              >
                <Text
                  style={[
                    styles.calDayText,
                    past && { color: palette.grey200 },
                    isSelected && styles.calDayTextSelected,
                  ]}
                >
                  {day}
                </Text>
              </Pressable>
            </View>
          );
        })}
      </View>
    </View>
  );
}

const ITEM_H = 48;
const HOURS = Array.from({ length: 24 }, (_, i) => i);

// Колесо выбора часа: три видимые строки, выбранная — по центру.
function HourWheel({ value, onChange }: { value: number; onChange: (h: number) => void }) {
  const ref = useRef<ComponentRef<typeof ScrollView>>(null);
  const initialised = useRef(false);

  return (
    <View style={styles.wheel}>
      <View pointerEvents="none" style={styles.wheelHighlight} />
      <ScrollView
        ref={ref}
        showsVerticalScrollIndicator={false}
        snapToInterval={ITEM_H}
        decelerationRate="fast"
        contentContainerStyle={{ paddingVertical: ITEM_H }}
        onLayout={() => {
          if (!initialised.current) {
            initialised.current = true;
            ref.current?.scrollTo({ y: value * ITEM_H, animated: false });
          }
        }}
        onMomentumScrollEnd={(e) => {
          const index = Math.round(e.nativeEvent.contentOffset.y / ITEM_H);
          onChange(Math.min(23, Math.max(0, index)));
        }}
      >
        {HOURS.map((h) => (
          <View key={h} style={styles.wheelItem}>
            <Text style={[styles.wheelText, h === value && styles.wheelTextActive]}>
              {String(h).padStart(2, '0')}:00
            </Text>
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

export default function NewProjectScreen() {
  const [username, setUsername] = useState<string | null>(null);
  const [step, setStep] = useState(1);

  const [name, setName] = useState('');
  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [coCreators, setCoCreators] = useState<string[]>([]);
  // Сегодняшняя дата фиксируется при открытии мастера.
  const [todayIso] = useState(() => toISODate(new Date()));
  const [date, setDate] = useState(todayIso);
  const [calYear, setCalYear] = useState(() => new Date().getFullYear());
  const [calMonth, setCalMonth] = useState(() => new Date().getMonth());
  const [startHour, setStartHour] = useState(9);
  const [endHour, setEndHour] = useState(21);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getSession().then((user) => {
      if (!user) router.replace('/');
      else setUsername(user);
    });
  }, []);

  // Поиск со-авторов: только зарегистрированные, без себя и уже добавленных.
  useEffect(() => {
    let active = true;
    if (!query.trim() || !username) return;
    searchUsernames(query, [username, ...coCreators]).then((found) => {
      if (active) setSuggestions(found);
    });
    return () => {
      active = false;
    };
  }, [query, username, coCreators]);

  const visibleSuggestions = query.trim() ? suggestions : [];

  function handleBack() {
    if (step === 1) router.back();
    else setStep(step - 1);
  }

  function addCoCreator(user: string) {
    if (coCreators.length >= MAX_CO_CREATORS) {
      Alert.alert('Group is full', `You can add up to ${MAX_CO_CREATORS} co-creators.`);
      return;
    }
    setCoCreators([...coCreators, user]);
    setQuery('');
  }

  async function handleStart() {
    if (!username) return;
    setBusy(true);
    const project = await createProject({
      owner: username,
      name,
      coCreators,
      date,
      startHour,
      endHour,
    });
    // Сразу планируем локальные напоминания на отсечки дня съёмки.
    await syncProjectReminders(project, username);
    setBusy(false);
    router.replace(`/project/${project.id}`);
  }

  const timeValid = endHour > startHour;

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <AppHeader username={username} />
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.content}>
          <Pressable onPress={handleBack} hitSlop={8} style={styles.backRow}>
            <Ionicons name="chevron-back" size={18} color={palette.blue500} />
            <Text style={styles.backText}>Back</Text>
          </Pressable>

          <Text style={styles.title}>New project</Text>
          <StepDots step={step} />

          {step === 1 && (
            <View style={styles.flex}>
              <FieldLabel>Select type</FieldLabel>
              <View style={[styles.typeCard, styles.typeCardSelected]}>
                <View style={[styles.typeIcon, { backgroundColor: palette.blue300 }]}>
                  <Ionicons name="sunny-outline" size={24} color="#fff" />
                </View>
                <View style={styles.typeTextWrap}>
                  <Text style={styles.typeName}>My day your day</Text>
                  <Text style={styles.typeDescription}>
                    A reminder every hour. Compare how your days go.
                  </Text>
                </View>
              </View>
              <Pressable
                style={({ pressed }) => [styles.typeCard, pressed && { opacity: 0.7 }]}
                onPress={() =>
                  Alert.alert('Countdown', 'Countdown projects are coming soon.')
                }
              >
                <View style={[styles.typeIcon, { backgroundColor: palette.ochre200 }]}>
                  <Ionicons name="time-outline" size={24} color="#fff" />
                </View>
                <View style={styles.typeTextWrap}>
                  <Text style={styles.typeName}>Countdown</Text>
                  <Text style={styles.typeDescription}>
                    Photos before and after an event.
                  </Text>
                </View>
              </Pressable>

              <View style={styles.bottom}>
                <PrimaryButton title="Next" enabled onPress={() => setStep(2)} />
              </View>
            </View>
          )}

          {step === 2 && (
            <View style={styles.flex}>
              <FieldLabel>Choose name</FieldLabel>
              <FormInput
                value={name}
                onChangeText={setName}
                placeholder="e.g. Summer trip"
                autoCapitalize="sentences"
              />
              <Text style={styles.hint}>Your friends will see this name.</Text>

              <View style={styles.bottom}>
                <PrimaryButton
                  title="Next"
                  enabled={name.trim().length > 0}
                  onPress={() => setStep(3)}
                />
              </View>
            </View>
          )}

          {step === 3 && (
            <View style={styles.flex}>
              <FieldLabel>Find co-creators</FieldLabel>
              <View style={styles.chipsBox}>
                {coCreators.map((user) => (
                  <View key={user} style={styles.chip}>
                    <Text style={styles.chipText}>{user}</Text>
                    <Pressable
                      hitSlop={6}
                      onPress={() =>
                        setCoCreators(coCreators.filter((c) => c !== user))
                      }
                      accessibilityRole="button"
                      accessibilityLabel={`Remove ${user}`}
                    >
                      <Ionicons name="close" size={14} color={palette.blue500} />
                    </Pressable>
                  </View>
                ))}
                <TextInput
                  value={query}
                  onChangeText={setQuery}
                  placeholder={coCreators.length === 0 ? 'Search by username' : ''}
                  placeholderTextColor={colors.placeholder}
                  autoCapitalize="none"
                  autoCorrect={false}
                  style={styles.chipsInput}
                />
              </View>

              {visibleSuggestions.map((user, i) => (
                <Pressable
                  key={user}
                  style={({ pressed }) => [
                    styles.suggestion,
                    pressed && { backgroundColor: palette.grey50 },
                  ]}
                  onPress={() => addCoCreator(user)}
                >
                  <View
                    style={[
                      styles.suggestionAvatar,
                      { backgroundColor: i % 2 === 0 ? palette.blue100 : palette.ochre100 },
                    ]}
                  >
                    <Text
                      style={[
                        styles.suggestionLetter,
                        { color: i % 2 === 0 ? palette.blue500 : palette.ochre500 },
                      ]}
                    >
                      {user[0].toUpperCase()}
                    </Text>
                  </View>
                  <Text style={styles.suggestionName}>{user}</Text>
                </Pressable>
              ))}
              {query.trim().length > 0 && visibleSuggestions.length === 0 && (
                <Text style={styles.hint}>No registered users found.</Text>
              )}

              <View style={styles.bottom}>
                <PrimaryButton title="Next" enabled onPress={() => setStep(4)} />
              </View>
            </View>
          )}

          {step === 4 && (
            <View style={styles.flex}>
              <FieldLabel>Pick a day</FieldLabel>
              <Calendar
                year={calYear}
                month={calMonth}
                selected={date}
                todayIso={todayIso}
                onSelect={setDate}
                onMonthChange={(y, m) => {
                  setCalYear(y);
                  setCalMonth(m);
                }}
              />
              <Text style={styles.hint}>
                {date === todayIso
                  ? 'Photos will be taken today.'
                  : `Photos will be taken on ${formatDay(date)}.`}
              </Text>

              <View style={styles.bottom}>
                <PrimaryButton
                  title="Next"
                  enabled={date !== ''}
                  onPress={() => setStep(5)}
                />
              </View>
            </View>
          )}

          {step === 5 && (
            <View style={styles.flex}>
              <FieldLabel>Start time</FieldLabel>
              <HourWheel value={startHour} onChange={setStartHour} />

              <FieldLabel>End time</FieldLabel>
              <HourWheel value={endHour} onChange={setEndHour} />

              <Text style={styles.hint}>
                Every hour between start and end, you&apos;ll get a reminder to take
                a photo or a short video.
              </Text>
              {!timeValid && (
                <Text style={styles.timeError}>End time must be after start time.</Text>
              )}

              <View style={styles.bottom}>
                <PrimaryButton
                  title="Start"
                  enabled={timeValid && !busy}
                  onPress={handleStart}
                />
              </View>
            </View>
          )}
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.background,
  },
  flex: {
    flex: 1,
  },
  content: {
    flex: 1,
    paddingHorizontal: 20,
    paddingTop: 16,
  },
  backRow: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
  },
  backText: {
    fontSize: 15,
    color: palette.blue500,
    fontWeight: '500',
  },
  title: {
    marginTop: 10,
    fontSize: 30,
    fontWeight: '700',
    color: colors.text,
  },
  stepsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 10,
  },
  stepSquare: {
    width: 18,
    height: 18,
    borderRadius: 5,
  },
  stepSquareEmpty: {
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: palette.grey200,
  },
  stepsText: {
    marginLeft: 8,
    fontSize: 14,
    color: colors.textMuted,
  },
  typeCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: palette.grey200,
    padding: 16,
    marginBottom: 14,
  },
  typeCardSelected: {
    borderColor: palette.blue500,
    backgroundColor: '#EAF2FB',
  },
  typeIcon: {
    width: 48,
    height: 48,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  typeTextWrap: {
    flex: 1,
  },
  typeName: {
    fontSize: 17,
    fontWeight: '600',
    color: colors.text,
  },
  typeDescription: {
    marginTop: 2,
    fontSize: 14,
    color: colors.textMuted,
  },
  hint: {
    marginTop: 10,
    fontSize: 14,
    color: colors.textMuted,
    lineHeight: 20,
  },
  timeError: {
    marginTop: 8,
    fontSize: 14,
    color: colors.error,
  },
  chipsBox: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1.5,
    borderColor: palette.blue500,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    minHeight: 48,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#DDEDFB',
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  chipText: {
    fontSize: 14,
    color: palette.blue500,
    fontWeight: '500',
  },
  chipsInput: {
    flexGrow: 1,
    minWidth: 90,
    fontSize: 16,
    color: colors.text,
    paddingVertical: 4,
  },
  suggestion: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#EDEDED',
  },
  suggestionAvatar: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  suggestionLetter: {
    fontSize: 15,
    fontWeight: '600',
  },
  suggestionName: {
    fontSize: 16,
    color: colors.text,
  },
  bottom: {
    marginTop: 'auto',
    paddingBottom: 24,
  },
  calendar: {
    borderWidth: 1.5,
    borderColor: palette.grey200,
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 12,
  },
  calHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 6,
    marginBottom: 10,
  },
  calTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: colors.text,
  },
  calGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  calCell: {
    width: '14.28%',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 3,
  },
  calWeekday: {
    fontSize: 12,
    fontWeight: '500',
    color: colors.textMuted,
  },
  calDay: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  calDayToday: {
    borderWidth: 1.5,
    borderColor: palette.blue300,
  },
  calDaySelected: {
    backgroundColor: palette.blue500,
  },
  calDayText: {
    fontSize: 15,
    color: colors.text,
  },
  calDayTextSelected: {
    color: '#fff',
    fontWeight: '600',
  },
  wheel: {
    height: ITEM_H * 3,
    borderWidth: 1.5,
    borderColor: palette.grey200,
    borderRadius: 14,
    overflow: 'hidden',
  },
  wheelHighlight: {
    position: 'absolute',
    top: ITEM_H,
    left: 8,
    right: 8,
    height: ITEM_H,
    borderRadius: 10,
    backgroundColor: palette.grey50,
  },
  wheelItem: {
    height: ITEM_H,
    alignItems: 'center',
    justifyContent: 'center',
  },
  wheelText: {
    fontSize: 18,
    color: colors.textMuted,
  },
  wheelTextActive: {
    fontSize: 20,
    fontWeight: '700',
    color: colors.text,
  },
});
