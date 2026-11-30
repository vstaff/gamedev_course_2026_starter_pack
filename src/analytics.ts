/**
 * Отправка игровых событий в Яндекс.Метрику.
 *
 * Счётчик и его инициализация подключены в index.html. Здесь только обёртка
 * над reachGoal: она переживает отсутствие ym (например, если скрипт Метрики
 * не загрузился) и дублирует события в консоль в dev-режиме.
 */

type Params = Record<string, string | number | boolean>;
type Metrika = (
  id: number,
  method: "reachGoal",
  goal: string,
  params: Params,
) => void;

/** Номер счётчика из index.html. */
const COUNTER_ID = 114791902;
const GAME_VERSION = "0.5.0";

export function track(event: string, params: Params = {}): void {
  const data = { ...params, game_version: GAME_VERSION };

  if (import.meta.env.DEV) console.log("[analytics]", event, data);

  const ym = (window as Window & { ym?: Metrika }).ym;
  if (typeof ym !== "function") return;

  try {
    ym(COUNTER_ID, "reachGoal", event, data);
  } catch (error) {
    console.warn("Analytics error", error);
  }
}
