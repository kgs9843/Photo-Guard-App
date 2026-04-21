import NetInfo from "@react-native-community/netinfo";
import { WifiOff } from "lucide-react-native";
import { File, Paths } from "expo-file-system";
import * as MediaLibrary from "expo-media-library";
import * as Sharing from "expo-sharing";
import { StatusBar } from "expo-status-bar";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  Linking,
  Platform,
  StyleSheet,
  Text,
  ToastAndroid,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { WebView } from "react-native-webview";
import type {
  WebViewMessageEvent,
  WebViewNavigation,
} from "react-native-webview";

const APP_URL = "https://photo-guard.netlify.app/";

const RN_MESSAGE_SAVE_IMAGE = "PHOTO_GUARD_SAVE_IMAGE" as const;
const RN_MESSAGE_SHARE = "PHOTO_GUARD_SHARE" as const;

type PhotoGuardBridgeSave = {
  type: typeof RN_MESSAGE_SAVE_IMAGE;
  base64: string;
  filename: string;
  mimeType?: string;
};

type PhotoGuardBridgeShare = {
  type: typeof RN_MESSAGE_SHARE;
  base64: string;
  filename: string;
  mimeType?: string;
  title?: string;
  text?: string;
};

type PhotoGuardBridgeMessage = PhotoGuardBridgeSave | PhotoGuardBridgeShare;

