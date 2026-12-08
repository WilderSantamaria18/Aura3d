import type { SupportedLocale } from '../index';

type ExtraLocaleKey = Exclude<SupportedLocale, 'es' | 'en'>;

export interface LocaleDictionary {
  app: { title: string; tagline: string; welcome: string };
  header: {
    openPalette: string;
    quickstart: string;
    systemReq: string;
    shortcuts: string;
    admin: string;
    stats: string;
    language: string;
    es: string;
    en: string;
  };
  controls: {
    play: string;
    pause: string;
    next: string;
    previous: string;
    shuffle: string;
    repeat: string;
    equalizer: string;
    lyrics: string;
    volume: string;
  };
  equalizer: {
    title: string;
    subtitle: string;
    bypass: string;
    bypassActive: string;
    bypassInactive: string;
    reset: string;
    presets: string;
    preamp: string;
    close: string;
  };
  announcer: {
    nowPlaying: string;
    paused: string;
    stopped: string;
    eqPreset: string;
    eqBypassOn: string;
    eqBypassOff: string;
    visualizerMode: string;
    volume: string;
  };
  commandPalette: {
    placeholder: string;
    noResults: string;
    navigation: string;
    audio: string;
    presets: string;
    system: string;
    theme: string;
  };
  pwa: {
    offlineReady: string;
    updateAvailable: string;
  };
}

