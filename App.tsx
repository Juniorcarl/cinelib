import 'react-native-gesture-handler';
import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { AppNavigator } from './src/app/navigation/AppNavigator';
import { runMigrations } from './src/database';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { SplashScreen } from './src/components/SplashScreen';
import { colors } from './src/theme';

export default function App() {
  const [ready, setReady] = useState(false); // database is ready
  const [splashDone, setSplashDone] = useState(false);

  useEffect(() => {
    runMigrations()
      .then(() => setReady(true))
      .catch(console.error);
  }, []);

  return (
    <SafeAreaProvider>
      <View style={{ flex: 1, backgroundColor: colors.background }}>
        {/* Don't show any screen until the tables exist */}
        {ready && <AppNavigator />}
        {!splashDone && <SplashScreen ready={ready} onFinish={() => setSplashDone(true)} />}
      </View>
    </SafeAreaProvider>
  );
}
