/**
 * Переоценка уже залитых позиций: себестоимость = опт из прайса × курс. Позиция находится по `sku` —
 * при approve туда записан код из прайса. Прайс готовит `tools/catalog-import/prices.py` в
 * `public/catalog-import/prices.json`.
 */

import type { Listing } from '@/shared/api';
import { toSum, toTiyin } from '@/shared/lib/currency/currency';

import { IMPORT_ROOT, getJson, type ExcelRow } from './manifest';
import { approxRetailTiyin, costFromUsd } from './match';
import type { SystemData } from './system';

export type PriceFile = {
  createdAt: string;
  /** Имя файла прайса. */
  source: string;
  /** Код товара → строки прайса со всех листов (одинаковые схлопнуты, первыми — с оптом). */
  codes: Record<string, ExcelRow[]>;
};

/**
 * `noWholesale` — опта в прайсе нет, позицию не трогаем; `conflict` — опт по листам расходится;
 * `noRate` — не введён курс; `same` — себестоимость уже равна опту × курс.
 */
export type RepriceStatus = 'ready' | 'same' | 'noWholesale' | 'conflict' | 'noRate';

export type RepriceRow = {
  listing: Listing;
  sku: string;
  priceName: string;
  wholesaleUsd: number | null;
  retailUsd: number | null;
  /** Сейчас, в сумах. */
  currentSum: number;
  /** Опт × курс, в сумах; `null` — не посчитать. */
  newSum: number | null;
  /** Курс, по которому шёл импорт: себестоимость ÷ розница. */
  importRate: number | null;
  /** ≈ розница на витрине по базовой ступени после переоценки, в тийинах. */
  approxRetailTiyin: number | null;
  status: RepriceStatus;
  warnings: string[];
};

export type RepriceData = {
  rows: RepriceRow[];
  /** Медиана курса импорта — подсказка рядом с полем курса. */
  importRate: number | null;
  /** Позиции с `sku`, которого нет в прайсе. */
  notInPrice: number;
};

/** Насколько курс импорта позиции может отличаться от медианы, пока цену не считаем изменённой вручную. */
const RATE_TOLERANCE = 0.01;

/** `null`, если `prices.py` ещё не запускали. */
export const fetchPrices = async (): Promise<PriceFile | null> => {
  try {
    return await getJson<PriceFile>(`${IMPORT_ROOT}/prices.json`);
  } catch {
    return null;
  }
};

const unique = (values: (number | null)[]) => [...new Set(values.filter((v): v is number => v !== null))];

const median = (values: number[]) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

export const buildReprice = (system: SystemData, prices: PriceFile, rate: number | null): RepriceData => {
  let notInPrice = 0;
  const rows: Omit<RepriceRow, 'warnings'>[] = [];

  for (const listing of system.listings) {
    const sku = listing.sku?.trim();
    if (!sku) continue;
    const priceRows = prices.codes[sku];
    if (!priceRows?.length) {
      notInPrice += 1;
      continue;
    }

    const wholesales = unique(priceRows.map((row) => row.wholesaleUsd));
    const wholesaleUsd = wholesales.length === 1 ? wholesales[0] : null;
    const retailUsd = priceRows.find((row) => row.retailUsd !== null)?.retailUsd ?? null;
    const currentSum = toSum(Number(listing.costPrice));
    const newSum = costFromUsd(wholesaleUsd, rate);
    const status: RepriceStatus =
      wholesales.length === 0
        ? 'noWholesale'
        : wholesales.length > 1
          ? 'conflict'
          : newSum === null
            ? 'noRate'
            : newSum === currentSum
              ? 'same'
              : 'ready';

    rows.push({
      listing,
      sku,
      priceName: priceRows[0].name,
      wholesaleUsd,
      retailUsd,
      currentSum,
      newSum,
      importRate: retailUsd ? currentSum / retailUsd : null,
      approxRetailTiyin: newSum ? approxRetailTiyin(toTiyin(newSum), system.settings.markupTiers) : null,
      status,
    });
  }

  // Медиана — по позициям, которые ещё не переоценены: у переоценённых себестоимость уже от опта.
  const importRate = median(
    rows.filter((row) => row.status !== 'same').flatMap((row) => (row.importRate ? [row.importRate] : [])),
  );

  return {
    importRate,
    notInPrice,
    rows: rows.map((row) => {
      const warnings: string[] = [];
      if (row.status === 'ready' && importRate && row.importRate) {
        if (Math.abs(row.importRate / importRate - 1) > RATE_TOLERANCE) warnings.push('цена менялась вручную?');
      }
      if (row.status === 'ready' && !row.retailUsd) warnings.push('в прайсе нет розницы');
      if (row.listing.promotion) warnings.push(`акция «${row.listing.promotion.title}»`);
      return { ...row, warnings };
    }),
  };
};
