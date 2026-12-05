export type Locale = 'ru' | 'en';

/** All user-visible strings live here. Both locales must define the same keys (checked in tests). */
export const MESSAGES = {
  en: {
    'nav.home': 'Home',
    'nav.versions': 'Versions',
    'nav.profiles': 'Profiles',
    'nav.mods': 'Mods',
    'nav.backups': 'Backups',
    'nav.logs': 'Logs',
    'nav.settings': 'Settings',
    'button.play': 'Play',
    'button.install': 'Install',
    'status.downloading': 'Downloading…',
    'status.checking': 'Checking…',
    'status.running': 'Game running',
    'error.java-missing': 'Java was not found. Install Java 17 or newer, or choose the executable in profile settings.',
    'error.java-too-old': 'The selected Java is too old for this game version. Install a newer Java.',
    'error.profile-busy': 'This profile is already in use by another launcher action.',
    'error.untrusted-url': 'The download address is not an allowed GitHub HTTPS address.',
    'error.unsafe-archive-entry': 'The archive contains an unsafe path and was rejected.',
    'error.archive-limit-exceeded': 'The archive is larger than the allowed limit and was rejected.',
    'error.invalid-config': 'The settings file is damaged or from an unsupported version. A backup was kept.',
    'update.deb-command': 'Download the new .deb from Releases, then run: sudo apt install ./<file>.deb',
    'update.manual': 'Automatic updates are not available for this install. Download the latest release manually.',
    'update.prerelease-skipped': 'A prerelease is available. Enable the prerelease channel to see it.',
  },
  ru: {
    'nav.home': 'Главная',
    'nav.versions': 'Версии',
    'nav.profiles': 'Профили',
    'nav.mods': 'Моды',
    'nav.backups': 'Резервные копии',
    'nav.logs': 'Логи',
    'nav.settings': 'Настройки',
    'button.play': 'Играть',
    'button.install': 'Установить',
    'status.downloading': 'Скачивание…',
    'status.checking': 'Проверка…',
    'status.running': 'Игра запущена',
    'error.java-missing': 'Java не найдена. Установите Java 17 или новее либо выберите исполняемый файл в настройках профиля.',
    'error.java-too-old': 'Выбранная Java слишком старая для этой версии игры. Установите более новую Java.',
    'error.profile-busy': 'Этот профиль уже занят другой операцией лаунчера.',
    'error.untrusted-url': 'Адрес загрузки не является разрешённым HTTPS-адресом GitHub.',
    'error.unsafe-archive-entry': 'Архив содержит небезопасный путь и был отклонён.',
    'error.archive-limit-exceeded': 'Архив превышает допустимый размер и был отклонён.',
    'error.invalid-config': 'Файл настроек повреждён или из неподдерживаемой версии. Резервная копия сохранена.',
    'update.deb-command': 'Скачайте новый .deb со страницы Releases и выполните: sudo apt install ./<файл>.deb',
    'update.manual': 'Автообновление для этой установки недоступно. Скачайте последний релиз вручную.',
    'update.prerelease-skipped': 'Доступна предварительная версия. Включите канал prerelease, чтобы её увидеть.',
  },
} as const;

export type MessageKey = keyof (typeof MESSAGES)['en'];

export function detectLocale(languages: readonly string[]): Locale {
  for (const tag of languages) {
    const base = tag.toLowerCase().split(/[-_]/)[0];
    if (base === 'ru') return 'ru';
    if (base === 'en') return 'en';
  }
  return 'en';
}

export function translate(locale: Locale, key: MessageKey): string {
  return MESSAGES[locale][key];
}
