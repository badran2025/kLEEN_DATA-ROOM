export const LANGS = [
  { code: "en", native: "English", dir: "ltr", aiName: "English" },
  { code: "ar", native: "العربية", dir: "rtl", aiName: "Arabic" },
  { code: "es", native: "Español", dir: "ltr", aiName: "Spanish" },
  { code: "ru", native: "Русский", dir: "ltr", aiName: "Russian" },
  { code: "zh", native: "中文", dir: "ltr", aiName: "Simplified Chinese" },
  { code: "hi", native: "हिन्दी", dir: "ltr", aiName: "Hindi" },
] as const;

export type Lang = (typeof LANGS)[number]["code"];
export const LANG_CODES = LANGS.map((l) => l.code) as readonly Lang[];

type Entry = Record<Lang, string>;
const e = (en: string, ar: string, es: string, ru: string, zh: string, hi: string): Entry => ({ en, ar, es, ru, zh, hi });

/** UI strings. Translated by meaning, not word-for-word. */
export const STRINGS = {
  // Main navigation
  dashboard: e("Dashboard", "لوحة المعلومات", "Panel de control", "Панель управления", "仪表盘", "डैशबोर्ड"),
  documents: e("Documents", "المستندات", "Documentos", "Документы", "文档", "दस्तावेज़"),
  checklist: e("Due diligence checklist", "قائمة العناية الواجبة", "Lista de verificación de due diligence", "Чек-лист due diligence", "尽职调查清单", "ड्यू डिलिजेंस चेकलिस्ट"),
  participants: e("Participants", "المشاركون", "Participantes", "Участники", "参与者", "प्रतिभागी"),
  permissions: e("Permissions", "الصلاحيات", "Permisos", "Права доступа", "权限", "अनुमतियाँ"),
  qna: e("Q&A", "الأسئلة والأجوبة", "Preguntas y respuestas", "Вопросы и ответы", "问答", "प्रश्नोत्तर"),
  reports: e("Reports", "التقارير", "Informes", "Отчёты", "报告", "रिपोर्ट"),
  settings: e("Settings", "الإعدادات", "Configuración", "Настройки", "设置", "सेटिंग्स"),
  archiving: e("Project archiving", "أرشفة المشروع", "Archivo del proyecto", "Архивирование проекта", "项目归档", "प्रोजेक्ट संग्रह"),
  recycleBin: e("Recycle bin", "سلة المحذوفات", "Papelera de reciclaje", "Корзина", "回收站", "रीसायकल बिन"),

  // Documents sub-navigation
  docAll: e("All", "الكل", "Todos", "Все", "全部", "सभी"),
  docNotes: e("Notes", "الملاحظات", "Notas", "Заметки", "备注", "टिप्पणियाँ"),
  docExternalLinks: e("External links", "الروابط الخارجية", "Enlaces externos", "Внешние ссылки", "外部链接", "बाहरी लिंक"),
  docSignatures: e("Signatures", "التوقيعات", "Firmas", "Подписи", "签名", "हस्ताक्षर"),

  // Reports sub-navigation
  repActivityLog: e("Activity log", "سجل النشاط", "Registro de actividad", "Журнал действий", "活动日志", "गतिविधि लॉग"),
  repDocumentsOverview: e("Documents overview", "نظرة عامة على المستندات", "Resumen de documentos", "Обзор документов", "文档概览", "दस्तावेज़ अवलोकन"),
  repEngagementMatrix: e("Engagement matrix", "مصفوفة التفاعل", "Matriz de participación", "Матрица вовлечённости", "参与度矩阵", "सहभागिता मैट्रिक्स"),
  repDataStorage: e("Data storage", "تخزين البيانات", "Almacenamiento de datos", "Хранилище данных", "数据存储", "डेटा स्टोरेज"),
  repPermissionsLog: e("Permissions log", "سجل الصلاحيات", "Registro de permisos", "Журнал прав доступа", "权限日志", "अनुमति लॉग"),
  repSubscriptions: e("Subscriptions", "الاشتراكات", "Suscripciones", "Подписки", "订阅", "सदस्यताएँ"),

  // Settings sub-navigation
  setGeneral: e("General", "عام", "General", "Общие", "常规", "सामान्य"),
  setGoogleDrive: e("Google Drive Sync", "مزامنة Google Drive", "Sincronización con Google Drive", "Синхронизация с Google Drive", "Google Drive 同步", "Google Drive सिंक"),
  setBranding: e("Branding", "الهوية البصرية", "Marca", "Фирменный стиль", "品牌", "ब्रांडिंग"),
  setLabels: e("Labels", "التصنيفات", "Etiquetas", "Метки", "标签", "लेबल"),
  setTerms: e("Terms of access", "شروط الوصول", "Términos de acceso", "Условия доступа", "访问条款", "एक्सेस की शर्तें"),
  setWatermarks: e("Watermarks", "العلامات المائية", "Marcas de agua", "Водяные знаки", "水印", "वॉटरमार्क"),
  setSecurity: e("Security", "الأمان", "Seguridad", "Безопасность", "安全", "सुरक्षा"),
  setAiTools: e("AI tools", "أدوات الذكاء الاصطناعي", "Herramientas de IA", "Инструменты ИИ", "AI 工具", "AI टूल"),
  setIntegrations: e("Integrations", "التكاملات", "Integraciones", "Интеграции", "集成", "इंटीग्रेशन"),
  setNotifications: e("Personal notifications", "الإشعارات الشخصية", "Notificaciones personales", "Личные уведомления", "个人通知", "व्यक्तिगत सूचनाएँ"),

  // Settings: security & documents
  secPolicies: e("Security Policies", "سياسات الأمان", "Políticas de seguridad", "Политики безопасности", "安全策略", "सुरक्षा नीतियाँ"),
  secSupportAccess: e("Support access", "وصول فريق الدعم", "Acceso de soporte", "Доступ службы поддержки", "支持访问", "सपोर्ट एक्सेस"),
  secSupportAccessDesc: e("Authorize support diagnostics", "السماح لفريق الدعم بإجراء الفحص الفني", "Autorizar el diagnóstico del soporte", "Разрешить диагностику службе поддержки", "授权支持团队进行诊断", "सपोर्ट को डायग्नोस्टिक्स की अनुमति दें"),
  secTwoStep: e("2-step verification", "التحقق بخطوتين", "Verificación en dos pasos", "Двухэтапная проверка", "两步验证", "दो-चरणीय सत्यापन"),
  secTwoStepDesc: e("Require a verification code for all participants", "طلب رمز تحقق من جميع المشاركين", "Exigir un código de verificación a todos los participantes", "Требовать код подтверждения от всех участников", "要求所有参与者输入验证码", "सभी प्रतिभागियों से सत्यापन कोड आवश्यक करें"),
  secEmailVerify: e("Email verification", "التحقق عبر البريد الإلكتروني", "Verificación por correo", "Подтверждение по email", "邮箱验证", "ईमेल सत्यापन"),
  secEmailVerifyDesc: e("Ask for an emailed code on new devices", "طلب رمز عبر البريد عند الدخول من جهاز جديد", "Pedir un código por correo en dispositivos nuevos", "Запрашивать код по email на новых устройствах", "在新设备上要求邮箱验证码", "नए डिवाइस पर ईमेल कोड माँगें"),
  secAllowedDomains: e("Allowed email domains (comma-separated)", "نطاقات البريد المسموحة (مفصولة بفواصل)", "Dominios de correo permitidos (separados por comas)", "Разрешённые почтовые домены (через запятую)", "允许的邮箱域名（以逗号分隔）", "अनुमत ईमेल डोमेन (अल्पविराम से अलग)"),
  secAllowedIps: e("Allowed IP addresses / CIDR ranges", "عناوين IP / النطاقات المسموحة", "Direcciones IP / rangos CIDR permitidos", "Разрешённые IP-адреса / диапазоны CIDR", "允许的 IP 地址 / CIDR 范围", "अनुमत IP पते / CIDR रेंज"),
  docAutoIndexing: e("Automatic indexing", "الترقيم التلقائي", "Numeración automática", "Автоматическая индексация", "自动编号", "स्वचालित अनुक्रमण"),
  docVersioning: e("Versioning", "إدارة الإصدارات", "Control de versiones", "Управление версиями", "版本管理", "वर्शनिंग"),
  docPublishing: e("Publishing", "النشر", "Publicación", "Публикация", "发布", "प्रकाशन"),

  // Documents workspace
  quickAccess: e("Quick access", "وصول سريع", "Acceso rápido", "Быстрый доступ", "快速访问", "त्वरित पहुँच"),
  recentlyViewed: e("Recently viewed", "المشاهدة مؤخراً", "Vistos recientemente", "Недавно просмотренные", "最近查看", "हाल में देखे गए"),
  newlyUploaded: e("Newly uploaded", "المضافة حديثاً", "Subidos recientemente", "Недавно загруженные", "新上传", "नए अपलोड"),
  favorites: e("Favorites", "المفضلة", "Favoritos", "Избранное", "收藏", "पसंदीदा"),
  colIndex: e("Index", "الرقم", "Índice", "№", "编号", "क्रम"),
  colName: e("Name", "الاسم", "Nombre", "Название", "名称", "नाम"),
  colSize: e("Size", "الحجم", "Tamaño", "Размер", "大小", "आकार"),
  colAddedOn: e("Added on", "تاريخ الإضافة", "Añadido el", "Добавлено", "添加日期", "जोड़ने की तिथि"),
  colNotes: e("Notes", "ملاحظات", "Notas", "Заметки", "备注", "टिप्पणियाँ"),
  download: e("Download", "تنزيل", "Descargar", "Скачать", "下载", "डाउनलोड"),
  projectIndex: e("Project index", "فهرس المشروع", "Índice del proyecto", "Указатель проекта", "项目索引", "प्रोजेक्ट इंडेक्स"),
  viewAs: e("View as", "عرض كـ", "Ver como", "Просмотр как", "以…身份查看", "इस रूप में देखें"),
  searchDocs: e("Search documents...", "ابحث في المستندات...", "Buscar documentos...", "Поиск документов...", "搜索文档...", "दस्तावेज़ खोजें..."),
  folders: e("Folders", "المجلدات", "Carpetas", "Папки", "文件夹", "फ़ोल्डर"),

  // Header & shell
  driveSynced: e("Drive Synced", "تمت المزامنة", "Drive sincronizado", "Drive синхронизирован", "云端盘已同步", "ड्राइव सिंक हो गया"),
  language: e("Language", "اللغة", "Idioma", "Язык", "语言", "भाषा"),
  lightMode: e("Light mode", "الوضع الفاتح", "Modo claro", "Светлая тема", "浅色模式", "लाइट मोड"),
  darkMode: e("Dark mode", "الوضع الداكن", "Modo oscuro", "Тёмная тема", "深色模式", "डार्क मोड"),
  help: e("Help Center", "مركز المساعدة", "Centro de ayuda", "Справочный центр", "帮助中心", "सहायता केंद्र"),
  downloadApp: e("Download application", "تحميل التطبيق", "Descargar la aplicación", "Скачать приложение", "下载应用", "ऐप डाउनलोड करें"),
  signOut: e("Sign out", "تسجيل الخروج", "Cerrar sesión", "Выйти", "退出登录", "साइन आउट"),
  dataRooms: e("Data Rooms", "غرف البيانات", "Salas de datos", "Виртуальные комнаты", "数据室", "डेटा रूम"),
  createProject: e("Create new project", "إنشاء مشروع جديد", "Crear nuevo proyecto", "Создать новый проект", "创建新项目", "नया प्रोजेक्ट बनाएँ"),
} as const satisfies Record<string, Entry>;

export type StringKey = keyof typeof STRINGS;

export function translate(lang: Lang, key: StringKey): string {
  return STRINGS[key][lang] ?? STRINGS[key].en;
}

/** Splits "4.3.5.1 Audited Statements 2025.pdf" into index prefix, translatable stem and extension. */
export function splitName(name: string, isFolder: boolean): { prefix: string; stem: string; ext: string } {
  const idx = name.match(/^(\d+(?:\.\d+)*\.?\s+)/);
  const prefix = idx ? idx[1] : "";
  let rest = name.slice(prefix.length);
  let ext = "";
  if (!isFolder) {
    const m = rest.match(/(\.[A-Za-z0-9]{1,5})$/);
    if (m) {
      ext = m[1];
      rest = rest.slice(0, -ext.length);
    }
  }
  return { prefix, stem: rest.trim(), ext };
}
