import { Alert, Linking, Platform } from 'react-native';

export type SaiApp = {
  /** Not translated. */
  name: string;
  url: string;
  /** The URL scheme and Android package are in that app's app.json; the App Store id is in its eas.json. */
  scheme: string;
  androidPackage: string;
  appStoreId: string;
};

const TEXT: Record<string, { missing: string; message: string; web: string; install: string; cancel: string }> = {
  en: { missing: '{name} is not installed', message: 'Open the web version, or install the app?', web: 'Open web version', install: 'Install app', cancel: 'Cancel' },
  es: { missing: '{name} no está instalada', message: '¿Abrir la versión web o instalar la aplicación?', web: 'Abrir versión web', install: 'Instalar aplicación', cancel: 'Cancelar' },
  fr: { missing: '{name} n’est pas installée', message: 'Ouvrir la version web ou installer l’application ?', web: 'Ouvrir la version web', install: 'Installer l’application', cancel: 'Annuler' },
  hi: { missing: '{name} इंस्टॉल नहीं है', message: 'वेब संस्करण खोलें या ऐप इंस्टॉल करें?', web: 'वेब संस्करण खोलें', install: 'ऐप इंस्टॉल करें', cancel: 'रद्द करें' },
  it: { missing: '{name} non è installata', message: 'Aprire la versione web o installare l’app?', web: 'Apri la versione web', install: 'Installa l’app', cancel: 'Annulla' },
  ru: { missing: 'Приложение {name} не установлено', message: 'Открыть веб-версию или установить приложение?', web: 'Открыть веб-версию', install: 'Установить', cancel: 'Отмена' },
  ta: { missing: '{name} நிறுவப்படவில்லை', message: 'இணையப் பதிப்பைத் திறக்கவா, அல்லது செயலியை நிறுவவா?', web: 'இணையப் பதிப்பைத் திற', install: 'செயலியை நிறுவு', cancel: 'ரத்துசெய்' },
  te: { missing: '{name} ఇన్‌స్టాల్ చేయబడలేదు', message: 'వెబ్ వెర్షన్ తెరవాలా, లేదా యాప్ ఇన్‌స్టాల్ చేయాలా?', web: 'వెబ్ వెర్షన్ తెరవండి', install: 'యాప్ ఇన్‌స్టాల్ చేయండి', cancel: 'రద్దు చేయి' },
};

const storeUrl = (app: SaiApp) => Platform.OS === 'ios'
  ? `https://apps.apple.com/app/id${app.appStoreId}`
  : `https://play.google.com/store/apps/details?id=${app.androidPackage}`;

/**
 * On a phone, opens the installed app, and asks what to do when there is none.
 * A browser cannot tell what is installed, so the web version of this app opens the web version.
 */
export async function openSaiApp(app: SaiApp, locale: string): Promise<void> {
  if (Platform.OS === 'web') {
    await Linking.openURL(app.url);
    return;
  }
  try {
    // Rejects when no installed app handles the scheme. Unlike canOpenURL, it needs no native declarations.
    await Linking.openURL(`${app.scheme}://`);
  } catch {
    const text = TEXT[locale.split('-')[0]] ?? TEXT.en;
    Alert.alert(text.missing.replace('{name}', app.name), text.message, [
      { text: text.web, onPress: () => void Linking.openURL(app.url) },
      { text: text.install, onPress: () => void Linking.openURL(storeUrl(app)) },
      { text: text.cancel, style: 'cancel' },
    ], { cancelable: true });
  }
}
