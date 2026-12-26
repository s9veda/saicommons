import React, { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View, ViewStyle } from 'react-native';
import { ArrowRight, BadgeCheck, Building2, ChevronDown, Inbox, LogOut, MessageSquare, ShieldCheck, UsersRound, X } from 'lucide-react-native';
import type { User } from './types';
import { createTranslator, type Translate } from './translations';
import { bg, fg, line, themed } from './appearance';

const english = createTranslator('en');

export function renderDefaultHeader(styles: any, colors: any, close: () => void, busy: boolean, t: Translate = english) {
  return (
    <>
      <Text accessibilityRole="header" style={styles.title}>{t('profile')}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={t('closeProfile')} onPress={close} disabled={busy} style={styles.close}>
        <X color={fg(colors.white)} size={19} />
      </Pressable>
    </>
  );
}

export function renderStatusBadge(colors: any, styles: any, user: User, t: Translate = english) {
  if (user.is_admin) {
    return (
      <>
        <ShieldCheck color={fg(colors.primary)} size={12} />
        <Text style={styles.statusText}>{t('administrator')}</Text>
      </>
    );
  }
  if (user.editor_for.length > 0) {
    return (
      <>
        <BadgeCheck color={fg(colors.primary)} size={12} />
        <Text style={styles.statusText}>{t('centerEditor')}</Text>
      </>
    );
  }
  return (
    <>
      <Building2 color={fg(colors.primary)} size={12} />
      <Text style={styles.statusText}>{t('centerMember')}</Text>
    </>
  );
}

export function renderDefaultAccessSection(styles: any, colors: any, user: User, t: Translate = english) {
  return (
    <View style={styles.section}>
      <View style={styles.sectionHeading}>
        <ShieldCheck color={fg(colors.primary)} size={16} />
        <Text style={styles.sectionTitle}>{t('access')}</Text>
      </View>
      <View style={styles.statusLine}>
        <Text style={styles.label}>{t('accountStatus')}</Text>
        <Text style={styles.value}>{t('active')}</Text>
      </View>
      <View style={styles.statusLine}>
        <Text style={styles.label}>{t('centerAdmin')}</Text>
        <Text style={styles.value}>{t(user.is_admin ? 'yes' : 'no')}</Text>
      </View>
    </View>
  );
}

function lightenHex(hex: string, amount = 0.3): string {
  if (!/^#[0-9a-fA-F]{6}$/.test(hex)) return hex;
  const channels = [1, 3, 5].map((offset) => {
    const value = parseInt(hex.slice(offset, offset + 2), 16);
    return Math.round(value + (255 - value) * amount).toString(16).padStart(2, '0');
  });
  return `#${channels.join('')}`;
}

export function renderCenterAccessSection(styles: any, colors: any, user: User, centerNames: Map<number, string>, loading: boolean, error: string, retry: () => void, t: Translate = english, centerColors?: ReadonlyMap<number, string>) {
  const names = (ids: number[]) => ids.length ? ids.map((id) => centerNames.get(id) ?? t('centerNumber', { id })).join(', ') : t('none');
  const renderCenterPills = (ids: number[]) => {
    if (ids.length === 0) return <Text style={styles.accessValue}>{t('none')}</Text>;
    if (!centerColors || centerColors.size === 0) return <Text style={styles.accessValue}>{names(ids)}</Text>;
    return (
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
        {ids.map((id) => {
          const label = centerNames.get(id) ?? t('centerNumber', { id });
          const color = centerColors.get(id);
          if (!color) return <Text key={id} style={styles.accessValue}>{label}</Text>;
          return (
            <Text
              key={id}
              style={{
                fontSize: 10,
                lineHeight: 13,
                fontWeight: '400',
                paddingHorizontal: 5,
                paddingVertical: 1,
                borderRadius: 999,
                color: fg(colors.white),
                backgroundColor: lightenHex(color),
                overflow: 'hidden',
              }}
            >
              {label}
            </Text>
          );
        })}
      </View>
    );
  };
  return (
    <View style={styles.section}>
      <View style={styles.sectionHeading}>
        <Building2 color={fg(colors.primary)} size={16} />
        <Text style={styles.sectionTitle}>{t('centerAccess')}</Text>
      </View>
      {loading ? <ActivityIndicator color={fg(colors.primary)} /> : (
        <>
          {error ? (
            <View>
              <Text accessibilityRole="alert" style={{ color: fg(colors.danger) }}>{error}</Text>
              <Pressable accessibilityRole="button" onPress={retry}><Text style={{ color: fg(colors.primary) }}>{t('retry')}</Text></Pressable>
            </View>
          ) : null}
          <Text style={styles.label}>{t('editorFor')}</Text>
          {user.is_admin ? <Text style={styles.accessValue}>{t('allCenters')}</Text> : renderCenterPills(user.editor_for)}
          <Text style={[styles.label, { marginTop: 12 }]}>{t('associatedCenters')}</Text>
          {user.is_admin ? <Text style={styles.accessValue}>{t('allCenters')}</Text> : renderCenterPills(user.associated_centers)}
        </>
      )}
    </View>
  );
}

export function renderManagementButton(styles: any, colors: any, section: 'centers' | 'users' | 'feedback', onPress: () => void, t: Translate = english) {
  const icon = section === 'centers'
    ? <Building2 color={fg(colors.primary)} size={17} />
    : section === 'feedback'
      ? <Inbox color={fg(colors.primary)} size={17} />
      : <UsersRound color={fg(colors.primary)} size={17} />;
  const titleKey = section === 'centers' ? 'manageCenters' : section === 'feedback' ? 'manageFeedback' : 'manageUsers';
  const hintKey = section === 'centers' ? 'centersAndEditors' : section === 'feedback' ? 'feedbackAndNotes' : 'usersAndAccess';
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={styles.managementButton}>
      {icon}
      <View style={{ flex: 1 }}>
        <Text style={styles.sectionTitle}>{t(titleKey)}</Text>
        <Text style={{ color: fg(colors.muted), fontSize: 10, marginTop: 4 }}>
          {t(hintKey)}
        </Text>
      </View>
      <ArrowRight color={fg(colors.muted)} size={16} />
    </Pressable>
  );
}