const sanitizeFilename = (name: string) => {
  const trimmed = name.trim().replace(/[\\/:*?"<>|]+/g, "_");
  return trimmed.length > 0 ? trimmed : `photo-${Date.now()}.jpg`;
};

const guessExtensionFromMime = (mime: string | undefined) => {
  const m = (mime ?? "").toLowerCase();
  if (m.includes("png")) return "png";
  if (m.includes("webp")) return "webp";
  if (m.includes("jpeg") || m.includes("jpg")) return "jpg";
  return "bin";
};

const ensureExtension = (filename: string, mime: string | undefined) => {
  if (/\.[a-z0-9]{2,8}$/i.test(filename)) return filename;
  const ext = guessExtensionFromMime(mime);
  return `${filename}.${ext}`;
};

const writeBase64ToCacheFile = async (args: {
  base64: string;
  filename: string;
  mimeType?: string;
}) => {
  const safeName = ensureExtension(
    sanitizeFilename(args.filename),
    args.mimeType,
  );
  const file = new File(Paths.cache, `photoguard-${Date.now()}-${safeName}`);
  file.write(args.base64, { encoding: "base64" });
  return file.uri;
};

const isLikelyNetworkErrorText = (text: string) => {
  const t = text.toLowerCase();
  return (
    t.includes("net::") ||
    t.includes("network") ||
    t.includes("internet") ||
    t.includes("offline") ||
    t.includes("failed to connect") ||
    t.includes("connection") ||
    t.includes("timed out") ||
    t.includes("timeout") ||
    t.includes("unreachable") ||
    t.includes("name not resolved") ||
    t.includes("dns")
  );
};

const showToast = (message: string) => {
  try {
    if (Platform.OS === "android") {
      ToastAndroid.show(message, ToastAndroid.SHORT);
      return;
    }

    Alert.alert("", message);
  } catch {
    // ignore
  }
};

export default function App() {
  const webViewRef = useRef<WebView>(null);
  const [canGoBack, setCanGoBack] = useState(false);
  const [showOfflineUi, setShowOfflineUi] = useState(false);
  const [forceOfflineUi, setForceOfflineUi] = useState(false);

  const externalSchemes = useMemo(
    () => ["mailto:", "tel:", "sms:", "intent:", "market:"],
    [],
  );

  useEffect(() => {
    let mounted = true;

    const applyState = (online: boolean) => {
      if (!mounted) return;
      if (!online) {
        setShowOfflineUi(true);
        return;
      }

      if (!forceOfflineUi) {
        setShowOfflineUi(false);
      }
    };

    void (async () => {
      try {
        const state = await NetInfo.fetch();
        applyState(
          Boolean(state.isConnected) && state.isInternetReachable !== false,
        );
      } catch {
        applyState(true);
      }
    })();

    const unsubscribe = NetInfo.addEventListener((state) => {
      try {
        applyState(
          Boolean(state.isConnected) && state.isInternetReachable !== false,
        );
      } catch {
        // ignore
      }
    });

    return () => {
      mounted = false;
      unsubscribe();
    };
  }, [forceOfflineUi]);

  useEffect(() => {
    if (Platform.OS !== "android") return;

    const subscription = BackHandler.addEventListener(
      "hardwareBackPress",
      () => {
        if (showOfflineUi) return false;
        if (!canGoBack) return false;
        try {
          webViewRef.current?.goBack();
          return true;
        } catch {
          return false;
        }
      },
    );

    return () => subscription.remove();
  }, [canGoBack, showOfflineUi]);

  const handleReloadWebView = useCallback(() => {
    try {
      webViewRef.current?.reload();
    } catch {
      // ignore
    }
  }, []);

  const handleRetry = useCallback(async () => {
    try {
      const state = await NetInfo.fetch();
      const online =
        Boolean(state.isConnected) && state.isInternetReachable !== false;

      if (!online) {
        showToast("아직 인터넷에 연결되지 않았어요.");
        return;
      }

      setForceOfflineUi(false);
      setShowOfflineUi(false);
      handleReloadWebView();
    } catch {
      showToast("연결 상태를 확인하지 못했어요. 잠시 후 다시 시도해주세요.");
    }
  }, [handleReloadWebView]);

  const handleNavigationStateChange = useCallback(
    (navState: WebViewNavigation) => {
      setCanGoBack(Boolean(navState.canGoBack));
    },
    [],
  );

  const handleShouldStartLoadWithRequest = useCallback(
    (request: { url: string }) => {
      const url = request.url ?? "";

      if (externalSchemes.some((s) => url.startsWith(s))) {
        try {
          void Linking.openURL(url);
        } catch {
          // ignore
        }
        return false;
      }

      if (
        url.startsWith("http://") ||
        url.startsWith("https://") ||
        url === "about:blank"
      ) {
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

  const handlePhotoGuardBridgeMessage = useCallback(
    async (payload: PhotoGuardBridgeMessage) => {
      try {
        if (payload.type === RN_MESSAGE_SAVE_IMAGE) {
          const uri = await writeBase64ToCacheFile({
            base64: payload.base64,
            filename: payload.filename,
            mimeType: payload.mimeType,
          });

          const perm = await MediaLibrary.requestPermissionsAsync(false, [
            "photo",
            "video",
          ]);
          if (perm.status !== "granted") {
            showToast("사진 저장 권한이 필요해요.");
            return;
          }

          await MediaLibrary.saveToLibraryAsync(uri);
          showToast("사진을 저장했어요.");
          return;
        }

        if (payload.type === RN_MESSAGE_SHARE) {
          const uri = await writeBase64ToCacheFile({
            base64: payload.base64,
            filename: payload.filename,
            mimeType: payload.mimeType,
          });

          const available = await Sharing.isAvailableAsync();
          if (!available) {
            showToast("이 기기에서 공유 기능을 사용할 수 없어요.");
            return;
          }

          await Sharing.shareAsync(uri, {
            mimeType: payload.mimeType || "image/jpeg",
            dialogTitle: payload.title || payload.text || "공유",
            UTI: payload.mimeType?.includes("png")
              ? "public.png"
              : "public.jpeg",
          });
          return;
        }
      } catch (e) {
        const message = e instanceof Error ? e.message : "unknown error";
        showToast(`처리에 실패했어요: ${message}`);
      }
    },
    [],
  );

  const handleWebViewMessage = useCallback(
    (event: WebViewMessageEvent) => {
      try {
        const raw = event.nativeEvent.data;
        if (!raw) return;

        const parsed = JSON.parse(raw) as Partial<PhotoGuardBridgeMessage>;
        if (parsed.type === RN_MESSAGE_SAVE_IMAGE) {
          if (
            typeof parsed.base64 !== "string" ||
            typeof parsed.filename !== "string"
          ) {
            return;
          }
          void handlePhotoGuardBridgeMessage({
            type: RN_MESSAGE_SAVE_IMAGE,
            base64: parsed.base64,
            filename: parsed.filename,
            mimeType:
              typeof parsed.mimeType === "string" ? parsed.mimeType : undefined,
          });
          return;
        }

        if (parsed.type === RN_MESSAGE_SHARE) {
          if (
            typeof parsed.base64 !== "string" ||
            typeof parsed.filename !== "string"
          ) {
            return;
          }
          void handlePhotoGuardBridgeMessage({
            type: RN_MESSAGE_SHARE,
            base64: parsed.base64,
            filename: parsed.filename,
            mimeType:
              typeof parsed.mimeType === "string" ? parsed.mimeType : undefined,
            title: typeof parsed.title === "string" ? parsed.title : undefined,
            text: typeof parsed.text === "string" ? parsed.text : undefined,
          });
        }
      } catch {
        // ignore non-JSON messages
      }
    },
    [handlePhotoGuardBridgeMessage],
  );

  const renderLoading = useCallback(() => {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#0050CB" />
        <Text style={styles.loadingText}>로딩 중…</Text>
      </View>
    );
  }, []);

  return (
    <SafeAreaProvider>
      <SafeAreaView style={styles.container} edges={["top", "left", "right"]}>
        <StatusBar style="dark" />

        {showOfflineUi ? (
          <View style={styles.offlineRoot}>
            <View style={styles.offlineContent}>
              <View style={styles.illustrationOuter}>
                <View style={styles.illustrationInner}>
                  <WifiOff size={56} color="#727687" strokeWidth={2} />
                </View>
                <View style={styles.badge}>
                  <Text style={styles.badgeIcon}>!</Text>
                </View>
              </View>

              <View style={styles.copy}>
                <Text style={styles.title}>인터넷 연결을 확인해주세요</Text>
                <Text style={styles.body}>
                  네트워크 연결이 원활하지 않아{"\n"}정보를 불러올 수 없습니다.
                </Text>
              </View>

              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="다시 시도하기"
                onPress={() => void handleRetry()}
                style={styles.primaryButton}
                activeOpacity={0.9}
              >
                <Text style={styles.primaryButtonText}>다시 시도하기</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : (
          <WebView
            ref={webViewRef}
            source={{ uri: APP_URL }}
            style={styles.webview}
            startInLoadingState
            renderLoading={renderLoading}
            onMessage={handleWebViewMessage}
            onNavigationStateChange={handleNavigationStateChange}
            onError={(syntheticEvent) => {
              try {
                const { nativeEvent } = syntheticEvent;
                const desc = nativeEvent.description ?? "";
                if (isLikelyNetworkErrorText(desc)) {
                  setForceOfflineUi(true);
                  setShowOfflineUi(true);
                }
              } catch {
                // ignore
              }
            }}
            onHttpError={(syntheticEvent) => {
              try {
                const { nativeEvent } = syntheticEvent;
                if (nativeEvent.statusCode >= 500) {
                  setForceOfflineUi(true);
                  setShowOfflineUi(true);
                }
              } catch {
                // ignore
              }
            }}
            onShouldStartLoadWithRequest={handleShouldStartLoadWithRequest}
            allowsInlineMediaPlayback
            mediaPlaybackRequiresUserAction={false}
            {...(Platform.OS === "android"
              ? {
                  onRenderProcessGone: () => {
                    try {
                      setForceOfflineUi(true);
                      setShowOfflineUi(true);
                    } catch {
                      // ignore
                    }
                  },
                }
              : {})}
          />
        )}
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#F7F9FC",
  },
  webview: {
    flex: 1,
    backgroundColor: "#F7F9FC",
  },
  loadingContainer: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#F7F9FC",
  },
  loadingText: {
    marginTop: 12,
    fontSize: 14,
    color: "#191C1E",
    fontWeight: "500",
  },
  offlineRoot: {
    flex: 1,
    backgroundColor: "#F7F9FC",
  },
  offlineContent: {
    flex: 1,
    paddingHorizontal: 24,
    paddingBottom: 48,
    alignItems: "center",
    justifyContent: "center",
    maxWidth: 520,
    width: "100%",
    alignSelf: "center",
  },
  illustrationOuter: {
    width: 160,
    height: 160,
    marginBottom: 40,
    alignItems: "center",
    justifyContent: "center",
  },
  illustrationInner: {
    width: 112,
    height: 112,
    borderRadius: 999,
    backgroundColor: "#E0E3E6",
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000",
    shadowOpacity: 0.06,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  badge: {
    position: "absolute",
    right: 18,
    bottom: 10,
    width: 40,
    height: 40,
    borderRadius: 999,
    backgroundColor: "#CC4204",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 4,
    borderColor: "#F7F9FC",
  },
  badgeIcon: {
    color: "#FFF6F4",
    fontSize: 18,
    fontWeight: "800",
  },
  copy: {
    width: "100%",
    alignItems: "center",
    marginBottom: 48,
  },
  title: {
    fontSize: 24,
    fontWeight: "800",
    color: "#191C1E",
    textAlign: "center",
    marginBottom: 12,
    letterSpacing: -0.2,
  },
  body: {
    fontSize: 16,
    lineHeight: 26,
    color: "#424656",
    textAlign: "center",
  },
  primaryButton: {
    width: "100%",
    borderRadius: 24,
    paddingVertical: 16,
    paddingHorizontal: 24,
    backgroundColor: "#0066FF",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#0050CB",
    shadowOpacity: 0.28,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 6,
  },
  primaryButtonIcon: {
    color: "#FFFFFF",
    fontSize: 18,
    fontWeight: "800",
    marginRight: 10,
  },
  primaryButtonText: {
    color: "#FFFFFF",
    fontSize: 16,
    fontWeight: "800",
  },
});
