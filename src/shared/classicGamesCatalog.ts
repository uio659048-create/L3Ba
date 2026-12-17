export type ClassicMode = 'xo' | 'connect4' | 'rps' | 'autobees' | 'memory' | 'math';

export interface ClassicGameEntry {
  id: string;
  titleAr: string;
  titleEn: string;
  playersLabel: string;
  minPlayers: number;
  maxPlayers: number;
  descriptionAr: string;
  accentColor: string;
  classicMode: ClassicMode;
}

export const CLASSIC_GAMES_CATALOG: ClassicGameEntry[] = [
  {
    id: 'classic-xo',
    titleAr: 'إكس أو (XO)',
    titleEn: 'Tic-Tac-Toe',
    playersLabel: '1 - 2 لاعبين',
    minPlayers: 1,
    maxPlayers: 2,
    descriptionAr: 'اللعبة التقليدية الأشهر 3×3! تحدَّ صديقك أونلاين أو البوت الذكي لتكوين خط من 3 رموز متتالية.',
    accentColor: '#06B6D4',
    classicMode: 'xo',
  },
  {
    id: 'classic-connect4',
    titleAr: 'أربع في صف (Connect 4)',
    titleEn: 'Connect Four',
    playersLabel: '1 - 2 لاعبين',
    minPlayers: 1,
    maxPlayers: 2,
    descriptionAr: 'أسقط الأقراص الملونة داخل الشبكة 7×6 وكوّن 4 أقراص متتالية أفقياً أو عمودياً أو قطرياً.',
    accentColor: '#F59E0B',
    classicMode: 'connect4',
  },
  {
    id: 'classic-rps',
    titleAr: 'حجر ورقة مقص',
    titleEn: 'Rock Paper Scissors',
    playersLabel: '1 - 4 لاعبين',
    minPlayers: 1,
    maxPlayers: 4,
    descriptionAr: 'مواجهات سرية متزامنة! اختر حركتك قبل انتهاء الثواني واجمع النقاط في جولات سريعة.',
    accentColor: '#EF4444',
    classicMode: 'rps',
  },
  {
    id: 'classic-autobees',
    titleAr: 'أتوبيس كومبليت',
    titleEn: 'Categories (اسم حيوان نبات)',
    playersLabel: '1 - 8 لاعبين',
    minPlayers: 1,
    maxPlayers: 8,
    descriptionAr: 'لعبة الورقة والقلم العربية الكلاسيكية! اكتب اسماً وحيواناً ونباتاً وجماداً وبلداً بنفس الحرف قبل الجميع.',
    accentColor: '#10B981',
    classicMode: 'autobees',
  },
  {
    id: 'classic-memory',
    titleAr: 'تحدي الذاكرة',
    titleEn: 'Memory Cards',
    playersLabel: '1 - 4 لاعبين',
    minPlayers: 1,
    maxPlayers: 4,
    descriptionAr: 'اكشف بطاقتين في كل دور وحاول حفظ أماكن الرموز المتشابهة لجمع أكبر عدد من الأزواج.',
    accentColor: '#A855F7',
    classicMode: 'memory',
  },
  {
    id: 'classic-math',
    titleAr: 'سباق الحساب السريع',
    titleEn: 'Quick Math Duel',
    playersLabel: '1 - 8 لاعبين',
    minPlayers: 1,
    maxPlayers: 8,
    descriptionAr: 'مسائل حسابية متتالية تزداد إثارة؛ أول لاعب يختار الناتج الصحيح يقتنص نقاط السؤال فوراً!',
    accentColor: '#3B82F6',
    classicMode: 'math',
  },
];

export const AUTOBEES_LETTERS = ['أ', 'ب', 'ت', 'ج', 'ح', 'د', 'ر', 'س', 'ش', 'ع', 'ف', 'ق', 'ك', 'ل', 'م', 'ن', 'هـ', 'و', 'ي'];

export function getClassicGameById(id: string): ClassicGameEntry | undefined {
  return CLASSIC_GAMES_CATALOG.find((g) => g.id === id);
}
