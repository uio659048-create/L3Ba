import type { GameId } from './types.ts';

export interface GameCatalogEntry {
  id: GameId;
  titleAr: string;
  titleEn: string;
  categoryAr: string;
  categoryEn: string;
  playersLabel: string;
  minPlayers: number;
  maxPlayers: number;
  targetBotCount: number;
  durationSec: number;
  accentColor: string;
  coverImage: string;
  gameplaySummaryAr: string;
  funSecretAr: string;
  controlsAr: string[];
  mechanicsTags: string[];
}

export const GAMES_CATALOG: GameCatalogEntry[] = [
  {
    id: 'zero-g-heist',
    titleAr: 'سرقة الكوكب',
    titleEn: 'Zero-G Heist',
    categoryAr: 'ألعاب الفوضى والفيزياء',
    categoryEn: 'Physics Party',
    playersLabel: '2 - 4 لاعبين',
    minPlayers: 1,
    maxPlayers: 4,
    targetBotCount: 4,
    durationSec: 120,
    accentColor: '#06B6D4',
    coverImage: '/src/assets/images/game_zero_g_heist_1797547702782.jpg',
    gameplaySummaryAr:
      'لصوص فضاء داخل متحف مداري منعدم الجاذبية. اسرق التحف الضخمة وانقلها لبوابة الخروج مع مراعاة وزن كل تحفة وتفادي أشعة الليزر واصطدامات زملائك.',
    funSecretAr:
      'كل تحفة لها وزن وعزم مختلفان؛ الاصطدام بزميلك يطير التحفة في الهواء ويكسر إنذار الليزر في لحظة فوضى مضحكة.',
    controlsAr: [
      'WASD / الأسهم: الدفع والحركة في الفضاء',
      'Space / Shift: الصعود والهبوط',
      'E أو زر الإجراء: التقاط / رمي التحفة',
    ],
    mechanicsTags: ['فيزياء انعدام الجاذبية', 'أوزان التحف', 'إنذار الليزر'],
  },
  {
    id: 'haunted-maintenance',
    titleAr: 'عمال الصيانة في مكان مسكون',
    titleEn: 'Haunted Maintenance',
    categoryAr: 'الرعب الكوميدي والتعاون',
    categoryEn: 'Co-op Survival Comedy',
    playersLabel: '2 - 6 لاعبين',
    minPlayers: 1,
    maxPlayers: 6,
    targetBotCount: 4,
    durationSec: 150,
    accentColor: '#10B981',
    coverImage: '/src/assets/images/game_haunted_maintenance_1797547702858.jpg',
    gameplaySummaryAr:
      'فريق صيانة داخل مدرسة مهجورة ليلاً لإصلاح 4 محطات كهرباء ومواسير وكاميرات بينما يطاردهم وحش الظل الحساس للضوضاء.',
    funSecretAr:
      'الوحش يسمع الضوضاء والركض واستخدام الميكروفون؛ تواصل بهدوء لتنفيذ رموز الإصلاح دون لفت انتباهه.',
    controlsAr: [
      'WASD / الأسهم: المشي بالكشاف',
      'Shift: ركض سريع (يصدر ضوضاء عالية)',
      'E: إصلاح المحطة / Q: صرخة تشتيت',
    ],
    mechanicsTags: ['رادار الصوت', 'تعاون الفريق', 'كشاف 3D ديناميكي'],
  },
  {
    id: 'impostor-express',
    titleAr: 'القطار المسافر',
    titleEn: 'The Impostor Express',
    categoryAr: 'الغموض والاستنتاج الاجتماعي',
    categoryEn: '3D Social Deduction',
    playersLabel: '3 - 8 لاعبين',
    minPlayers: 1,
    maxPlayers: 6,
    targetBotCount: 5,
    durationSec: 180,
    accentColor: '#F59E0B',
    coverImage: '/src/assets/images/game_impostor_express_1797547703295.jpg',
    gameplaySummaryAr:
      'قطار سريع يعبر الصحراء ليلاً عبر 4 عربات متصلة. الركاب يكملون مهام الصيانة بينما يحاول المتسلل إطفاء الأنوار وعزل العربات والتخلص منهم سراً.',
    funSecretAr:
      'الممرات الضيقة للقطار المتحرك تجعل كل لقاء لحظة توتر؛ أبلغ عن أي تصرف مريب وادعُ لاجتماع تصويت طارئ.',
    controlsAr: [
      'WASD / الأسهم: التنقل بين عربات القطار',
      'E: تنفيذ المهمة / القضاء (للمتسلل)',
      'M: اجتماع طارئ / F: تخريب الأنوار',
    ],
    mechanicsTags: ['أدوار سرية', 'تخريب العربات', 'تصويت مباشر'],
  },
  {
    id: 'office-drift',
    titleAr: 'سباق الكراسي',
    titleEn: 'Office Drift',
    categoryAr: 'السباقات والتحديات',
    categoryEn: 'Competitive Chaos',
    playersLabel: '2 - 8 لاعبين',
    minPlayers: 1,
    maxPlayers: 6,
    targetBotCount: 4,
    durationSec: 110,
    accentColor: '#EF4444',
    coverImage: '/src/assets/images/game_office_drift_1797547704386.jpg',
    gameplaySummaryAr:
      'سباق ثلاثي الأبعاد على كراسي مكتب دوّارة داخل مقر شركة عملاق مليء بالمكاتب والأكواب والمنعطفات المنزلقة مع دافع طفاية الحريق.',
    funSecretAr:
      'فيزياء الانزلاق الواقعية مع طفاية الحريق النفاثة وحبل السحب تجعل كل منعطف في الممر معركة مضحكة على المركز الأول.',
    controlsAr: [
      'W / S: التسارع والفرملة',
      'A / D: الانعطاف والانزلاق (Drift)',
      'Space: نفاث طفاية الحريق / E: حبل السحب',
    ],
    mechanicsTags: ['انزلاق فيزيائي', 'طفاية نفاثة', 'حلبة مكتب عملاقة'],
  },
  {
    id: 'tower-clash',
    titleAr: 'حمّى الأبراج',
    titleEn: 'Tower Clash',
    categoryAr: 'البناء والتخريب السريع',
    categoryEn: 'Build vs. Destroy',
    playersLabel: '2 - 6 لاعبين',
    minPlayers: 1,
    maxPlayers: 4,
    targetBotCount: 2,
    durationSec: 100,
    accentColor: '#8B5CF6',
    coverImage: '/src/assets/images/game_tower_clash_1797547704056.jpg',
    gameplaySummaryAr:
      'فريقان على جزيرتين متقابلتين: المرحلة الأولى لبناء حصنك من قطع خشبية وحجرية وفولاذية، ثم مرحلة القصف بالمدفع لتدمير نواة برج الخصم.',
    funSecretAr:
      'السرعة وحدها لا تكفي؛ إن كانت قاعدة البرج ضعيفة سينهار الحصن بأكمله من قذيفة مدفع واحدة متقنة.',
    controlsAr: [
      'مرحلة البناء: انقر لوضع القطع حول النواة',
      '1 / 2 / 3: اختيار خشب، حجر، أو فولاذ',
      'مرحلة القصف: اسحب للتصويب وSpace للإطلاق',
    ],
    mechanicsTags: ['بناء استراتيجي', 'فيزياء الانهيار', 'قصف بالمدافع'],
  },
  {
    id: 'guess-celebrity',
    titleAr: 'خمن مشهور 3D',
    titleEn: 'Guess the Celebrity 3D',
    categoryAr: 'مسرح التحدي والتخمين',
    categoryEn: '3D Showdown Quiz',
    playersLabel: '2 - 8 لاعبين',
    minPlayers: 1,
    maxPlayers: 8,
    targetBotCount: 4,
    durationSec: 120,
    accentColor: '#F59E0B',
    coverImage: '/src/assets/images/game_guess_celebrity_1797547836268.jpg',
    gameplaySummaryAr:
      'مسرح أضواء ثلاثي الأبعاد يستضيف شخصية مشهورة غامضة في كل جولة! تنكشف التلميحات تدريجياً واللاعبون يتسابقون لتخمين المشهور أو استجوابه.',
    funSecretAr:
      'كلما خمنت المشهور أسرع قبل كشف كل التلميحات حصلت على نقاط مضاعفة، مع مؤثرات مسرحية واحتفالات 3D تفاعلية.',
    controlsAr: [
      'حرك الماوس لتدوير كاميرا مسرح التحدي',
      'اختر الإجابة أو اكتب اسم المشهور في الخانة',
      'اطلب تلميحات إضافية أو اسأل في الشات',
    ],
    mechanicsTags: ['مسرح 3D تفاعلي', 'نجوم عرب وعالميون', 'تلميحات متدرجة'],
  },
  {
    id: 'arena-shooter',
    titleAr: 'ساحة القتال 3D',
    titleEn: '3D Arena Shooter',
    categoryAr: 'ألعاب التصويب والبقاء',
    categoryEn: 'FPS / PvE Arena',
    playersLabel: '1 - 6 لاعبين',
    minPlayers: 1,
    maxPlayers: 6,
    targetBotCount: 3,
    durationSec: 140,
    accentColor: '#EF4444',
    coverImage: '/src/assets/images/game_arena_shooter_1797548028299.jpg',
    gameplaySummaryAr:
      'معركة تصويب ثلاثية الأبعاد داخل ساحة تكتيكية مليئة بالسواتر! واجه موجات الروبوتات القتالية وتنافس مع أصدقائك على أعلى رصيد نقاط.',
    funSecretAr:
      'يدعم التصويب المباشر بالماوس أو PointerLock مع ارتداد السلاح ووميض الطلقات وتجدد موجات الأعداء.',
    controlsAr: [
      'WASD: الحركة | Space: القفز',
      'الماوس / السحب: التصويب | كليك: إطلاق النار',
      'R: إعادة تلقيم الذخيرة',
    ],
    mechanicsTags: ['تصويب منظور أول', 'سواتر تكتيكية', 'موجات أعداء'],
  },
  {
    id: 'bumper-royale',
    titleAr: 'حلبة الصدام الملكي',
    titleEn: 'Bumper Royale 3D',
    categoryAr: 'فيزياء التصادم والبقاء',
    categoryEn: 'Knockout Arena',
    playersLabel: '2 - 8 لاعبين',
    minPlayers: 1,
    maxPlayers: 8,
    targetBotCount: 5,
    durationSec: 95,
    accentColor: '#06B6D4',
    coverImage: '/src/assets/images/game_bumper_royale_1797548028519.jpg',
    gameplaySummaryAr:
      'مركبات تصادم توربينية فوق منصة سداسية معلقة! ادفع خصومك خارج الحلبة قبل أن تسقط أنت مع تقلص مساحة الأمان.',
    funSecretAr:
      'توقيت دفعة التوربو (Space) لحظة الاصطدام يضاعف قوة الارتداد ويطير الخصم خارج المنصة!',
    controlsAr: [
      'WASD / الأسهم: قيادة المركبة',
      'Space: اندفاع توربيني لصدم الخصوم',
      'ابقَ داخل الدائرة السداسية المضيئة',
    ],
    mechanicsTags: ['حلبة طائرة', 'ارتداد فيزيائي', 'تقلص الساحة'],
  },
  {
    id: 'glass-bridge',
    titleAr: 'تحدي الجسور الزجاجية',
    titleEn: 'Glass Bridge 3D',
    categoryAr: 'سباق البقاء والذاكرة',
    categoryEn: 'Survival Race',
    playersLabel: '2 - 8 لاعبين',
    minPlayers: 1,
    maxPlayers: 8,
    targetBotCount: 4,
    durationSec: 100,
    accentColor: '#A855F7',
    coverImage: '/src/assets/images/game_glass_bridge_1797548029097.jpg',
    gameplaySummaryAr:
      'اقفز عبر صفوف الألواح الزجاجية المعلقة بين السحاب! نصف الألواح مقوى والنصف الآخر يتحطم فوراً تحت قدميك.',
    funSecretAr:
      'راقب خطوات من يسبقك واحفظ الألواح الآمنة لتتجاوزه في اللحظة الحاسمة وتصل لخط النهاية.',
    controlsAr: [
      'WASD / الأسهم: التحرك على الجسر',
      'Space: القفز بين الألواح الزجاجية',
      'تجنب الألواح الهشة واوصل لمنصة الفوز',
    ],
    mechanicsTags: ['ألواح تتحطم', 'اختبار الذاكرة', 'سباق معلق'],
  },
];

export const HERO_BANNER_IMAGE = '/src/assets/images/hero_arena_banner_1797547836597.jpg';

export function getGameById(id: GameId): GameCatalogEntry {
  return GAMES_CATALOG.find((g) => g.id === id) || GAMES_CATALOG[0];
}
