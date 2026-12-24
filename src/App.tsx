// Airgap: https://github.com/xmpuspus/airgap
// Copyright 2026 Xavier Puspus. MIT license.
import React, {useEffect, useState} from 'react';
import {
  Image,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import {NavigationContainer} from '@react-navigation/native';
import {createNativeStackNavigator} from '@react-navigation/native-stack';
import {SafeAreaProvider} from 'react-native-safe-area-context';
import {COLORS, SPACING, TYPOGRAPHY} from './constants/theme';
import {brand, features} from './config/loader';
import {showsOutbox} from './utils/appChrome';
import {connectivityService} from './services/connectivityService';
import {
  startSyncScheduler,
  stopSyncScheduler,
  loadBundleIntoKnowledge,
} from './services/syncService';
import {modelManager} from './services/modelManager';
import {startTelemetryFlusher} from './services/telemetry';
import {ErrorBoundary} from './components/common/ErrorBoundary';
import ChatScreen from './screens/ChatScreen';
import OnboardingScreen from './screens/OnboardingScreen';
import SettingsScreen from './screens/SettingsScreen';
import OutboxScreen from './screens/OutboxScreen';
import {StalenessChip} from './components/common/StalenessChip';
import {getSecureStore, initializeSecureStorage} from './services/secureStorage';
import {getHeaderLayout} from './utils/responsiveLayout';

const Stack = createNativeStackNavigator();

// The Outbox and Settings buttons, with the margins of the header.
const HEADER_ACTIONS_WIDTH = 184;
const TABLET_WIDTH = 600;

function HeaderTitle() {
  const {width, fontScale} = useWindowDimensions();
  const compact = getHeaderLayout(width, fontScale) === 'compact';
  // The status can be a warning, so on an iPhone the company name makes room for it.
  const showsCompany = Platform.OS !== 'ios' || width >= TABLET_WIDTH;

  return (
    <View
      style={[
        headerStyles.titleRow,
        compact && headerStyles.titleRowCompact,
        // iOS lets the title run under the two buttons.
        Platform.OS === 'ios' && {maxWidth: width - HEADER_ACTIONS_WIDTH},
      ]}>
      {!compact && (
        <View style={headerStyles.avatarRing}>
          <Image
            source={require('../assets/images/airgap-avatar.png')}
            style={headerStyles.avatarImage}
            resizeMode="cover"
          />
        </View>
      )}
      <View style={headerStyles.titleCopy}>
        <Text
          style={headerStyles.botName}
          numberOfLines={1}
          maxFontSizeMultiplier={compact ? 1.4 : undefined}>
          {brand.botName}
        </Text>
        {!compact && (
          <View style={headerStyles.subRow}>
            {showsCompany && (
              <>
                <Text style={headerStyles.brandLabel} numberOfLines={1}>
                  {brand.name}
                </Text>
                <View style={headerStyles.subDivider} />
              </>
            )}
            <StalenessChip />
          </View>
        )}
      </View>
    </View>
  );
}

function SettingsButton({onPress, compact}: {onPress: () => void; compact: boolean}) {
  return (
    <TouchableOpacity
      onPress={onPress}
      hitSlop={{top: 12, bottom: 12, left: 12, right: 12}}
      accessibilityLabel="Open settings"
      accessibilityRole="button"
      style={[headerStyles.outboxButton, compact && headerStyles.outboxButtonCompact]}>
      <Text
        style={headerStyles.outboxText}
        numberOfLines={1}
        maxFontSizeMultiplier={compact ? 1 : undefined}>
        Settings
      </Text>
    </TouchableOpacity>
  );
}

function HeaderActions({onOutbox, onSettings}: {onOutbox: () => void; onSettings: () => void}) {
  const {width, fontScale} = useWindowDimensions();
  const compact = getHeaderLayout(width, fontScale) === 'compact';

  return (
    <View style={[headerStyles.actions, compact && headerStyles.actionsCompact]}>
      {showsOutbox(features) && (
        <TouchableOpacity
          style={[headerStyles.outboxButton, compact && headerStyles.outboxButtonCompact]}
          onPress={onOutbox}
          accessibilityLabel="Open Outbox"
          accessibilityRole="button">
          <Text
            style={headerStyles.outboxText}
            numberOfLines={1}
            maxFontSizeMultiplier={compact ? 1 : undefined}>
            Outbox
          </Text>
        </TouchableOpacity>
      )}
      <SettingsButton onPress={onSettings} compact={compact} />
    </View>
  );
}

export default function App() {
  const [hasOnboarded, setHasOnboarded] = useState<boolean | null>(null);
  const [startupError, setStartupError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    async function startApplication() {
      try {
        await initializeSecureStorage();
        if (!active) return;

        const onboarded = getSecureStore('app-state').getBoolean('has_onboarded') ?? false;
        setHasOnboarded(onboarded);

        await loadBundleIntoKnowledge().catch(() => undefined);
        if (!active) return;

        startSyncScheduler();
        startTelemetryFlusher();
        modelManager.checkForUpdate().catch(() => undefined);
      } catch {
        if (active) {
          setStartupError(
            `Secure storage is unavailable. Unlock the device and restart ${brand.name}.`,
          );
        }
      }
    }

    startApplication();
    return () => {
      active = false;
      stopSyncScheduler();
      connectivityService.destroy();
    };
  }, []);

  const completeOnboarding = () => {
    getSecureStore('app-state').set('has_onboarded', true);
    setHasOnboarded(true);
  };

  if (startupError) {
    return (
      <SafeAreaProvider>
        <View style={startupStyles.screen} accessibilityRole="alert">
          <Text style={startupStyles.title}>{brand.name} could not start</Text>
          <Text style={startupStyles.message}>{startupError}</Text>
        </View>
      </SafeAreaProvider>
    );
  }

  if (hasOnboarded === null) return null;

  return (
    <ErrorBoundary>
      <SafeAreaProvider>
        <NavigationContainer>
          <Stack.Navigator
            initialRouteName={hasOnboarded ? 'Chat' : 'Onboarding'}
            screenOptions={{
              headerStyle: {backgroundColor: '#0B1F33'},
              headerTintColor: COLORS.textInverse,
              headerTitleStyle: {fontWeight: '600'},
              headerShadowVisible: false,
              // On iOS the clock follows the navigator, and each screen is dark at the top.
              statusBarStyle: 'light',
            }}>
            <Stack.Screen name="Onboarding" options={{headerShown: false}}>
              {(props: any) => <OnboardingScreen {...props} onComplete={completeOnboarding} />}
            </Stack.Screen>
            <Stack.Screen
              name="Chat"
              component={ChatScreen as any}
              options={({navigation}: any) => {
                const actions = (
                  <HeaderActions
                    onOutbox={() => navigation.navigate('Outbox')}
                    onSettings={() => navigation.navigate('Settings')}
                  />
                );
                /* eslint-disable react/no-unstable-nested-components --
                 * The navigator calls these functions, not our render loop, so
                 * no component changes its type. */
                return {
                  headerTitle: () => <HeaderTitle />,
                  headerRight: () => actions,
                  // iOS 26 puts a light background behind the buttons, and their text is white.
                  unstable_headerRightItems: () => [
                    {type: 'custom', element: actions, hidesSharedBackground: true},
                  ],
                };
                /* eslint-enable react/no-unstable-nested-components */
              }}
            />
            <Stack.Screen
              name="Outbox"
              component={OutboxScreen as any}
              options={{title: 'Outbox', headerBackTitle: 'Back'}}
            />
            <Stack.Screen
              name="Settings"
              component={SettingsScreen as any}
              options={{
                title: 'Settings',
                headerBackTitle: 'Back',
              }}
            />
          </Stack.Navigator>
        </NavigationContainer>
      </SafeAreaProvider>
    </ErrorBoundary>
  );
}

