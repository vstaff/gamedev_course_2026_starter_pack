import Phaser from "phaser";
import { track } from "../analytics";
import {
  BULLETS,
  COLORS,
  FORCE_FIELD,
  MARIO,
  MODE_SELECT,
  MUSHROOM,
  PAUSE,
  PHASE2,
  SOLID_RECTS,
  STOMP,
  VIEW_HEIGHT,
  VIEW_WIDTH,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from "./constants";
import { TEXTURES, createGameTextures } from "./textures";

type PlayState = "menu" | "playing" | "paused" | "dead" | "won";
/** Режим выбирается только в стартовом меню и не меняется до конца забега. */
type GameMode = "standard" | "simplified";

const HUD_STYLE: Phaser.Types.GameObjects.Text.TextStyle = {
  fontFamily: "system-ui, sans-serif",
  fontSize: "20px",
  color: "#ffffff",
};

/**
 * Сцена игры.
 *
 * Порядок работы сцены: init() → create() → update() каждый кадр.
 * init() вызывается при каждом запуске, поэтому состояние уровня обнуляется там.
 * А вот attempts и bestTime живут в полях класса и переживают перезапуск сцены.
 */
export class GameScene extends Phaser.Scene {
  /** Сколько раз грибок уже погибал. Переживает restart. */
  private attempts = 0;
  /** Лучшее время победы в секундах. Переживает restart. */
  private bestTime = Number.POSITIVE_INFINITY;

  private state: PlayState = "menu";
  private levelTime = 0;
  /** Режим текущего забега. null — игрок ещё не выбрал его в меню. */
  private mode: GameMode | null = null;

  private mushroom!: Phaser.Physics.Arcade.Sprite;
  private mario!: Phaser.Physics.Arcade.Sprite;
  private mushroomBody!: Phaser.Physics.Arcade.Body;
  private marioBody!: Phaser.Physics.Arcade.Body;

  private platforms: Phaser.GameObjects.Rectangle[] = [];
  private bullets!: Phaser.Physics.Arcade.Group;

  private cursors!: Phaser.Types.Input.Keyboard.CursorKeys;
  private keys!: Record<
    "left" | "right" | "up" | "jump" | "escape" | "shield",
    Phaser.Input.Keyboard.Key
  >;

  /** Круг силового поля вокруг грибка. Виден только в упрощённом режиме при зажатом Shift. */
  private forceField!: Phaser.GameObjects.Arc;
  /** Первое включение поля за забег уже отправлено в метрику. */
  private forceFieldTracked = false;

  /** Куда Марио бежит: -1 влево, 1 вправо. */
  private marioDir = -1;
  private marioNextJumpAt = 0;
  private nextShotAt = 0;

  /** Номер фазы: 1 — обычная игра, 2 — с момента, когда пули становятся чаще и быстрее. */
  private phase = 1;
  /** Ритм и скорость пуль текущей фазы (базовые значения лежат в BULLETS). */
  private shotInterval = 0;
  private bulletSpeed = 0;

  private statsText!: Phaser.GameObjects.Text;
  private hintText!: Phaser.GameObjects.Text;
  private phaseBannerTitle!: Phaser.GameObjects.Text;
  private phaseBannerHint!: Phaser.GameObjects.Text;
  private overlayDim!: Phaser.GameObjects.Rectangle;
  private overlayTitle!: Phaser.GameObjects.Text;
  private overlayHint!: Phaser.GameObjects.Text;

  /** Меню паузы. Прямоугольник — затемнение, остальное — кнопки и подписи. */
  private pauseDim!: Phaser.GameObjects.Rectangle;
  private pauseTitle!: Phaser.GameObjects.Text;
  private pauseHint!: Phaser.GameObjects.Text;
  private pauseButtons: Phaser.GameObjects.Rectangle[] = [];
  private pauseButtonLabels: Phaser.GameObjects.Text[] = [];

  /** Стартовое меню выбора режима. */
  private modeDim!: Phaser.GameObjects.Rectangle;
  private modeTitle!: Phaser.GameObjects.Text;
  private modeHint!: Phaser.GameObjects.Text;
  private modeButtons: Phaser.GameObjects.Rectangle[] = [];
  private modeButtonLabels: Phaser.GameObjects.Text[] = [];

  constructor() {
    super("GameScene");
  }

  init(): void {
    this.state = "menu";
    this.mode = null;
    this.levelTime = 0;
    this.marioDir = -1;
    this.platforms = [];
    this.pauseButtons = [];
    this.pauseButtonLabels = [];
    this.modeButtons = [];
    this.modeButtonLabels = [];
    this.forceFieldTracked = false;
    // Рестарт всегда начинается с первой фазы и базовыми параметрами BULLETS.
    this.phase = 1;
    this.shotInterval = BULLETS.interval;
    this.bulletSpeed = BULLETS.speed;
  }

  create(): void {
    createGameTextures(this);

    // Мир шире экрана: за края не выйти, но и сквозь пол провалиться нельзя.
    this.physics.world.setBounds(0, 0, WORLD_WIDTH, WORLD_HEIGHT);

    this.buildLevel();
    this.createActors();
    this.createForceField();
    this.createBullets();
    this.createInput();
    this.createHud();
    this.createPauseMenu();
    this.createModeMenu();
    this.createPhaseBanner();

    this.physics.add.collider(this.mushroom, this.platforms);
    this.physics.add.collider(this.mario, this.platforms);
    // Марио твёрдый: грибок не проходит сквозь него.
    // Этот же коллайдер ловит и приземление сверху — см. onMarioTouch().
    this.physics.add.collider(
      this.mushroom,
      this.mario,
      this.onMarioTouch,
      undefined,
      this,
    );
    this.physics.add.overlap(
      this.mushroom,
      this.bullets,
      this.onBulletHit,
      undefined,
      this,
    );

    this.cameras.main.setBounds(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
    this.cameras.main.startFollow(this.mushroom, true, 0.12, 0.12);

    this.input.keyboard?.on("keydown-R", this.restartLevel, this);
    // Esc зарегистрирован в addKeys, поэтому событие срабатывает один раз
    // за нажатие, а не на автоповторе зажатой клавиши.
    this.input.keyboard?.on("keydown-ESC", this.togglePause, this);

    // До выбора режима мир стоит на месте: Марио не бегает и не стреляет.
    this.physics.world.pause();
    this.setModeMenuVisible(true);
  }

  update(_time: number, delta: number): void {
    if (this.state !== "playing") return;

    this.levelTime += delta / 1000;
    if (this.phase === 1 && this.levelTime >= PHASE2.threshold) {
      this.enterPhase2();
    }
    this.updateMushroom();
    this.updateForceField();
    this.updateMario();
    this.updateShooting();
    this.recycleBullets();
    this.updateHud();
  }

  // ---------------------------------------------------------------- уровень

  /** Рисует все платформы и делает их неподвижными телами. */
  private buildLevel(): void {
    for (const rect of SOLID_RECTS) {
      const platform = this.add
        .rectangle(
          rect.x + rect.width / 2,
          rect.y + rect.height / 2,
          rect.width,
          rect.height,
          COLORS[rect.kind],
        )
        .setStrokeStyle(2, COLORS[`${rect.kind}Edge`]);

      // Статическое тело берёт размеры из прямоугольника.
      this.physics.add.existing(platform, true);
      this.platforms.push(platform);
    }
  }

  private createActors(): void {
    this.mushroom = this.physics.add.sprite(
      MUSHROOM.start.x,
      MUSHROOM.start.y,
      TEXTURES.mushroom,
    );
    this.mushroomBody = this.mushroom.body as Phaser.Physics.Arcade.Body;
    this.mushroomBody.setSize(
      MUSHROOM.bodySize.width,
      MUSHROOM.bodySize.height,
      true,
    );
    this.mushroom.setMaxVelocity(MUSHROOM.speed, MUSHROOM.maxFallSpeed);
    this.mushroom.setDragX(MUSHROOM.drag);
    // Невидимые границы мира: за края уровня грибок выйти не может.
    this.mushroom.setCollideWorldBounds(true);

    this.mario = this.physics.add.sprite(
      MARIO.start.x,
      MARIO.start.y,
      TEXTURES.mario,
    );
    this.marioBody = this.mario.body as Phaser.Physics.Arcade.Body;
    this.marioBody.setSize(MARIO.bodySize.width, MARIO.bodySize.height, true);
    // Марио тяжелее грибка, поэтому от напора не сдвигается.
    this.mario.setMass(4);
  }

  /**
   * Круг силового поля. Он не часть физики: позицию ему каждый кадр
   * выставляет updateForceField(), а пули гасит проверка расстояния.
   */
  private createForceField(): void {
    this.forceField = this.add
      .circle(
        0,
        0,
        FORCE_FIELD.radius,
        FORCE_FIELD.fillColor,
        FORCE_FIELD.fillAlpha,
      )
      .setStrokeStyle(
        FORCE_FIELD.strokeWidth,
        FORCE_FIELD.strokeColor,
        FORCE_FIELD.strokeAlpha,
      )
      .setVisible(false);
  }

  /** Поле есть только в упрощённом режиме и только пока зажат Shift. */
  private isForceFieldOn(): boolean {
    return this.mode === "simplified" && this.keys.shield.isDown;
  }

  /** Показывает поле вокруг грибка и не даёт пулям долететь до него. */
  private updateForceField(): void {
    const isOn = this.isForceFieldOn();
    this.forceField.setVisible(isOn);

    if (!isOn) return;

    if (!this.forceFieldTracked) {
      this.forceFieldTracked = true;
      track("force_field_used", { mode: this.mode ?? "unknown" });
    }

    this.forceField.setPosition(this.mushroom.x, this.mushroom.y);
    this.blockBullets();
  }

  /** Пули, попавшие в поле, гаснут, так и не задев грибок. */
  private blockBullets(): void {
    for (const child of this.bullets.getChildren()) {
      const bullet = child as Phaser.Physics.Arcade.Sprite;
      if (!bullet.active) continue;

      const distance = Phaser.Math.Distance.Between(
        bullet.x,
        bullet.y,
        this.forceField.x,
        this.forceField.y,
      );
      if (distance <= FORCE_FIELD.radius)
        bullet.setActive(false).setVisible(false);
    }
  }

  /**
   * Пул пуль. maxSize не даст создать больше, чем нужно,
   * а getFirstDead() переиспользует уже вылетевшие пули вместо новых.
   */
  private createBullets(): void {
    this.bullets = this.physics.add.group({
      classType: Phaser.Physics.Arcade.Sprite,
      maxSize: BULLETS.maxSize,
      allowGravity: false,
      immovable: true,
    });
  }

  private createInput(): void {
    if (!this.input.keyboard) {
      throw new Error("Keyboard input is unavailable.");
    }

    this.cursors = this.input.keyboard.createCursorKeys();
    this.keys = this.input.keyboard.addKeys({
      left: Phaser.Input.Keyboard.KeyCodes.A,
      right: Phaser.Input.Keyboard.KeyCodes.D,
      up: Phaser.Input.Keyboard.KeyCodes.W,
      jump: Phaser.Input.Keyboard.KeyCodes.SPACE,
      // Удержание Shift включает силовое поле вокруг грибка.
      shield: Phaser.Input.Keyboard.KeyCodes.SHIFT,
      // Esc нужен зарегистрированным, чтобы событие keydown-ESC срабатывало
      // один раз за нажатие, а не на автоповторе.
      escape: Phaser.Input.Keyboard.KeyCodes.ESC,
    }) as Record<
      "left" | "right" | "up" | "jump" | "escape" | "shield",
      Phaser.Input.Keyboard.Key
    >;
  }

  private createHud(): void {
    // setScrollFactor(0) прикрепляет объект к экрану: камера едет по уровню,
    // а HUD остаётся на месте.
    this.statsText = this.add.text(24, 20, "", HUD_STYLE).setScrollFactor(0);
    this.hintText = this.add
      .text(
        24,
        VIEW_HEIGHT - 44,
        "A / D — бег, W или пробел — прыжок, Shift — силовое поле, R — начать заново, Esc — пауза",
        {
          ...HUD_STYLE,
          fontSize: "16px",
          color: "#e2e8f0",
        },
      )
      .setScrollFactor(0)
      .setAlpha(0.85);

    this.overlayDim = this.add
      .rectangle(
        VIEW_WIDTH / 2,
        VIEW_HEIGHT / 2,
        VIEW_WIDTH,
        VIEW_HEIGHT,
        0x0f172a,
        0.72,
      )
      .setScrollFactor(0)
      .setVisible(false);
    this.overlayTitle = this.add
      .text(VIEW_WIDTH / 2, VIEW_HEIGHT / 2 - 24, "", {
        ...HUD_STYLE,
        fontSize: "48px",
      })
      .setOrigin(0.5)
      .setScrollFactor(0)
      .setVisible(false);
    this.overlayHint = this.add
      .text(VIEW_WIDTH / 2, VIEW_HEIGHT / 2 + 44, "", {
        ...HUD_STYLE,
        fontSize: "20px",
        color: "#fde047",
      })
      .setOrigin(0.5)
      .setScrollFactor(0)
      .setVisible(false);

    this.overlayTitle.setDepth(1);
    this.overlayHint.setDepth(1);
  }

  private updateHud(): void {
    const best = Number.isFinite(this.bestTime)
      ? `   рекорд: ${this.bestTime.toFixed(1)} с`
      : "";
    this.statsText.setText(
      `Попыток: ${this.attempts}   время: ${this.levelTime.toFixed(1)} с${best}`,
    );
  }

  // ---------------------------------------------------------------- фаза 2

  /**
   * Крупный баннер по центру экрана, который сообщает о переходе во вторую фазу.
   * Живёт ниже меню паузы (depth 5 против 10-12), поэтому пауза перекрывает его.
   */
  private createPhaseBanner(): void {
    this.phaseBannerTitle = this.add
      .text(VIEW_WIDTH / 2, VIEW_HEIGHT / 2 - 40, PHASE2.bannerTitle, {
        ...HUD_STYLE,
        fontSize: PHASE2.bannerTitleFontSize,
        color: "#fde047",
      })
      .setOrigin(0.5)
      .setScrollFactor(0)
      .setDepth(5)
      .setShadow(0, 4, "#0f172a", 10)
      .setAlpha(0)
      .setVisible(false);

    this.phaseBannerHint = this.add
      .text(VIEW_WIDTH / 2, VIEW_HEIGHT / 2 + 30, PHASE2.bannerHint, {
        ...HUD_STYLE,
        fontSize: PHASE2.bannerHintFontSize,
        color: "#f8fafc",
      })
      .setOrigin(0.5)
      .setScrollFactor(0)
      .setDepth(5)
      .setShadow(0, 3, "#0f172a", 8)
      .setAlpha(0)
      .setVisible(false);
  }

  /**
   * Вторая фаза: механика та же, но пули летят чаще и быстрее.
   * Сброс nextShotAt нужен, чтобы новый ритм стрельбы начинался сразу.
   */
  private enterPhase2(): void {
    this.phase = 2;
    this.shotInterval = PHASE2.interval;
    this.bulletSpeed = PHASE2.speed;
    this.nextShotAt = this.time.now + this.shotInterval;

    track("phase2_reached", {
      mode: this.mode ?? "unknown",
      time: Number(this.levelTime.toFixed(1)),
    });

    this.showPhaseBanner();
  }

  /** Баннер появляется, держится и плавно исчезает. Игра при этом не останавливается. */
  private showPhaseBanner(): void {
    const texts = [this.phaseBannerTitle, this.phaseBannerHint];

    for (const text of texts) {
      text.setVisible(true).setAlpha(0).setScale(0.85);
    }

    this.tweens.add({
      targets: texts,
      alpha: 1,
      scale: 1,
      duration: PHASE2.bannerFadeIn,
      ease: "Quad.easeOut",
      onComplete: () => {
        this.time.delayedCall(PHASE2.notifyDuration, () =>
          this.hidePhaseBanner(),
        );
      },
    });
  }

  private hidePhaseBanner(): void {
    this.tweens.add({
      targets: [this.phaseBannerTitle, this.phaseBannerHint],
      alpha: 0,
      duration: PHASE2.bannerFadeOut,
      ease: "Quad.easeIn",
      onComplete: () => {
        this.phaseBannerTitle.setVisible(false);
        this.phaseBannerHint.setVisible(false);
      },
    });
  }

  // --------------------------------------------------------------- пауза

  /**
   * Меню паузы. Всё оно висит на экране (scrollFactor 0) и по умолчанию скрыто.
   * Кнопки кликабельны только пока меню показано: невидимый объект
   * не получает событий мыши.
   */
  private createPauseMenu(): void {
    this.pauseDim = this.add
      .rectangle(
        VIEW_WIDTH / 2,
        VIEW_HEIGHT / 2,
        VIEW_WIDTH,
        VIEW_HEIGHT,
        PAUSE.dimColor,
        PAUSE.dimAlpha,
      )
      .setScrollFactor(0)
      .setDepth(10)
      .setVisible(false);

    this.pauseTitle = this.add
      .text(VIEW_WIDTH / 2, VIEW_HEIGHT / 2 + PAUSE.titleOffsetY, PAUSE.title, {
        ...HUD_STYLE,
        fontSize: PAUSE.titleFontSize,
      })
      .setOrigin(0.5)
      .setScrollFactor(0)
      .setDepth(11)
      .setVisible(false);

    const resumeY = VIEW_HEIGHT / 2 + PAUSE.firstButtonOffsetY;
    const restartY = resumeY + PAUSE.buttonHeight + PAUSE.buttonGap;

    this.createPauseButton(VIEW_WIDTH / 2, resumeY, "Resume", () =>
      this.resumeGame(),
    );
    this.createPauseButton(VIEW_WIDTH / 2, restartY, "Restart", () =>
      this.restartLevel(),
    );

    this.pauseHint = this.add
      .text(VIEW_WIDTH / 2, restartY + PAUSE.hintOffsetY, PAUSE.hint, {
        ...HUD_STYLE,
        fontSize: PAUSE.hintFontSize,
        color: PAUSE.hintColor,
      })
      .setOrigin(0.5)
      .setScrollFactor(0)
      .setDepth(11)
      .setVisible(false);
  }

  /** Кнопка меню паузы: подложка + подпись, клик по подложке. */
  private createPauseButton(
    x: number,
    y: number,
    label: string,
    onClick: () => void,
  ): void {
    const { background, text } = this.createMenuButton(x, y, label, onClick);
    this.pauseButtons.push(background);
    this.pauseButtonLabels.push(text);
  }

  /**
   * Общая кнопка для меню паузы и меню выбора режима: те же цвета и поведение.
   * Видимостью управляют setPauseMenuVisible() и setModeMenuVisible().
   */
  private createMenuButton(
    x: number,
    y: number,
    label: string,
    onClick: () => void,
  ): {
    background: Phaser.GameObjects.Rectangle;
    text: Phaser.GameObjects.Text;
  } {
    const background = this.add
      .rectangle(x, y, PAUSE.buttonWidth, PAUSE.buttonHeight, PAUSE.buttonColor)
      .setStrokeStyle(2, PAUSE.buttonEdge)
      .setScrollFactor(0)
      .setDepth(11)
      .setVisible(false)
      .setInteractive({ useHandCursor: true });

    const text = this.add
      .text(x, y, label, {
        ...HUD_STYLE,
        fontSize: PAUSE.labelFontSize,
        color: PAUSE.labelColor,
      })
      .setOrigin(0.5)
      .setScrollFactor(0)
      .setDepth(12)
      .setVisible(false);

    background.on("pointerover", () => {
      background.setStrokeStyle(2, PAUSE.buttonHoverEdge);
      text.setColor(PAUSE.hoverLabelColor);
    });
    background.on("pointerout", () => {
      background.setStrokeStyle(2, PAUSE.buttonEdge);
      text.setColor(PAUSE.labelColor);
    });
    background.on("pointerdown", onClick);

    return { background, text };
  }

  private setPauseMenuVisible(visible: boolean): void {
    this.pauseDim.setVisible(visible);
    this.pauseTitle.setVisible(visible);
    this.pauseHint.setVisible(visible);

    for (const button of this.pauseButtons) button.setVisible(visible);
    for (const label of this.pauseButtonLabels) label.setVisible(visible);
  }

  // ------------------------------------------------------- выбор режима

  /**
   * Стартовое меню: выбор режима до начала забега.
   * Пока оно открыто, мир на паузе, а состояние сцены — 'menu'.
   */
  private createModeMenu(): void {
    this.modeDim = this.add
      .rectangle(
        VIEW_WIDTH / 2,
        VIEW_HEIGHT / 2,
        VIEW_WIDTH,
        VIEW_HEIGHT,
        PAUSE.dimColor,
        PAUSE.dimAlpha,
      )
      .setScrollFactor(0)
      .setDepth(10)
      .setVisible(false);

    this.modeTitle = this.add
      .text(
        VIEW_WIDTH / 2,
        VIEW_HEIGHT / 2 + MODE_SELECT.titleOffsetY,
        MODE_SELECT.title,
        {
          ...HUD_STYLE,
          fontSize: MODE_SELECT.titleFontSize,
        },
      )
      .setOrigin(0.5)
      .setScrollFactor(0)
      .setDepth(11)
      .setVisible(false);

    const standardY = VIEW_HEIGHT / 2 + MODE_SELECT.firstButtonOffsetY;
    const simplifiedY = standardY + PAUSE.buttonHeight + PAUSE.buttonGap;

    this.createModeButton(VIEW_WIDTH / 2, standardY, "Standard", () =>
      this.startGame("standard"),
    );
    this.createModeButton(VIEW_WIDTH / 2, simplifiedY, "Simplified", () =>
      this.startGame("simplified"),
    );

    this.modeHint = this.add
      .text(
        VIEW_WIDTH / 2,
        simplifiedY + MODE_SELECT.hintOffsetY,
        MODE_SELECT.hint,
        {
          ...HUD_STYLE,
          fontSize: MODE_SELECT.hintFontSize,
          color: MODE_SELECT.hintColor,
        },
      )
      .setOrigin(0.5)
      .setScrollFactor(0)
      .setDepth(11)
      .setVisible(false);
  }

  private createModeButton(
    x: number,
    y: number,
    label: string,
    onClick: () => void,
  ): void {
    const { background, text } = this.createMenuButton(x, y, label, onClick);
    this.modeButtons.push(background);
    this.modeButtonLabels.push(text);
  }

  private setModeMenuVisible(visible: boolean): void {
    this.modeDim.setVisible(visible);
    this.modeTitle.setVisible(visible);
    this.modeHint.setVisible(visible);

    for (const button of this.modeButtons) button.setVisible(visible);
    for (const label of this.modeButtonLabels) label.setVisible(visible);
  }

  /**
   * Запускает забег в выбранном режиме. Вызывается только из стартового меню,
   * поэтому сменить режим посреди игры нельзя: для этого нужен Restart.
   */
  private startGame(mode: GameMode): void {
    this.mode = mode;
    this.state = "playing";
    this.setModeMenuVisible(false);
    this.physics.world.resume();
    this.updateHintText();
    // Пока игрок выбирал режим, мир стоял. Отсчитываем задержку до выстрела заново.
    this.nextShotAt = this.time.now + BULLETS.firstShotAt;
    track("game_start", { mode });
  }

  /** В стандартном режиме силового поля нет, поэтому и подсказка короче. */
  private updateHintText(): void {
    const fieldHint =
      this.mode === "simplified" ? "Shift — силовое поле, " : "";
    this.hintText.setText(
      `A / D — бег, W или пробел — прыжок, ${fieldHint}R — начать заново, Esc — пауза`,
    );
  }

  /** Esc: открыть меню паузы или, наоборот, продолжить игру. */
  private togglePause(): void {
    if (this.state === "playing") {
      this.pauseGame();
    } else if (this.state === "paused") {
      this.resumeGame();
    }
  }

  private pauseGame(): void {
    this.state = "paused";
    // Мир замирает на месте: физика, пули и Марио ждут, пока игрок вернётся.
    this.physics.world.pause();
    this.forceField.setVisible(false);
    this.setPauseMenuVisible(true);
  }

  private resumeGame(): void {
    this.state = "playing";
    this.physics.world.resume();
    this.setPauseMenuVisible(false);
    // Пока шла пауза, время сцены продолжало идти. Сдвигаем следующий выстрел,
    // иначе пуля вылетит сразу же после возврата в игру.
    this.nextShotAt = this.time.now + this.shotInterval;
  }

  private restartLevel(): void {
    track("restart", {
      mode: this.mode ?? "unknown",
      from: this.state,
      time: Number(this.levelTime.toFixed(1)),
    });

    this.setPauseMenuVisible(false);
    // Перезапуск создаёт сцену заново, поэтому замороженный мир надо сначала разбудить.
    this.physics.world.resume();
    this.state = "playing";
    this.scene.restart();
  }

  // -------------------------------------------------------------- игрок

  private updateMushroom(): void {
    const left = this.cursors.left.isDown || this.keys.left.isDown;
    const right = this.cursors.right.isDown || this.keys.right.isDown;

    if (left !== right) {
      this.mushroom.setAccelerationX((right ? 1 : -1) * MUSHROOM.acceleration);
    } else {
      this.mushroom.setAccelerationX(0);
    }

    if (this.isJumpPressed() && this.mushroomBody.blocked.down) {
      this.mushroom.setVelocityY(MUSHROOM.jumpVelocity);
    }

    // Короткий прыжок: отпустил кнопку на лету — срезали остаток высоты.
    if (this.isJumpReleased() && this.mushroomBody.velocity.y < 0) {
      this.mushroom.setVelocityY(
        this.mushroomBody.velocity.y * MUSHROOM.jumpCut,
      );
    }
  }

  /** Прыжок работает и на стрелках, и на пробеле — все четыре клавиши сразу. */
  private jumpKeys(): Phaser.Input.Keyboard.Key[] {
    return [this.cursors.up, this.cursors.space, this.keys.up, this.keys.jump];
  }

  private isJumpPressed(): boolean {
    return this.jumpKeys().some((key) => Phaser.Input.Keyboard.JustDown(key));
  }

  private isJumpReleased(): boolean {
    return this.jumpKeys().some((key) => Phaser.Input.Keyboard.JustUp(key));
  }

  // -------------------------------------------------------------- Марио

  /**
   * Марио убегает от грибка, а когда тот далеко — спокойно патрулирует
   * и перепрыгивает ступеньки. У краёв мира разворачивается.
   */
  private updateMario(): void {
    const dx = this.mushroom.x - this.mario.x;
    const distance = Math.abs(dx);
    const isFleeing = distance < MARIO.fleeDistance;

    let direction = isFleeing ? (dx > 0 ? -1 : 1) : this.marioDir;

    if (this.mario.x <= MARIO.edgeMargin) direction = 1;
    if (this.mario.x >= WORLD_WIDTH - MARIO.edgeMargin) direction = -1;

    this.marioDir = direction;
    this.mario.setVelocityX(
      direction * (isFleeing ? MARIO.fleeSpeed : MARIO.patrolSpeed),
    );
    this.mario.setFlipX(direction < 0);

    const isOnGround = this.marioBody.blocked.down;
    const hitStep = this.marioBody.blocked.left || this.marioBody.blocked.right;
    const isPanicked = isFleeing && distance < MARIO.panicDistance;

    if (
      isOnGround &&
      (hitStep || isPanicked) &&
      this.time.now >= this.marioNextJumpAt
    ) {
      this.mario.setVelocityY(MARIO.jumpVelocity);
      this.marioNextJumpAt = this.time.now + MARIO.jumpCooldown;
    }
  }

  // -------------------------------------------------------------- пули

  private updateShooting(): void {
    if (this.time.now < this.nextShotAt) return;

    this.nextShotAt = this.time.now + this.shotInterval;
    this.shoot();
  }

  private shoot(): void {
    const bullet = this.bullets.getFirstDead(
      true,
      0,
      0,
      TEXTURES.bullet,
    ) as Phaser.Physics.Arcade.Sprite | null;

    if (!bullet) return;

    const facing = this.marioDir >= 0 ? 1 : -1;
    const x = this.mario.x + facing * BULLETS.spawnOffset;
    const y = this.mario.y - 6;

    // Пуля летит по прямой в сторону грибка на момент выстрела.
    const angle =
      Phaser.Math.Angle.Between(x, y, this.mushroom.x, this.mushroom.y) *
      Phaser.Math.RAD_TO_DEG;
    const velocity = this.physics.velocityFromAngle(angle, this.bulletSpeed);

    bullet.setActive(true).setVisible(true).setPosition(x, y);
    (bullet.body as Phaser.Physics.Arcade.Body).setAllowGravity(false);
    bullet.setVelocity(velocity.x, velocity.y);
  }

  /** Улетевшие за пределы мира пули возвращаются в пул. */
  private recycleBullets(): void {
    for (const child of this.bullets.getChildren()) {
      const bullet = child as Phaser.Physics.Arcade.Sprite;
      if (!bullet.active) continue;

      const isOut =
        bullet.x < -BULLETS.killMargin ||
        bullet.x > WORLD_WIDTH + BULLETS.killMargin ||
        bullet.y < -BULLETS.killMargin ||
        bullet.y > WORLD_HEIGHT + BULLETS.killMargin;

      if (isOut) bullet.setActive(false).setVisible(false);
    }
  }

  private onBulletHit(): void {
    // Пока поле включено, попадание не убивает: пулю гасит blockBullets().
    if (this.isForceFieldOn()) return;

    this.lose();
  }

  // -------------------------------------------------------- столкновения

  /**
   * Срабатывает от коллайдера грибок ↔ Марио уже после того, как тела разведены.
   * Грибок, приземлившийся сверху, оказывается ровно на макушке Марио,
   * а тот, кто подошёл сбоку, остаётся с ним на одной высоте.
   */
  private onMarioTouch(): void {
    if (this.state !== "playing") return;

    // С включённым полем Марио не победить: коллайдер просто не пускает сквозь него.
    if (this.isForceFieldOn()) return;

    const isAbove = this.mushroomBody.center.y < this.marioBody.center.y;
    const isOnHead =
      this.mushroomBody.bottom - this.marioBody.top <= STOMP.tolerance;

    if (isAbove && isOnHead) this.win();
  }

  // ------------------------------------------------------------- финалы

  private win(): void {
    this.state = "won";
    this.bestTime = Math.min(this.bestTime, this.levelTime);
    this.forceField.setVisible(false);
    track("game_win", {
      mode: this.mode ?? "unknown",
      time: Number(this.levelTime.toFixed(1)),
      attempts: this.attempts,
    });

    // Грибок отскакивает от макушки. Скорость задаётся после разведения тел,
    // поэтому её не затрёт физика этого же кадра.
    this.mushroom.setVelocityY(STOMP.bounceVelocity);
    this.mushroom.setVelocityX(
      Math.sign(this.mushroom.x - this.mario.x) * STOMP.pushVelocity,
    );

    this.marioBody.checkCollision.none = true;
    this.mario.setVelocity(0, 0);
    this.cameras.main.shake(220, 0.006);

    this.tweens.add({
      targets: this.mario,
      angle: 360,
      y: this.mario.y + 260,
      alpha: 0,
      duration: 750,
      ease: "Quad.easeIn",
      onComplete: () => this.mario.setActive(false).setVisible(false),
    });

    this.showOverlay(
      "МАРИО ПОВЕРЖЕН",
      `${this.levelTime.toFixed(1)} с   ·   R — выбрать режим`,
    );
  }

  private lose(): void {
    // Проверка обязательна: пересечение с пулями срабатывает каждый физический шаг,
    // пока грибок стоит в луче. Без неё одна смерть считалась бы десятками.
    if (this.state !== "playing") return;

    this.state = "dead";
    this.attempts += 1;
    this.forceField.setVisible(false);
    track("game_over", {
      mode: this.mode ?? "unknown",
      time: Number(this.levelTime.toFixed(1)),
      attempts: this.attempts,
      phase: this.phase,
    });

    this.mushroom.setVelocity(0, 0);
    this.mushroomBody.setAllowGravity(false);
    this.mushroom.setTint(0x6b7280);
    this.cameras.main.shake(260, 0.008);

    for (const child of this.bullets.getChildren()) {
      (child as Phaser.Physics.Arcade.Sprite)
        .setActive(false)
        .setVisible(false);
    }

    this.showOverlay(
      "ТЫ ПРОИГРАЛ",
      `Попыток: ${this.attempts}   ·   R — выбрать режим`,
    );
  }

  private showOverlay(title: string, hint: string): void {
    this.updateHud();
    this.overlayTitle.setText(title);
    this.overlayHint.setText(hint);
    this.overlayDim.setVisible(true);
    this.overlayTitle.setVisible(true);
    this.overlayHint.setVisible(true);
  }
}
