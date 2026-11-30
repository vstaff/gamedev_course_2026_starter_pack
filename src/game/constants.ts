/**
 * Все игровые числа и данные уровня в одном месте.
 *
 * Здесь нет логики — только значения, которые можно подкрутить без правки кода:
 * если играть неудобно, крутим числа здесь, а не ищем их по GameScene.
 */

/** Размер экрана: столько пикселей видит игрок. */
export const VIEW_WIDTH = 960;
export const VIEW_HEIGHT = 640;

/** Размер мира: уровень шире экрана, камера едет за грибком. */
export const WORLD_WIDTH = 3200;
export const WORLD_HEIGHT = 640;

export const COLORS = {
  sky: 0x87ceeb,
  ground: 0x8b5a2b,
  groundEdge: 0x5b3a1a,
  floating: 0x4f9d5a,
  floatingEdge: 0x2f6b39,
  step: 0xc2410c,
  stepEdge: 0x7c2d12,
} as const;

/** За что платформа отвечает — от этого зависит только цвет. */
export type PlatformKind = "ground" | "floating" | "step";

/** Прямоугольник платформы: левый верхний угол плюс размер. */
export interface PlatformRect {
  readonly kind: PlatformKind;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Верх земли. Всё, что ниже этой линии, — земля. */
export const GROUND_TOP = 560;

/** Гравитация мира. С ней прыжок грибка -760 даёт ~170 px высоты и ~0.9 с полёта. */
export const WORLD_GRAVITY = 1700;

const FLOATING_HEIGHT = 22;
const STEP_WIDTH = 44;

export const GROUND: PlatformRect = {
  kind: "ground",
  x: 0,
  y: GROUND_TOP,
  width: WORLD_WIDTH,
  height: WORLD_HEIGHT - GROUND_TOP,
};

/** Парящая платформа на заданной высоте. */
function floating(x: number, y: number, width: number): PlatformRect {
  return { kind: "floating", x, y, width, height: FLOATING_HEIGHT };
}

/** Низкая ступенька на земле: Марио через неё перепрыгивает, грибок обходит. */
function step(x: number, height: number): PlatformRect {
  return { kind: "step", x, y: GROUND_TOP - height, width: STEP_WIDTH, height };
}

/**
 * Парящие платформы — цепочка от левого края к правому.
 * Подобрано так, чтобы грибок долетал между ними: шаг вверх не больше 130 px,
 * разрыв по горизонтали не больше 180 px (прыжок даёт ~250 px).
 */
export const FLOATING_PLATFORMS: readonly PlatformRect[] = [
  floating(180, 450, 170),
  floating(460, 370, 160),
  floating(730, 470, 180),
  floating(1020, 380, 170),
  floating(1300, 300, 190),
  floating(1650, 430, 180),
  floating(1960, 340, 180),
  floating(2300, 450, 180),
  floating(2640, 360, 190),
  floating(2960, 470, 180),
];

/** Ступеньки короче любого прыжка Марио (-700 даёт ~144 px). */
export const STEPS: readonly PlatformRect[] = [step(960, 70), step(2180, 60)];

/** Все твёрдые поверхности уровня — с этим массивом работают коллайдеры. */
export const SOLID_RECTS: readonly PlatformRect[] = [
  GROUND,
  ...FLOATING_PLATFORMS,
  ...STEPS,
];

export const MUSHROOM = {
  start: { x: 120, y: 470 },
  speed: 300,
  acceleration: 1600,
  drag: 2000,
  /** Минус — вверх. */
  jumpVelocity: -760,
  /** Насколько укорачивается прыжок, если отпустить кнопку в начале. */
  jumpCut: 0.45,
  maxFallSpeed: 900,
  /** Физическое тело чуть меньше спрайта, чтобы не цепляться за края платформ. */
  bodySize: { width: 34, height: 42 },
} as const;

export const MARIO = {
  start: { x: 2400, y: 470 },
  /** Скорость погони и скорость спокойного патруля. */
  fleeSpeed: 190,
  patrolSpeed: 70,
  /** Минус — вверх. Достаточно, чтобы перепрыгнуть ступеньку. */
  jumpVelocity: -700,
  /** Ближе этого расстояния Марио убегает, дальше — просто патрулирует. */
  fleeDistance: 220,
  /** На таком расстоянии он ещё и подпрыгивает от страха. */
  panicDistance: 110,
  jumpCooldown: 700,
  /** Не подходит совсем близко к краям мира, чтобы не упираться в границу. */
  edgeMargin: 40,
  bodySize: { width: 28, height: 44 },
} as const;

/**
 * Силовое поле: включается, пока игрок держит Shift.
 * Поле гасит пули, но не даёт победить Марио, пока оно включено.
 */
export const FORCE_FIELD = {
  /** Радиус круглой области вокруг грибка. */
  radius: 40,
  /** Светло-красная полупрозрачная заливка и обводка. */
  fillColor: 0xff6b6b,
  fillAlpha: 0.22,
  strokeColor: 0xff8a8a,
  strokeAlpha: 0.9,
  strokeWidth: 3,
} as const;

export const BULLETS = {
  /** Больше пуль одновременно летать не будет — взятые из пула переиспользуются. */
  maxSize: 12,
  speed: 420,
  /** Первая пуля вылетает не сразу, чтобы игрок успел разбежаться. */
  firstShotAt: 1200,
  interval: 1500,
  /** Пуля появляется чуть дальше тела Марио, чтобы не попасть в него сразу. */
  spawnOffset: 26,
  /** За пределами мира на такое расстояние пуля считается пропавшей. */
  killMargin: 60,
} as const;

/** Меню паузы: затемнение, заголовок и кнопки. */
export const PAUSE = {
  title: "PAUSE",
  titleFontSize: "64px",
  dimColor: 0x0f172a,
  dimAlpha: 0.8,
  buttonWidth: 220,
  buttonHeight: 56,
  /** Зазор между кнопками по вертикали. */
  buttonGap: 20,
  buttonColor: 0x1e293b,
  buttonEdge: 0x38bdf8,
  /** Обводка и текст кнопки под курсором. */
  buttonHoverEdge: 0xfde047,
  labelFontSize: "22px",
  labelColor: "#e2e8f0",
  hoverLabelColor: "#fde047",
  hint: "ESC — продолжить игру",
  hintFontSize: "18px",
  hintColor: "#94a3b8",
  /** Насколько меню приподнято относительно центра экрана. */
  titleOffsetY: -150,
  firstButtonOffsetY: -10,
  hintOffsetY: 76,
} as const;

/**
 * Стартовое меню выбора режима. Оформлено как меню паузы,
 * но показывается при запуске и после Restart.
 */
export const MODE_SELECT = {
  title: "SELECT MODE",
  titleFontSize: "56px",
  titleOffsetY: -140,
  firstButtonOffsetY: -20,
  hint: "Standard — без силового поля   ·   Simplified — с силовым полем",
  hintFontSize: "18px",
  hintColor: "#94a3b8",
  hintOffsetY: 96,
} as const;

export const STOMP = {
  /** Столько пикселей допускается между подошвой грибка и головой Марио. */
  tolerance: 18,
  /** Грибок подпрыгивает после удара. */
  bounceVelocity: -450,
  /** И отлетает в сторону, откуда пришёл. */
  pushVelocity: 140,
} as const;

/**
 * Вторая фаза уровня. Игровая механика та же, но Марио стреляет чаще и точнее.
 * Значения BULLETS.* остаются параметрами первой фазы.
 */
export const PHASE2 = {
  /** Через сколько секунд игрового времени наступает вторая фаза. */
  threshold: 15,
  /** Новый ритм стрельбы и скорость пуль. */
  interval: 900,
  speed: 540,
  /** Баннер по центру экрана, который сообщает о смене фазы. */
  bannerTitle: "ФАЗА 2",
  bannerHint: "Пули чаще и быстрее",
  bannerTitleFontSize: "72px",
  bannerHintFontSize: "24px",
  /** Сколько миллисекунд баннер полностью виден. */
  notifyDuration: 2000,
  /** Длительность появления и исчезновения баннера. */
  bannerFadeIn: 200,
  bannerFadeOut: 400,
} as const;
