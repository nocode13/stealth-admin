import { combine, createEffect, createEvent, createStore, sample, type Store } from 'effector';

import { api, getApiErrorMessage } from '@/shared/api';
import { toTiyin } from '@/shared/lib/currency/currency';
import { message } from '@/shared/lib/message';

import { buildReprice, fetchPrices, type PriceFile, type RepriceStatus } from './lib/reprice';
import type { SystemData } from './lib/system';

export type RepriceFilter = 'ready' | 'same' | 'skipped' | 'all';

export type RepriceResult = { status: 'done' | 'error'; error?: string };

type QueueItem = { listingId: string; costPrice: number };

type Run = { queue: QueueItem[]; total: number; done: number; failed: number };

const EMPTY_RUN: Run = { queue: [], total: 0, done: 0, failed: 0 };

/** Строки, которые не трогаем: опта нет, он расходится по листам или не введён курс. */
export const SKIPPED_STATUSES: RepriceStatus[] = ['noWholesale', 'conflict', 'noRate'];

/**
 * Вкладка «Опт → себестоимость»: `costPrice` уже залитых позиций = опт × курс. Применяется по одной
 * позиции за раз (PATCH `costPrice`), снимок системы после каждой подменяется — строка сразу
 * становится «без изменений».
 */
export const createRepriceModel = ({
  $system,
  $rate,
}: {
  $system: Store<SystemData | null>;
  $rate: Store<number | null>;
}) => {
  const load = createEvent();
  const filterChanged = createEvent<RepriceFilter>();
  const selectionChanged = createEvent<string[]>();
  const applyClicked = createEvent();
  const stopClicked = createEvent();

  const $prices = createStore<PriceFile | null>(null);
  const $filter = createStore<RepriceFilter>('ready');
  /** Снятые галочки; по умолчанию выбраны все строки «к обновлению». */
  const $excluded = createStore<string[]>([]);
  const $results = createStore<Record<string, RepriceResult>>({});
  const $run = createStore<Run>(EMPTY_RUN);

  const $data = combine($system, $prices, $rate, (system, prices, rate) =>
    system && prices ? buildReprice(system, prices, rate) : null,
  );
  const $selected = combine($data, $excluded, (data, excluded) =>
    (data?.rows ?? []).filter((row) => row.status === 'ready' && !excluded.includes(row.listing.id)),
  );
  const $active = $run.map((run) => run.queue.length > 0);
  const $head = $run.map((run) => run.queue[0] ?? null);

  const loadPricesFx = createEffect(fetchPrices);
  const updateCostFx = createEffect(({ listingId, costPrice }: QueueItem) =>
    api.listing.update(listingId, { costPrice }),
  );
  const $busy = combine($active, updateCostFx.pending, (active, pending) => active || pending);

  sample({ clock: load, target: loadPricesFx });
  sample({ clock: loadPricesFx.doneData, target: $prices });
  sample({ clock: filterChanged, target: $filter });

  sample({
    clock: selectionChanged,
    source: $data,
    fn: (data, selected) =>
      (data?.rows ?? [])
        .filter((row) => row.status === 'ready' && !selected.includes(row.listing.id))
        .map((row) => row.listing.id),
    target: $excluded,
  });

  // --- очередь: курс и выбор замораживаются на момент клика
  sample({
    clock: applyClicked,
    source: { selected: $selected, busy: $busy },
    filter: ({ selected, busy }) => !busy && selected.length > 0,
    fn: ({ selected }): Run => {
      const queue = selected.flatMap((row) =>
        row.newSum === null ? [] : [{ listingId: row.listing.id, costPrice: toTiyin(row.newSum) }],
      );
      return { queue, total: queue.length, done: 0, failed: 0 };
    },
    target: $run,
  });
  sample({ clock: stopClicked, source: $run, fn: (run) => ({ ...run, queue: [] }), target: $run });

  sample({
    clock: $head,
    filter: (head): head is QueueItem => head !== null,
    target: updateCostFx,
  });

  // Снимаем из очереди по id, а не голову: после «Остановить» очередь уже пуста.
  const dequeue = (run: Run, listingId: string) =>
    run.queue.some((item) => item.listingId === listingId)
      ? { ...run, queue: run.queue.filter((item) => item.listingId !== listingId) }
      : run;

  sample({
    clock: updateCostFx.done,
    source: $run,
    fn: (run, { params }) => ({ ...dequeue(run, params.listingId), done: run.done + 1 }),
    target: $run,
  });
  sample({
    clock: updateCostFx.fail,
    source: $run,
    fn: (run, { params }) => ({ ...dequeue(run, params.listingId), failed: run.failed + 1 }),
    target: $run,
  });

  sample({
    clock: updateCostFx.done,
    source: $results,
    fn: (results, { params }) => ({ ...results, [params.listingId]: { status: 'done' as const } }),
    target: $results,
  });
  sample({
    clock: updateCostFx.fail,
    source: $results,
    fn: (results, { params, error }) => ({
      ...results,
      [params.listingId]: { status: 'error' as const, error: getApiErrorMessage(error) },
    }),
    target: $results,
  });

  const drained = sample({ clock: $active.updates, filter: (active) => !active });
  message({
    clock: sample({ clock: drained, source: $run }),
    fn: (run) => ({
      type: run.failed ? 'warning' : 'success',
      content: `Себестоимость обновлена у ${run.done} из ${run.total}${run.failed ? `, ошибок ${run.failed}` : ''}`,
    }),
  });
  message({ clock: loadPricesFx.failData, errorHandle: true });

  return {
    $prices,
    $data,
    $filter,
    $selected,
    $results,
    $run,
    $busy,
    $pricesPending: loadPricesFx.pending,
    load,
    filterChanged,
    selectionChanged,
    applyClicked,
    stopClicked,
    /** Свежая позиция после PATCH — страница подменяет её в снимке системы. */
    listingUpdated: updateCostFx.doneData,
  };
};