export const EXTRA_LOCALE_RESOURCES: Record<ExtraLocaleKey, LocaleDictionary> = {
  pt: {
    app: { title: 'Aura3D Studio', tagline: 'Visualizador de Áudio 3D e Reprodutor Musical', welcome: 'Bem-vindo ao Aura3D' },
    header: { openPalette: 'Paleta de comandos (Ctrl+K)', quickstart: 'Guia rápido', systemReq: 'Requisitos do sistema', shortcuts: 'Atalhos de teclado', admin: 'Painel Admin', stats: 'Estatísticas da sessão', language: 'Idioma', es: 'Espanhol', en: 'Inglês' },
    controls: { play: 'Reproduzir', pause: 'Pausar', next: 'Próxima faixa', previous: 'Faixa anterior', shuffle: 'Modo aleatório', repeat: 'Repetir', equalizer: 'Equalizador de áudio (E)', lyrics: 'Letras (L)', volume: 'Volume' },
    equalizer: { title: 'Equalizador de 10 Bandas', subtitle: 'Motor DSP Web Audio Pro', bypass: 'Bypass', bypassActive: 'Bypass ativado', bypassInactive: 'Bypass desativado', reset: 'Redefinir plano', presets: 'Predefinições', preamp: 'Pré-amp', close: 'Fechar equalizador' },
    announcer: { nowPlaying: 'Tocando agora: {{title}} por {{artist}}', paused: 'Reprodução pausada', stopped: 'Reprodução parada', eqPreset: 'Preset do equalizador alterado para {{preset}}', eqBypassOn: 'Equalizador em bypass', eqBypassOff: 'Equalizador ativado', visualizerMode: 'Visualizador alterado para {{mode}}', volume: 'Volume ajustado para {{volume}}%' },
    commandPalette: { placeholder: 'Digite um comando ou busque música...', noResults: 'Nenhum comando encontrado', navigation: 'Navegação', audio: 'Controles de áudio', presets: 'Presets visuais', system: 'Sistema', theme: 'Tema' },
    pwa: { offlineReady: 'App pronto para uso offline', updateAvailable: 'Nova versão disponível. Clique para atualizar.' },
  },
  fr: {
    app: { title: 'Aura3D Studio', tagline: 'Visualiseur Audio 3D et Lecteur Musical', welcome: 'Bienvenue dans Aura3D' },
    header: { openPalette: 'Palette de commandes (Ctrl+K)', quickstart: 'Guide rapide', systemReq: 'Configuration requise', shortcuts: 'Raccourcis clavier', admin: 'Administration', stats: 'Statistiques de session', language: 'Langue', es: 'Espagnol', en: 'Anglais' },
    controls: { play: 'Lecture', pause: 'Pause', next: 'Piste suivante', previous: 'Piste précédente', shuffle: 'Lecture aléatoire', repeat: 'Répéter', equalizer: 'Égaliseur audio (E)', lyrics: 'Paroles (L)', volume: 'Volume' },
    equalizer: { title: 'Égaliseur Studio 10 Bandes', subtitle: 'Moteur DSP Web Audio Pro', bypass: 'Bypass', bypassActive: 'Bypass activé', bypassInactive: 'Bypass désactivé', reset: 'Réinitialiser', presets: 'Préréglages', preamp: 'Préampli', close: 'Fermer l’égaliseur' },
    announcer: { nowPlaying: 'Lecture en cours : {{title}} par {{artist}}', paused: 'Lecture en pause', stopped: 'Lecture arrêtée', eqPreset: 'Préréglage égaliseur : {{preset}}', eqBypassOn: 'Égaliseur contourné', eqBypassOff: 'Égaliseur activé', visualizerMode: 'Visualiseur : {{mode}}', volume: 'Volume réglé à {{volume}}%' },
    commandPalette: { placeholder: 'Tapez une commande ou recherchez un titre...', noResults: 'Aucune commande correspondante', navigation: 'Navigation', audio: 'Contrôles audio', presets: 'Préréglages visuels', system: 'Système', theme: 'Thème' },
    pwa: { offlineReady: 'Application prête hors ligne', updateAvailable: 'Nouvelle version disponible. Cliquez pour actualiser.' },
  },
  de: {
    app: { title: 'Aura3D Studio', tagline: '3D-Audiovisualisierer & Musikplayer', welcome: 'Willkommen bei Aura3D' },
    header: { openPalette: 'Befehlspalette (Strg+K)', quickstart: 'Schnellstart', systemReq: 'Systemanforderungen', shortcuts: 'Tastenkürzel', admin: 'Admin-Dashboard', stats: 'Sitzungsstatistik', language: 'Sprache', es: 'Spanisch', en: 'Englisch' },
    controls: { play: 'Wiedergabe starten', pause: 'Wiedergabe pausieren', next: 'Nächster Titel', previous: 'Vorheriger Titel', shuffle: 'Zufallswiedergabe', repeat: 'Wiederholen', equalizer: 'Equalizer (E)', lyrics: 'Songtexte (L)', volume: 'Lautstärke' },
    equalizer: { title: '10-Band-Studio-Equalizer', subtitle: 'Web Audio DSP-Engine', bypass: 'Bypass', bypassActive: 'Bypass aktiv', bypassInactive: 'Bypass inaktiv', reset: 'Zurücksetzen', presets: 'Studio-Presets', preamp: 'Vorverstärker', close: 'Equalizer schließen' },
    announcer: { nowPlaying: 'Aktueller Titel: {{title}} von {{artist}}', paused: 'Wiedergabe pausiert', stopped: 'Wiedergabe gestoppt', eqPreset: 'Equalizer-Preset: {{preset}}', eqBypassOn: 'Equalizer umgangen', eqBypassOff: 'Equalizer aktiviert', visualizerMode: 'Visualisierer: {{mode}}', volume: 'Lautstärke auf {{volume}}% gesetzt' },
    commandPalette: { placeholder: 'Befehl eingeben oder Musik suchen...', noResults: 'Keine passenden Befehle gefunden', navigation: 'Navigation', audio: 'Audiosteuerung', presets: 'Visuelle Presets', system: 'System', theme: 'Design' },
    pwa: { offlineReady: 'App ist offline einsatzbereit', updateAvailable: 'Neue Version verfügbar. Zum Aktualisieren klicken.' },
  },
  it: {
    app: { title: 'Aura3D Studio', tagline: 'Visualizzatore Audio 3D e Lettore Musicale', welcome: 'Benvenuto in Aura3D' },
    header: { openPalette: 'Palette comandi (Ctrl+K)', quickstart: 'Guida rapida', systemReq: 'Requisiti di sistema', shortcuts: 'Scorciatoie da tastiera', admin: 'Pannello Admin', stats: 'Statistiche sessione', language: 'Lingua', es: 'Spagnolo', en: 'Inglese' },
    controls: { play: 'Riproduci', pause: 'Pausa', next: 'Brano successivo', previous: 'Brano precedente', shuffle: 'Riproduzione casuale', repeat: 'Ripeti', equalizer: 'Equalizzatore (E)', lyrics: 'Testi (L)', volume: 'Volume' },
    equalizer: { title: 'Equalizzatore Studio 10 Bande', subtitle: 'Motore DSP Web Audio Pro', bypass: 'Bypass', bypassActive: 'Bypass attivo', bypassInactive: 'Bypass disattivo', reset: 'Ripristina', presets: 'Preset Studio', preamp: 'Preamp', close: 'Chiudi equalizzatore' },
    announcer: { nowPlaying: 'In riproduzione: {{title}} di {{artist}}', paused: 'Riproduzione in pausa', stopped: 'Riproduzione interrotta', eqPreset: 'Preset equalizzatore: {{preset}}', eqBypassOn: 'Equalizzatore escluso', eqBypassOff: 'Equalizzatore attivo', visualizerMode: 'Visualizzatore: {{mode}}', volume: 'Volume regolato al {{volume}}%' },
    commandPalette: { placeholder: 'Scrivi un comando o cerca musica...', noResults: 'Nessun comando trovato', navigation: 'Navigazione', audio: 'Controlli audio', presets: 'Preset visivi', system: 'Sistema', theme: 'Tema' },
    pwa: { offlineReady: 'App pronta per l’uso offline', updateAvailable: 'Nuova versione disponibile. Clicca per aggiornare.' },
  },
  ja: {
    app: { title: 'Aura3D Studio', tagline: '次世代 3D オーディオビジュアライザー & 音楽プレーヤー', welcome: 'Aura3D へようこそ' },
    header: { openPalette: 'コマンドパレット (Ctrl+K)', quickstart: 'クイックガイド', systemReq: 'システム要件', shortcuts: 'キーボードショートカット', admin: '管理パネル', stats: '再生統計', language: '言語', es: 'スペイン語', en: '英語' },
    controls: { play: '再生', pause: '一時停止', next: '次の曲', previous: '前の曲', shuffle: 'シャッフル', repeat: 'リピート', equalizer: 'イコライザー (E)', lyrics: '歌詞 (L)', volume: '音量' },
    equalizer: { title: '10バンド スタジオイコライザー', subtitle: 'Web Audio DSP エンジン', bypass: 'バイパス', bypassActive: 'バイパス有効', bypassInactive: 'バイパス無効', reset: 'フラットに戻す', presets: 'プリセット', preamp: 'プリアンプ', close: 'イコライザーを閉じる' },
    announcer: { nowPlaying: '再生中: {{title}} / {{artist}}', paused: '一時停止中', stopped: '停止しました', eqPreset: 'EQプリセットを {{preset}} に変更', eqBypassOn: 'イコライザーをバイパス', eqBypassOff: 'イコライザーを有効化', visualizerMode: 'ビジュアライザー: {{mode}}', volume: '音量を {{volume}}% に調整' },
    commandPalette: { placeholder: 'コマンド入力または曲を検索...', noResults: '一致するコマンドがありません', navigation: 'ナビゲーション', audio: 'オーディオ操作', presets: 'ビジュアルプリセット', system: 'システム', theme: 'テーマ' },
    pwa: { offlineReady: 'オフライン再生の準備ができました', updateAvailable: '新しいバージョンがあります。クリックして更新。' },
  },
  ko: {
    app: { title: 'Aura3D Studio', tagline: '차세대 3D 오디오 비주얼라이저 및 뮤직 플레이어', welcome: 'Aura3D에 오신 것을 환영합니다' },
    header: { openPalette: '명령 팔레트 (Ctrl+K)', quickstart: '빠른 시작', systemReq: '시스템 요구 사항', shortcuts: '단축키', admin: '관리자 대시보드', stats: '청취 통계', language: '언어', es: '스페인어', en: '영어' },
    controls: { play: '재생', pause: '일시정지', next: '다음 곡', previous: '이전 곡', shuffle: '셔플', repeat: '반복', equalizer: '이퀄라이저 (E)', lyrics: '가사 (L)', volume: '볼륨' },
    equalizer: { title: '10밴드 스튜디오 이퀄라이저', subtitle: 'Web Audio DSP 엔진', bypass: '바이패스', bypassActive: '바이패스 켜짐', bypassInactive: '바이패스 꺼짐', reset: '초기화', presets: '프리셋', preamp: '프리앰프', close: '이퀄라이저 닫기' },
    announcer: { nowPlaying: '재생 중: {{title}} - {{artist}}', paused: '일시정지됨', stopped: '정지됨', eqPreset: '이퀄라이저 프리셋: {{preset}}', eqBypassOn: '이퀄라이저 바이패스 켜짐', eqBypassOff: '이퀄라이저 활성화', visualizerMode: '비주얼라이저: {{mode}}', volume: '볼륨 {{volume}}%' },
    commandPalette: { placeholder: '명령을 입력하거나 음악을 검색하세요...', noResults: '일치하는 명령이 없습니다', navigation: '탐색', audio: '오디오 제어', presets: '비주얼 프리셋', system: '시스템', theme: '테마' },
    pwa: { offlineReady: '오프라인 사용 준비 완료', updateAvailable: '새 버전이 있습니다. 클릭하여 새로고침하세요.' },
  },
  ru: {
    app: { title: 'Aura3D Studio', tagline: '3D-визуализатор звука и музыкальный плеер', welcome: 'Добро пожаловать в Aura3D' },
    header: { openPalette: 'Палитра команд (Ctrl+K)', quickstart: 'Быстрый старт', systemReq: 'Системные требования', shortcuts: 'Горячие клавиши', admin: 'Панель администратора', stats: 'Статистика сессии', language: 'Язык', es: 'Испанский', en: 'Английский' },
    controls: { play: 'Воспроизвести', pause: 'Пауза', next: 'Следующий трек', previous: 'Предыдущий трек', shuffle: 'Перемешать', repeat: 'Повтор', equalizer: 'Эквалайзер (E)', lyrics: 'Текст песни (L)', volume: 'Громкость' },
    equalizer: { title: '10-полосный эквалайзер', subtitle: 'Движок Web Audio DSP', bypass: 'Обход', bypassActive: 'Обход включён', bypassInactive: 'Обход выключен', reset: 'Сбросить', presets: 'Пресеты', preamp: 'Предусилитель', close: 'Закрыть эквалайзер' },
    announcer: { nowPlaying: 'Сейчас играет: {{title}} — {{artist}}', paused: 'На паузе', stopped: 'Остановлено', eqPreset: 'Пресет эквалайзера: {{preset}}', eqBypassOn: 'Эквалайзер в обходе', eqBypassOff: 'Эквалайзер включён', visualizerMode: 'Визуализатор: {{mode}}', volume: 'Громкость: {{volume}}%' },
    commandPalette: { placeholder: 'Введите команду или найдите музыку...', noResults: 'Команды не найдены', navigation: 'Навигация', audio: 'Аудио', presets: 'Визуальные пресеты', system: 'Система', theme: 'Тема' },
    pwa: { offlineReady: 'Приложение готово к работе офлайн', updateAvailable: 'Доступна новая версия. Нажмите для обновления.' },
  },
  tr: {
    app: { title: 'Aura3D Studio', tagline: '3D Ses Görselleştirici ve Müzik Çalar', welcome: 'Aura3D’ye Hoş Geldiniz' },
    header: { openPalette: 'Komut paleti (Ctrl+K)', quickstart: 'Hızlı Başlangıç', systemReq: 'Sistem Gereksinimleri', shortcuts: 'Klavye Kısayolları', admin: 'Yönetici Paneli', stats: 'Oturum İstatistikleri', language: 'Dil', es: 'İspanyolca', en: 'İngilizce' },
    controls: { play: 'Oynat', pause: 'Duraklat', next: 'Sonraki parça', previous: 'Önceki parça', shuffle: 'Karıştır', repeat: 'Yinele', equalizer: 'Ekolayzır (E)', lyrics: 'Şarkı sözleri (L)', volume: 'Ses' },
    equalizer: { title: '10 Bant Stüdyo Ekolayzır', subtitle: 'Web Audio DSP Motoru', bypass: 'Bypass', bypassActive: 'Bypass Etkin', bypassInactive: 'Bypass Kapalı', reset: 'Sıfırla', presets: 'Hazır Ayarlar', preamp: 'Ön Amfi', close: 'Ekolayzırı kapat' },
    announcer: { nowPlaying: 'Çalıyor: {{title}} — {{artist}}', paused: 'Duraklatıldı', stopped: 'Durduruldu', eqPreset: 'Ekolayzır ayarı: {{preset}}', eqBypassOn: 'Ekolayzır devre dışı', eqBypassOff: 'Ekolayzır etkin', visualizerMode: 'Görselleştirici: {{mode}}', volume: 'Ses düzeyi: %{{volume}}' },
    commandPalette: { placeholder: 'Komut yazın veya müzik arayın...', noResults: 'Eşleşen komut bulunamadı', navigation: 'Gezinme', audio: 'Ses Kontrolleri', presets: 'Görsel Ayarlar', system: 'Sistem', theme: 'Tema' },
    pwa: { offlineReady: 'Uygulama çevrimdışı kullanıma hazır', updateAvailable: 'Yeni sürüm mevcut. Yenilemek için tıklayın.' },
  },
  hi: {
    app: { title: 'Aura3D Studio', tagline: '3D ऑडियो विज़ुअलाइज़र और म्यूज़िक प्लेयर', welcome: 'Aura3D में आपका स्वागत है' },
    header: { openPalette: 'कमांड पैलेट (Ctrl+K)', quickstart: 'त्वरित गाइड', systemReq: 'सिस्टम आवश्यकताएँ', shortcuts: 'कीबोर्ड शॉर्टकट', admin: 'एडमिन डैशबोर्ड', stats: 'सत्र आँकड़े', language: 'भाषा', es: 'स्पेनिश', en: 'अंग्रेज़ी' },
    controls: { play: 'चलाएँ', pause: 'रोकें', next: 'अगला ट्रैक', previous: 'पिछला ट्रैक', shuffle: 'शफ़ल मोड', repeat: 'दोहराएँ', equalizer: 'इक्वलाइज़र (E)', lyrics: 'बोल (L)', volume: 'आवाज़' },
    equalizer: { title: '10-बैंड स्टूडियो इक्वलाइज़र', subtitle: 'Web Audio DSP इंजन', bypass: 'बायपास', bypassActive: 'बायपास सक्रिय', bypassInactive: 'बायपास बंद', reset: 'रीसेट करें', presets: 'प्रीसेट्स', preamp: 'प्रीऐम्प', close: 'इक्वलाइज़र बंद करें' },
    announcer: { nowPlaying: 'अभी चल रहा है: {{title}} — {{artist}}', paused: 'प्लेबैक रोका गया', stopped: 'प्लेबैक बंद', eqPreset: 'इक्वलाइज़र प्रीसेट: {{preset}}', eqBypassOn: 'इक्वलाइज़र बायपास', eqBypassOff: 'इक्वलाइज़र सक्रिय', visualizerMode: 'विज़ुअलाइज़र: {{mode}}', volume: 'आवाज़ {{volume}}%' },
    commandPalette: { placeholder: 'कमांड लिखें या संगीत खोजें...', noResults: 'कोई कमांड नहीं मिला', navigation: 'नेविगेशन', audio: 'ऑडियो नियंत्रण', presets: 'विज़ुअल प्रीसेट', system: 'सिस्टम', theme: 'थीम' },
    pwa: { offlineReady: 'ऐप ऑफ़लाइन उपयोग के लिए तैयार है', updateAvailable: 'नया संस्करण उपलब्ध है। रीफ़्रेश करने के लिए क्लिक करें।' },
  },
  vi: {
    app: { title: 'Aura3D Studio', tagline: 'Trình phát nhạc & Hiệu ứng âm thanh 3D', welcome: 'Chào mừng đến với Aura3D' },
    header: { openPalette: 'Bảng lệnh (Ctrl+K)', quickstart: 'Hướng dẫn nhanh', systemReq: 'Yêu cầu hệ thống', shortcuts: 'Phím tắt', admin: 'Bảng quản trị', stats: 'Thống kê phiên', language: 'Ngôn ngữ', es: 'Tiếng Tây Ban Nha', en: 'Tiếng Anh' },
    controls: { play: 'Phát', pause: 'Tạm dừng', next: 'Bài tiếp theo', previous: 'Bài trước', shuffle: 'Phát ngẫu nhiên', repeat: 'Lặp lại', equalizer: 'Bộ chỉnh âm (E)', lyrics: 'Lời bài hát (L)', volume: 'Âm lượng' },
    equalizer: { title: 'Bộ chỉnh âm 10 băng tần', subtitle: 'Động cơ Web Audio DSP', bypass: 'Bỏ qua', bypassActive: 'Đã bật Bypass', bypassInactive: 'Đã tắt Bypass', reset: 'Đặt lại phẳng', presets: 'Mẫu âm thanh', preamp: 'Tiền khuếch đại', close: 'Đóng bộ chỉnh âm' },
    announcer: { nowPlaying: 'Đang phát: {{title}} — {{artist}}', paused: 'Đã tạm dừng', stopped: 'Đã dừng phát', eqPreset: 'Mẫu EQ: {{preset}}', eqBypassOn: 'Đã bỏ qua EQ', eqBypassOff: 'Đã bật EQ', visualizerMode: 'Chế độ hiển thị: {{mode}}', volume: 'Âm lượng {{volume}}%' },
    commandPalette: { placeholder: 'Nhập lệnh hoặc tìm kiếm bài hát...', noResults: 'Không tìm thấy lệnh phù hợp', navigation: 'Điều hướng', audio: 'Điều khiển âm thanh', presets: 'Mẫu hiệu ứng', system: 'Hệ thống', theme: 'Giao diện' },
    pwa: { offlineReady: 'Ứng dụng đã sẵn sàng dùng ngoại tuyến', updateAvailable: 'Có phiên bản mới. Nhấn để làm mới.' },
  },
  zh: {
    app: { title: 'Aura3D Studio', tagline: '次世代 3D 音频可视化与音乐播放器', welcome: '欢迎使用 Aura3D' },
    header: { openPalette: '命令面板 (Ctrl+K)', quickstart: '快速指南', systemReq: '系统要求', shortcuts: '快捷键', admin: '管理面板', stats: '播放统计', language: '语言', es: '西班牙语', en: '英语' },
    controls: { play: '播放', pause: '暂停', next: '下一首', previous: '上一首', shuffle: '随机播放', repeat: '循环播放', equalizer: '均衡器 (E)', lyrics: '歌词 (L)', volume: '音量' },
    equalizer: { title: '10 段工作室均衡器', subtitle: 'Web Audio DSP 引擎', bypass: '直通', bypassActive: '直通已开启', bypassInactive: '直通已关闭', reset: '重置为平坦', presets: '预设', preamp: '前级增益', close: '关闭均衡器' },
    announcer: { nowPlaying: '正在播放：{{title}} — {{artist}}', paused: '已暂停播放', stopped: '已停止播放', eqPreset: '均衡器预设已切换为 {{preset}}', eqBypassOn: '均衡器已直通', eqBypassOff: '均衡器已启用', visualizerMode: '可视化模式：{{mode}}', volume: '音量已调整至 {{volume}}%' },
    commandPalette: { placeholder: '输入命令或搜索音乐...', noResults: '未找到匹配的命令', navigation: '导航', audio: '音频控制', presets: '视觉预设', system: '系统', theme: '主题' },
    pwa: { offlineReady: '应用已支持离线使用', updateAvailable: '发现新版本，点击刷新。' },
  },
};