export function renderSignOutButton(styles: any, colors: any, signOut: () => void, busy: boolean, t: Translate = english) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled: busy }} disabled={busy} onPress={() => void signOut()} style={styles.signOut}>
      {busy ? <ActivityIndicator color={fg(colors.danger)} /> : <LogOut color={fg(colors.danger)} size={17} />}
      <Text style={{ color: fg(colors.danger), fontWeight: '600' }}>{t('signOut')}</Text>
    </Pressable>
  );
}

export function renderErrorText(styles: any, colors: any, error: string) {
  if (!error) return null;
  return <Text accessibilityRole="alert" style={{ color: fg(colors.danger), marginTop: 10 }}>{error}</Text>;
}

type FeedbackCategory = 'bug' | 'feature' | 'improvement' | 'question' | 'other';

interface FeedbackFormProps {
  styles: any;
  colors: any;
  t: Translate;
  onSubmit: (feedback: string, email: string, category: FeedbackCategory, captchaAnswer: number) => Promise<void>;
}

export function FeedbackForm({ styles, colors, t, onSubmit }: FeedbackFormProps) {
  const [message, setMessage] = useState('');
  const [email, setEmail] = useState('');
  const [category, setCategory] = useState<FeedbackCategory>('other');
  const [categoryOpen, setCategoryOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [captchaA, setCaptchaA] = useState(() => Math.floor(Math.random() * 9) + 1);
  const [captchaB, setCaptchaB] = useState(() => Math.floor(Math.random() * 9) + 1);
  const [captchaAnswer, setCaptchaAnswer] = useState('');

  const categoryOptions: { id: FeedbackCategory; label: string }[] = [
    { id: 'bug', label: t('feedbackCategoryBug') },
    { id: 'feature', label: t('feedbackCategoryFeature') },
    { id: 'improvement', label: t('feedbackCategoryImprovement') },
    { id: 'question', label: t('feedbackCategoryQuestion') },
    { id: 'other', label: t('feedbackCategoryOther') },
  ];
  const selectedCategory = categoryOptions.find((opt) => opt.id === category) ?? categoryOptions[categoryOptions.length - 1];

  function generateCaptcha() {
    const a = Math.floor(Math.random() * 9) + 1;
    const b = Math.floor(Math.random() * 9) + 1;
    setCaptchaA(a);
    setCaptchaB(b);
    setCaptchaAnswer('');
  }

  async function send() {
    const trimmed = message.trim();
    const trimmedEmail = email.trim();
    const expectedAnswer = captchaA + captchaB;
    const userAnswer = parseInt(captchaAnswer.trim(), 10);

    if (trimmed.length < 5) {
      setError(t('feedbackMinLengthError'));
      return;
    }
    if (trimmedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError(t('feedbackInvalidEmailError'));
      return;
    }
    if (isNaN(userAnswer) || userAnswer !== expectedAnswer) {
      setError(t('feedbackCaptchaError'));
      generateCaptcha();
      return;
    }
    setIsSubmitting(true);
    setError(null);
    setCategoryOpen(false);
    try {
      await onSubmit(trimmed, trimmedEmail, category, expectedAnswer);
      setSent(true);
      setMessage('');
      setEmail('');
      setCaptchaAnswer('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('feedbackSendError'));
      generateCaptcha();
    } finally {
      setIsSubmitting(false);
    }
  }

  if (sent) {
    return (
      <View style={styles.feedbackBox}>
        <Text style={styles.feedbackThanks}>{t('feedbackThanks')}</Text>
        <Pressable
          accessibilityRole="button"
          onPress={() => { setSent(false); setError(null); generateCaptcha(); }}
          style={({ pressed }) => [styles.feedbackSecondaryButton, pressed && { opacity: 0.75 }]}
        >
          <Text style={styles.feedbackSecondaryButtonLabel}>{t('feedbackSendMore')}</Text>
        </Pressable>
      </View>
    );
  }

  const captchaLabel = t('feedbackCaptchaLabel', { a: captchaA, b: captchaB });

  return (
    <View style={styles.feedbackBox}>
      <View style={styles.feedbackField}>
        <Text style={styles.feedbackLabel}>{t('feedbackCategoryLabel')}</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${t('feedbackCategoryLabel')}: ${selectedCategory.label}`}
          accessibilityState={{ expanded: categoryOpen, disabled: isSubmitting }}
          disabled={isSubmitting}
          onPress={() => setCategoryOpen(!categoryOpen)}
          style={styles.feedbackSelect}
        >
          <Text numberOfLines={1} style={styles.feedbackSelectText}>{selectedCategory.label}</Text>
          <ChevronDown color={fg(colors.muted)} size={16} style={{ transform: [{ rotate: categoryOpen ? '180deg' : '0deg' }] }} />
        </Pressable>
        {categoryOpen && (
          <View style={styles.feedbackSelectMenu}>
            {categoryOptions.map((opt) => (
              <Pressable
                key={opt.id}
                accessibilityRole="radio"
                accessibilityState={{ checked: category === opt.id, disabled: isSubmitting }}
                disabled={isSubmitting}
                onPress={() => { setCategory(opt.id); setCategoryOpen(false); }}
                style={styles.feedbackSelectOption}
              >
                <Text style={[styles.feedbackSelectOptionText, category === opt.id && styles.feedbackSelectOptionTextSelected]}>
                  {opt.label}
                </Text>
              </Pressable>
            ))}
          </View>
        )}
      </View>
      <View style={styles.feedbackField}>
        <Text style={styles.feedbackLabel}>{t('feedbackMessageLabel')}</Text>
        <TextInput
          accessibilityLabel={t('feedbackMessageLabel')}
          editable={!isSubmitting}
          maxLength={2000}
          multiline
          onChangeText={setMessage}
          placeholder={t('feedbackPlaceholder')}
          placeholderTextColor={fg(colors.muted)}
          style={[styles.feedbackInput, styles.feedbackInputMultiline]}
          textAlignVertical="top"
          value={message}
        />
      </View>
      <View style={styles.feedbackField}>
        <Text style={styles.feedbackLabel}>{t('feedbackEmailLabel')}</Text>
        <TextInput
          accessibilityLabel={t('feedbackEmailLabel')}
          autoCapitalize="none"
          autoComplete="email"
          editable={!isSubmitting}
          keyboardType="email-address"
          onChangeText={setEmail}
          placeholder={t('feedbackEmailPlaceholder')}
          placeholderTextColor={fg(colors.muted)}
          style={styles.feedbackInput}
          value={email}
        />
      </View>
      <View style={styles.feedbackField}>
        <Text style={styles.feedbackLabel}>{captchaLabel}</Text>
        <TextInput
          accessibilityLabel={captchaLabel}
          autoCapitalize="none"
          editable={!isSubmitting}
          keyboardType="number-pad"
          maxLength={2}
          onChangeText={setCaptchaAnswer}
          placeholder={t('feedbackCaptchaPlaceholder')}
          placeholderTextColor={fg(colors.muted)}
          style={styles.feedbackInput}
          value={captchaAnswer}
        />
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: isSubmitting }}
        disabled={isSubmitting}
        onPress={() => void send()}
        style={({ pressed }) => [styles.feedbackButton, pressed && { opacity: 0.75 }, isSubmitting && { opacity: 0.5 }]}
      >
        <Text style={styles.feedbackButtonLabel}>{isSubmitting ? t('sending') : t('feedbackSubmit')}</Text>
      </Pressable>
      {error ? <Text accessibilityRole="alert" style={styles.feedbackError}>{error}</Text> : null}
    </View>
  );
}

export function getFeedbackStyles(colors: any) {
  return themed(StyleSheet.create({
    feedbackBox: {},
    feedbackField: { marginBottom: 12 },
    feedbackLabel: { fontWeight: '600', marginBottom: 6, color: colors.text, fontSize: 12 },
    feedbackSelect: { minHeight: 44, borderWidth: 1, borderColor: colors.border, borderRadius: 6, backgroundColor: colors.surface, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
    feedbackSelectText: { color: colors.text, fontSize: 14, fontWeight: '600', flex: 1 },
    feedbackSelectMenu: { borderWidth: 1, borderColor: colors.border, borderRadius: 6, backgroundColor: colors.surface, marginTop: 4 },
    feedbackSelectOption: { minHeight: 44, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12 },
    feedbackSelectOptionText: { color: colors.text, fontSize: 14, fontWeight: '600' },
    feedbackSelectOptionTextSelected: { color: colors.primary, fontWeight: '700' },
    feedbackInput: { minHeight: 48, borderWidth: 1, borderColor: colors.border, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10, backgroundColor: colors.surface, color: colors.text, fontSize: 16 },
    feedbackInputMultiline: { minHeight: 96, textAlignVertical: 'top' },
    feedbackButton: { minHeight: 44, paddingVertical: 10, paddingHorizontal: 16, borderRadius: 12, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
    feedbackButtonLabel: { color: colors.white, fontWeight: '700', fontSize: 14 },
    feedbackSecondaryButton: { minHeight: 44, paddingVertical: 10, paddingHorizontal: 16, borderRadius: 12, backgroundColor: colors.primaryLight, alignItems: 'center', justifyContent: 'center' },
    feedbackSecondaryButtonLabel: { color: colors.primary, fontWeight: '700', fontSize: 14 },
    feedbackThanks: { color: colors.text, fontSize: 13, lineHeight: 19, marginBottom: 12 },
    feedbackError: { color: colors.danger, marginTop: 8, fontSize: 13 },
  }));
}

export function renderUserIdentity(styles: any, colors: any, user: User, t: Translate = english) {
  return (
    <View style={styles.identity}>
      <View style={styles.avatar}>
        <Text style={styles.avatarText}>{user.name.charAt(0).toUpperCase()}</Text>
      </View>
      <Text style={styles.name}>{user.name}</Text>
      {user.email && <Text style={styles.email}>{user.email}</Text>}
      <View style={styles.status}>
        {renderStatusBadge(colors, styles, user, t)}
      </View>
    </View>
  );
}

export function renderSendFeedbackSection(
  styles: any,
  colors: any,
  t: Translate = english,
  onToggle?: () => void,
  expanded?: boolean,
  onSubmit?: (feedback: string, email: string, category: FeedbackCategory, captchaAnswer: number) => Promise<void>,
  busy = false,
  signedOut = false,
) {
  const sectionStyle = {
    backgroundColor: bg(colors.surface),
    borderRadius: 8,
    paddingHorizontal: 16,
    borderWidth: 1,
    borderColor: line(colors.border),
    marginTop: signedOut ? 0 : 12,
    marginBottom: signedOut ? 12 : 0,
  };
  const headerStyle: ViewStyle = { minHeight: expanded ? 44 : 54, paddingVertical: expanded ? 0 : 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 };

  return (
    <View style={sectionStyle}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('sendFeedback')}
        accessibilityState={{ expanded: expanded === true, disabled: busy }}
        disabled={busy || !onToggle}
        onPress={onToggle}
        style={headerStyle}
      >
        <MessageSquare color={fg(colors.primary)} size={17} />
        <View style={{ flex: 1 }}>
          <Text accessibilityRole="header" style={styles.sectionTitle}>{t('sendFeedback')}</Text>
          {!expanded && <Text style={{ color: fg(colors.muted), fontSize: 10, marginTop: 4 }}>{t('sendFeedbackHint')}</Text>}
        </View>
        <ChevronDown color={fg(colors.muted)} size={16} style={{ transform: [{ rotate: expanded ? '180deg' : '0deg' }] }} />
      </Pressable>
      {expanded && (
        <View style={{ paddingBottom: 16 }}>
          <FeedbackForm
            styles={getFeedbackStyles(colors)}
            colors={colors}
            t={t}
            onSubmit={onSubmit!}
          />
        </View>
      )}
    </View>
  );
}