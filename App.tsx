import { StatusBar } from 'expo-status-bar';
import * as Camera from 'expo-camera';
import * as MediaLibrary from 'expo-media-library';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  Linking,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';
import type { WebViewNavigation } from 'react-native-webview';

type AppError =
  | { kind: 'webview'; message: string; code?: number }
  | { kind: 'permissions'; message: string };

const APP_URL = 'https://photo-guard.netlify.app/';

export default function App() {
  const webViewRef = useRef<WebView>(null);
  const [canGoBack, setCanGoBack] = useState(false);
  const [error, setError] = useState<AppError | null>(null);
  const [, requestCameraPermission] = Camera.useCameraPermissions();

  const externalSchemes = useMemo(() => ['mailto:', 'tel:', 'sms:', 'intent:', 'market:'], []);

  const requestRequiredPermissions = useCallback(async () => {
    if (Platform.OS === 'web') return;

    try {
      const cameraRes = await requestCameraPermission();
      const mediaRes = await MediaLibrary.requestPermissionsAsync(false, ['photo', 'video']);

      const allGranted =
        cameraRes.status === 'granted' && mediaRes.status === 'granted';

      if (!allGranted) {
        setError({
          kind: 'permissions',
          message:
            '카메라/마이크/사진 권한이 거부되어 일부 기능(촬영/업로드)이 동작하지 않을 수 있어요. 설정에서 권한을 허용해주세요.',
        });
      }
    } catch (e) {
      const message = e instanceof Error ? e.message : '알 수 없는 오류';
      setError({
        kind: 'permissions',
        message: `권한 요청 중 오류가 발생했어요: ${message}`,
      });
    }
  }, []);

  useEffect(() => {
    void requestRequiredPermissions();
  }, [requestRequiredPermissions]);

  useEffect(() => {
    if (Platform.OS !== 'android') return;

    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!canGoBack) return false;
      try {
        webViewRef.current?.goBack();
        return true;
      } catch {
        return false;
      }
    });

    return () => subscription.remove();
  }, [canGoBack]);

  const handleReload = useCallback(() => {
    setError(null);
    try {
      webViewRef.current?.reload();
    } catch {
      // ignore
    }
  }, []);

  const handleNavigationStateChange = useCallback((navState: WebViewNavigation) => {
    setCanGoBack(Boolean(navState.canGoBack));
  }, []);

  const handleShouldStartLoadWithRequest = useCallback(
    (request: { url: string }) => {
      const url = request.url ?? '';

      if (externalSchemes.some((s) => url.startsWith(s))) {
        try {
          void Linking.openURL(url);
        } catch {
          // ignore
        }
        return false;
      }

      if (url.startsWith('http://') || url.startsWith('https://') || url === 'about:blank') {
        return true;
      }

      try {
        void Linking.openURL(url);
      } catch {
        // ignore
      }
      return false;
    },
    [externalSchemes],
  );

  const renderLoading = useCallback(() => {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" />
        <Text style={styles.loadingText}>로딩 중…</Text>
      </View>
    );
  }, []);

  const renderError = useCallback(
    (_errorDomain: string | undefined, errorCode: number, errorDesc: string) => {
      setError({ kind: 'webview', message: errorDesc, code: errorCode });
      return (
        <View style={styles.errorContainer}>
          <Text style={styles.errorTitle}>페이지를 불러오지 못했어요</Text>
          <Text style={styles.errorMessage}>{errorDesc}</Text>
          <TouchableOpacity accessibilityRole="button" onPress={handleReload} style={styles.button}>
            <Text style={styles.buttonText}>다시 시도</Text>
          </TouchableOpacity>
        </View>
      );
    },
    [handleReload],
  );

  return (
    <SafeAreaProvider>
      <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
        <StatusBar style="auto" />

        <WebView
          ref={webViewRef}
          source={{ uri: APP_URL }}
          style={styles.webview}
          startInLoadingState
          renderLoading={renderLoading}
          renderError={renderError}
          onNavigationStateChange={handleNavigationStateChange}
          onError={(syntheticEvent) => {
            try {
              const { nativeEvent } = syntheticEvent;
              setError({ kind: 'webview', message: nativeEvent.description, code: nativeEvent.code });
            } catch {
              setError({ kind: 'webview', message: 'WebView 오류가 발생했어요.' });
            }
          }}
          onHttpError={(syntheticEvent) => {
            try {
              const { nativeEvent } = syntheticEvent;
              setError({
                kind: 'webview',
                message: `HTTP ${nativeEvent.statusCode} 응답으로 페이지를 불러오지 못했어요.`,
                code: nativeEvent.statusCode,
              });
            } catch {
              setError({ kind: 'webview', message: 'HTTP 오류가 발생했어요.' });
            }
          }}
          onShouldStartLoadWithRequest={handleShouldStartLoadWithRequest}
          allowsInlineMediaPlayback
          mediaPlaybackRequiresUserAction={false}
        />

        {error ? (
          <View pointerEvents="box-none" style={styles.overlay}>
            <View style={styles.overlayCard}>
              <Text style={styles.overlayTitle}>
                {error.kind === 'permissions' ? '권한 필요' : '연결 오류'}
              </Text>
              <Text style={styles.overlayBody}>{error.message}</Text>
              <View style={styles.overlayActions}>
                {error.kind === 'webview' ? (
                  <TouchableOpacity
                    accessibilityRole="button"
                    onPress={handleReload}
                    style={styles.button}
                  >
                    <Text style={styles.buttonText}>새로고침</Text>
                  </TouchableOpacity>
                ) : null}
                <TouchableOpacity
                  accessibilityRole="button"
                  onPress={() => setError(null)}
                  style={[styles.button, styles.buttonSecondary]}
                >
                  <Text style={[styles.buttonText, styles.buttonTextSecondary]}>닫기</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        ) : null}
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#ffffff',
  },
  webview: {
    flex: 1,
    backgroundColor: '#ffffff',
  },
  loadingContainer: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#ffffff',
  },
  loadingText: {
    marginTop: 12,
    fontSize: 14,
    color: '#111827',
  },
  errorContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    backgroundColor: '#ffffff',
  },
  errorTitle: {
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 8,
    color: '#111827',
  },
  errorMessage: {
    fontSize: 14,
    color: '#374151',
    textAlign: 'center',
    marginBottom: 16,
  },
  overlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'flex-end',
    padding: 16,
  },
  overlayCard: {
    width: '100%',
    borderRadius: 16,
    padding: 16,
    backgroundColor: 'rgba(255,255,255,0.98)',
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  overlayTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#111827',
    marginBottom: 6,
  },
  overlayBody: {
    fontSize: 13,
    color: '#374151',
    lineHeight: 18,
    marginBottom: 12,
  },
  overlayActions: {
    flexDirection: 'row',
    gap: 10,
    justifyContent: 'flex-end',
  },
  button: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: '#111827',
  },
  buttonSecondary: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  buttonText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '600',
  },
  buttonTextSecondary: {
    color: '#111827',
  },
});
