import 'react-native-gesture-handler';
import React, { useEffect, useState } from 'react';
import { AppNavigator } from './src/app/navigation/AppNavigator';
import { runMigrations } from './src/database';
import { SafeAreaProvider } from 'react-native-safe-area-context';

export default function App() {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    runMigrations()
      .then(() => setReady(true))
      .catch(console.error);
  }, []);

  // Don't render any screen until the tables exist
  if (!ready) {
    return null;
  }

  return (
    <SafeAreaProvider>
      <AppNavigator />
    </SafeAreaProvider>
  );
}