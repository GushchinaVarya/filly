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
import {
  CountdownMark,
  CountdownUnit,
  createCountdownProject,
  createProject,
  deviceTimeZone,
  formatDay,
  markLabel,
  MAX_COUNTDOWN_MARKS,
  ProjectType,
  timeZoneCity,
  toISODate,
} from '@/lib/projects';
import { palette } from '@/lib/theme';

const MAX_CO_CREATORS = 3; // группа 1–4 человека вместе с автором

// Индикатор шагов в стиле логотипа: пройденные — синие, текущий — охра,
// будущие — пунктирные.
function StepDots({ step, total }: { step: number; total: number }) {
  return (
    <View style={styles.stepsRow}>
      {Array.from({ length: total }, (_, i) => i + 1).map((i) => (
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
      <Text style={styles.stepsText}>
        Step {step} of {total}
      </Text>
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

// Календарь на месяц: прошедшие дни недоступны (кроме allowPast — у события
// countdown дата может быть любой), выбранный — синий.
function Calendar({
  year,
  month,
  selected,
  todayIso,
  allowPast,
  onSelect,
  onMonthChange,
}: {
  year: number;
  month: number;
  selected: string;
  todayIso: string;
  allowPast?: boolean;
  onSelect: (iso: string) => void;
  onMonthChange: (year: number, month: number) => void;
}) {
  const cells = monthCells(year, month);
  const currentIso = `${year}-${pad2(month + 1)}`;
  const canGoBack = allowPast || currentIso > todayIso.slice(0, 7);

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
          const past = !allowPast && iso < todayIso;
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
const HOUR_LABELS = Array.from({ length: 24 }, (_, i) => `${pad2(i)}:00`);
const HH_LABELS = Array.from({ length: 24 }, (_, i) => pad2(i));
const MM_LABELS = Array.from({ length: 60 }, (_, i) => pad2(i));

// Колесо выбора значения: три видимые строки, выбранный индекс — по центру.
function Wheel({
  labels,
  value,
  onChange,
}: {
  labels: string[];
  value: number; // индекс в labels
  onChange: (index: number) => void;
}) {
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
          onChange(Math.min(labels.length - 1, Math.max(0, index)));
        }}
      >
        {labels.map((label, i) => (
          <View key={label} style={styles.wheelItem}>
            <Text style={[styles.wheelText, i === value && styles.wheelTextActive]}>
              {label}
            </Text>
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

const UNITS: { key: CountdownUnit; label: string }[] = [
  { key: 'minutes', label: 'minutes' },
  { key: 'hours', label: 'hours' },
  { key: 'days', label: 'days' },
  { key: 'months', label: 'months' },
];

// Примерная длительность отсечки в минутах — для сортировки и поиска дублей.
function approxMinutes(mark: CountdownMark): number {
  const perUnit: Record<CountdownUnit, number> = {
    minutes: 1,
    hours: 60,
    days: 1440,
    months: 43200,
  };
  return mark.value * perUnit[mark.unit];
}

// Редактор отсечек одного направления: число + размерность, список добавленных
// хронологически («5 days before» → … → «30 minutes before»), максимум 10.
function MilestoneEditor({
  direction,
  items,
  onChange,
}: {
  direction: 'before' | 'after';
  items: CountdownMark[];
  onChange: (items: CountdownMark[]) => void;
}) {
  const [value, setValue] = useState('');
  const [unit, setUnit] = useState<CountdownUnit>('days');
  const full = items.length >= MAX_COUNTDOWN_MARKS;

  function add() {
    const v = parseInt(value, 10);
    if (!Number.isInteger(v) || v < 1 || v > 999) {
      Alert.alert('Enter a number', 'Use a whole number from 1 to 999.');
      return;
    }
    const mark = { value: v, unit };
    if (items.some((m) => approxMinutes(m) === approxMinutes(mark))) {
      Alert.alert('Already added', `${markLabel(mark, direction)} is already in the list.`);
      return;
    }
    // Храним хронологически: до события — от дальней к ближней.
    const sorted = [...items, mark].sort((a, b) =>
      direction === 'before'
        ? approxMinutes(b) - approxMinutes(a)
        : approxMinutes(a) - approxMinutes(b)
    );
    onChange(sorted);
    setValue('');
  }

  return (
    <View>
      {items.length > 0 && (
        <View style={styles.marksList}>
          {items.map((mark) => (
            <View key={`${mark.value}-${mark.unit}`} style={styles.chip}>
              <Text style={styles.chipText}>{markLabel(mark, direction)}</Text>
              <Pressable
                hitSlop={6}
                onPress={() => onChange(items.filter((m) => m !== mark))}
                accessibilityRole="button"
                accessibilityLabel={`Remove ${markLabel(mark, direction)}`}
              >
                <Ionicons name="close" size={14} color={palette.blue500} />
              </Pressable>
            </View>
          ))}
        </View>
      )}

      {!full && (
        <>
          <View style={styles.markInputRow}>
            <TextInput
              value={value}
              onChangeText={setValue}
              placeholder="5"
              placeholderTextColor={colors.placeholder}
              keyboardType="number-pad"
              maxLength={3}
              style={styles.markValueInput}
            />
            <View style={styles.unitRow}>
              {UNITS.map((u) => (
                <Pressable
                  key={u.key}
                  onPress={() => setUnit(u.key)}
                  style={[styles.unitPill, unit === u.key && styles.unitPillActive]}
                  accessibilityRole="button"
                  accessibilityLabel={u.label}
                >
                  <Text
                    style={[
                      styles.unitPillText,
                      unit === u.key && styles.unitPillTextActive,
                    ]}
                  >
                    {u.label}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
          <Pressable
            onPress={add}
            style={({ pressed }) => [
              styles.addMarkButton,
              value.trim() === '' && { opacity: 0.4 },
              pressed && { opacity: 0.7 },
            ]}
            disabled={value.trim() === ''}
            accessibilityRole="button"
            accessibilityLabel="Add milestone"
          >
            <Ionicons name="add" size={18} color={palette.blue500} />
            <Text style={styles.addMarkText}>
              Add {value.trim() ? markLabel({ value: parseInt(value, 10) || 1, unit }, direction) : 'milestone'}
            </Text>
          </Pressable>
        </>
      )}
      <Text style={styles.hint}>
        {full
          ? `Maximum ${MAX_COUNTDOWN_MARKS} milestones ${direction} the event.`
          : `Up to ${MAX_COUNTDOWN_MARKS} milestones ${direction} the event. At each one, everyone gets a reminder to take a photo.`}
      </Text>
    </View>
  );
}

// Вариант синхронизации по часовым поясам: карточка с радиокнопкой.
function ZoneOption({
  selected,
  onPress,
  title,
  description,
}: {
  selected: boolean;
  onPress: () => void;
  title: string;
  description: string;
}) {
  return (
    <Pressable
      style={({ pressed }) => [
        styles.typeCard,
        styles.zoneCard,
        selected && styles.typeCardSelected,
        pressed && { opacity: 0.7 },
      ]}
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      accessibilityLabel={title}
    >
      <Ionicons
        name={selected ? 'radio-button-on' : 'radio-button-off'}
        size={22}
        color={selected ? palette.blue500 : palette.grey200}
      />
      <View style={styles.typeTextWrap}>
        <Text style={styles.zoneTitle}>{title}</Text>
        <Text style={styles.typeDescription}>{description}</Text>
      </View>
    </Pressable>
  );
}

export default function NewProjectScreen() {
  const [username, setUsername] = useState<string | null>(null);
  const [step, setStep] = useState(1);
  const [type, setType] = useState<ProjectType>('myday');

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
  // my day: false — каждый по своим часам, true — все по часам создателя.
  const [syncToMyZone, setSyncToMyZone] = useState(false);
  const [myTimeZone] = useState(deviceTimeZone);
  // Countdown: время события и отсечки до/после с подписью кадра события.
  const [eventHour, setEventHour] = useState(12);
  const [eventMinute, setEventMinute] = useState(0);
  const [before, setBefore] = useState<CountdownMark[]>([]);
  const [after, setAfter] = useState<CountdownMark[]>([]);
  const [eventLabel, setEventLabel] = useState('');
  const [busy, setBusy] = useState(false);

  const totalSteps = type === 'myday' ? 5 : 7;

  // Момент события из выбранных даты и времени (локальное время телефона).
  function eventDate(): Date {
    const [y, m, d] = date.split('-').map(Number);
    return new Date(y, m - 1, d, eventHour, eventMinute, 0, 0);
  }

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
    try {
      const project =
        type === 'myday'
          ? await createProject({
              owner: username,
              name,
              coCreators,
              date,
              startHour,
              endHour,
              timeZone: syncToMyZone ? myTimeZone : undefined,
            })
          : await createCountdownProject({
              owner: username,
              name,
              coCreators,
              eventAt: eventDate(),
              eventLabel,
              before,
              after,
            });
      // Сразу планируем локальные напоминания на будущие отсечки.
      await syncProjectReminders(project, username);
      router.replace(`/project/${project.id}`);
    } catch {
      Alert.alert('Could not create project', 'Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  // Шаг даты события: прошедший момент допустим, но только с подтверждением.
  function handleEventDateNext() {
    if (eventDate().getTime() <= Date.now()) {
      Alert.alert(
        'Event is in the past',
        'This event is earlier than the current date and time. Count down to it anyway?',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Yes, continue', onPress: () => setStep(5) },
        ]
      );
      return;
    }
    setStep(5);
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
          <StepDots step={step} total={totalSteps} />

          {step === 1 && (
            <View style={styles.flex}>
              <FieldLabel>Select type</FieldLabel>
              <Pressable
                style={({ pressed }) => [
                  styles.typeCard,
                  type === 'myday' && styles.typeCardSelected,
                  pressed && { opacity: 0.7 },
                ]}
                onPress={() => setType('myday')}
                accessibilityRole="button"
                accessibilityLabel="My day your day"
              >
                <View style={[styles.typeIcon, { backgroundColor: palette.blue300 }]}>
                  <Ionicons name="sunny-outline" size={24} color="#fff" />
                </View>
                <View style={styles.typeTextWrap}>
                  <Text style={styles.typeName}>My day your day</Text>
                  <Text style={styles.typeDescription}>
                    A reminder every hour. Compare how your days go.
                  </Text>
                </View>
              </Pressable>
              <Pressable
                style={({ pressed }) => [
                  styles.typeCard,
                  type === 'countdown' && styles.typeCardSelected,
                  pressed && { opacity: 0.7 },
                ]}
                onPress={() => setType('countdown')}
                accessibilityRole="button"
                accessibilityLabel="Countdown"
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

          {step === 4 && type === 'myday' && (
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

          {step === 5 && type === 'myday' && (
            <ScrollView
              style={styles.flex}
              contentContainerStyle={styles.scrollStep}
              showsVerticalScrollIndicator={false}
            >
              <FieldLabel>Start time</FieldLabel>
              <Wheel labels={HOUR_LABELS} value={startHour} onChange={setStartHour} />

              <FieldLabel>End time</FieldLabel>
              <Wheel labels={HOUR_LABELS} value={endHour} onChange={setEndHour} />

              <Text style={styles.hint}>
                Every hour between start and end, you&apos;ll get a reminder to take
                a photo or a short video.
              </Text>
              {!timeValid && (
                <Text style={styles.timeError}>End time must be after start time.</Text>
              )}

              <FieldLabel>Time zone</FieldLabel>
              <ZoneOption
                selected={!syncToMyZone}
                onPress={() => setSyncToMyZone(false)}
                title="Everyone uses their own time"
                description={`Each person takes photos at ${startHour}:00, ${startHour + 1}:00… by their own clock, wherever they are.`}
              />
              <ZoneOption
                selected={syncToMyZone}
                onPress={() => setSyncToMyZone(true)}
                title={`Everyone uses my time (${timeZoneCity(myTimeZone)})`}
                description="Everyone takes photos at the same moment. Friends in other time zones get reminders at the matching local time."
              />

              <View style={styles.bottom}>
                <PrimaryButton
                  title="Start"
                  enabled={timeValid && !busy}
                  onPress={handleStart}
                />
              </View>
            </ScrollView>
          )}

          {step === 4 && type === 'countdown' && (
            <ScrollView
              style={styles.flex}
              contentContainerStyle={styles.scrollStep}
              showsVerticalScrollIndicator={false}
            >
              <FieldLabel>Event date</FieldLabel>
              <Calendar
                year={calYear}
                month={calMonth}
                selected={date}
                todayIso={todayIso}
                allowPast
                onSelect={setDate}
                onMonthChange={(y, m) => {
                  setCalYear(y);
                  setCalMonth(m);
                }}
              />

              <FieldLabel>Event time</FieldLabel>
              <View style={styles.timeRow}>
                <View style={styles.flex}>
                  <Wheel labels={HH_LABELS} value={eventHour} onChange={setEventHour} />
                </View>
                <Text style={styles.timeColon}>:</Text>
                <View style={styles.flex}>
                  <Wheel
                    labels={MM_LABELS}
                    value={eventMinute}
                    onChange={setEventMinute}
                  />
                </View>
              </View>
              <Text style={styles.hint}>
                The countdown leads to {formatDay(date)}, {pad2(eventHour)}:
                {pad2(eventMinute)}.
              </Text>

              <View style={styles.bottom}>
                <PrimaryButton
                  title="Next"
                  enabled={date !== ''}
                  onPress={handleEventDateNext}
                />
              </View>
            </ScrollView>
          )}

          {step === 5 && type === 'countdown' && (
            <View style={styles.flex}>
              <FieldLabel>Milestones before the event</FieldLabel>
              <MilestoneEditor direction="before" items={before} onChange={setBefore} />

              <View style={styles.bottom}>
                <PrimaryButton title="Next" enabled onPress={() => setStep(6)} />
              </View>
            </View>
          )}

          {step === 6 && type === 'countdown' && (
            <View style={styles.flex}>
              <FieldLabel>Milestones after the event</FieldLabel>
              <MilestoneEditor direction="after" items={after} onChange={setAfter} />

              <View style={styles.bottom}>
                <PrimaryButton title="Next" enabled onPress={() => setStep(7)} />
              </View>
            </View>
          )}

          {step === 7 && type === 'countdown' && (
            <View style={styles.flex}>
              <FieldLabel>Caption for the event photo</FieldLabel>
              <FormInput
                value={eventLabel}
                onChangeText={setEventLabel}
                placeholder="e.g. Surgery, Arrived, At last"
                autoCapitalize="sentences"
                maxLength={24}
              />
              <Text style={styles.hint}>
                This caption marks the event itself in the timeline and on the
                final video, between “before” and “after” photos.
              </Text>

              <View style={styles.bottom}>
                <PrimaryButton
                  title="Start"
                  enabled={eventLabel.trim().length > 0 && !busy}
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
  zoneCard: {
    alignItems: 'flex-start',
    padding: 14,
    marginBottom: 10,
  },
  zoneTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: colors.text,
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
  // Шаг с календарём и временем события не помещается на малых экранах.
  scrollStep: {
    flexGrow: 1,
    paddingBottom: 8,
  },
  timeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  timeColon: {
    fontSize: 24,
    fontWeight: '700',
    color: colors.text,
  },
  marksList: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 14,
  },
  markInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  markValueInput: {
    width: 64,
    height: 48,
    borderWidth: 1.5,
    borderColor: palette.blue500,
    borderRadius: 8,
    textAlign: 'center',
    fontSize: 18,
    color: colors.text,
  },
  unitRow: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  unitPill: {
    borderWidth: 1.5,
    borderColor: palette.grey200,
    borderRadius: 16,
    paddingHorizontal: 11,
    paddingVertical: 7,
  },
  unitPillActive: {
    borderColor: palette.blue500,
    backgroundColor: '#DDEDFB',
  },
  unitPillText: {
    fontSize: 13,
    color: colors.textMuted,
    fontWeight: '500',
  },
  unitPillTextActive: {
    color: palette.blue500,
  },
  addMarkButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    marginTop: 12,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: palette.blue500,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  addMarkText: {
    fontSize: 14,
    color: palette.blue500,
    fontWeight: '500',
  },
});