const startupStyles = StyleSheet.create({
  screen: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACING.xl,
    backgroundColor: COLORS.background,
  },
  title: {
    ...TYPOGRAPHY.heading,
    color: COLORS.text,
    marginBottom: SPACING.sm,
    textAlign: 'center',
  },
  message: {
    ...TYPOGRAPHY.body,
    color: COLORS.textSecondary,
    textAlign: 'center',
  },
});

const headerStyles = StyleSheet.create({
  actions: {flexDirection: 'row', alignItems: 'center', gap: SPACING.xs},
  actionsCompact: {gap: 0},
  outboxButton: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: SPACING.sm,
  },
  outboxButtonCompact: {paddingHorizontal: SPACING.xs},
  outboxText: {...TYPOGRAPHY.caption, color: '#FFFFFF', fontWeight: '700'},
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  titleRowCompact: {flexShrink: 1},
  titleCopy: {flexShrink: 1},
  avatarRing: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: SPACING.sm,
    overflow: 'hidden',
  },
  avatarImage: {
    width: 28,
    height: 28,
    borderRadius: 14,
  },
  botName: {
    ...TYPOGRAPHY.title,
    fontSize: 17,
    color: COLORS.textInverse,
  },
  // The status next to the name stays whole, because it can be a warning.
  brandLabel: {
    ...TYPOGRAPHY.micro,
    flexShrink: 1,
    color: 'rgba(255,255,255,0.65)',
    marginTop: -1,
    letterSpacing: 0.3,
  },
  subRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  subDivider: {
    width: 1,
    height: 8,
    backgroundColor: 'rgba(255,255,255,0.25)',
    marginHorizontal: 6,
  },
});
